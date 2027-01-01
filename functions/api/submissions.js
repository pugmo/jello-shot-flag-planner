import { readLimited, reply, reserve } from '../lib/intake.js';

const maxBytes = 1024 * 1024;

// The form sends a single canvas-generated JPEG, never a file name, remote
// URL, destination address or user-supplied email headers.
function asBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

// A Cloudflare 200 can still describe a bounced or suppressed recipient.
// Require a positive receipt for the one inbox this site sends to.
function accepted(receipt, recipient) {
  const result = receipt?.result;
  if (receipt?.success !== true || !result?.message_id || receipt.errors?.length ||
      result.permanent_bounces?.length || result.suppressed_recipients?.length) return false;
  return [result.delivered, result.queued].some(list =>
    Array.isArray(list) && list.includes(recipient));
}

export async function onRequest({ request, env }) {
  // Never forward a photo to another provider if the first send fails.
  const cloudflare = Boolean(env.CF_EMAIL_TOKEN);
  const configured = cloudflare ? /^[a-f0-9]{32}$/i.test(env.CF_ACCOUNT_ID) : env.RESEND_API_KEY;
  const enabled = Boolean(env.PLANNER_DB && configured && env.REVIEW_EMAIL &&
    env.MAIL_FROM && env.SUBMISSIONS_OFF !== '1');
  if (request.method === 'GET') {
    return Response.json({ enabled }, { headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  }
  if (request.method !== 'POST') return reply(405, 'Use POST.');
  if (!enabled) return reply(503, 'Submissions are closed right now.');
  if (request.headers.get('Origin') !== new URL(request.url).origin ||
      request.headers.get('X-Photo-Consent') !== 'yes') {
    return reply(403, 'Please send from the planner with permission to share.');
  }
  if (request.headers.get('Content-Type') !== 'image/jpeg') return reply(415, 'JPEG required.');
  try {
    const bytes = await readLimited(request, maxBytes);
    if (!bytes) return reply(413, 'Please try a smaller photo.');
    if (bytes.length < 128 || bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255 ||
        bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return reply(400, 'Invalid photo.');
    if (!await reserve(env.PLANNER_DB, 'photos', 12)) return reply(429, 'The inbox is full for today.');
    const email = {
      from: env.MAIL_FROM,
      to: [env.REVIEW_EMAIL],
      subject: '[Pending review] Jello Shot Planner tray',
      text: 'A visitor submitted this finished tray and gave permission to feature the photo after review. Nothing is published automatically. Review before posting or delete this email to decline.',
      attachments: [{ filename: 'tray.jpg', content: asBase64(bytes) }],
    };
    if (cloudflare) {
      email.attachments[0].type = 'image/jpeg';
      email.attachments[0].disposition = 'attachment';
    }
    const endpoint = cloudflare
      ? `https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/email/sending/send`
      : 'https://api.resend.com/emails';
    const token = cloudflare ? env.CF_EMAIL_TOKEN : env.RESEND_API_KEY;
    // Older Pages runtimes reject redirect: 'error' before making a request.
    // With manual mode, 3xx fails the ok check without forwarding credentials.
    const result = await fetch(endpoint, {
      method: 'POST', redirect: 'manual',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(email),
    });
    if (!result.ok) return reply(502, 'Email unavailable.');
    const receipt = await result.json();
    if (!(cloudflare ? accepted(receipt, env.REVIEW_EMAIL) : receipt?.id)) {
      return reply(502, 'Email unavailable.');
    }
    return reply(202, 'Photo sent for review.');
  } catch {
    return reply(503, 'Submission unavailable.');
  }
}
