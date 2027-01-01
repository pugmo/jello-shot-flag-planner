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

export async function onRequest({ request, env }) {
  const enabled = Boolean(env.PLANNER_DB && env.RESEND_API_KEY && env.REVIEW_EMAIL &&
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
    const result = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(email),
    });
    if (!result.ok || !(await result.json()).id) return reply(502, 'Email unavailable.');
    return reply(202, 'Photo sent for review.');
  } catch {
    return reply(503, 'Submission unavailable.');
  }
}
