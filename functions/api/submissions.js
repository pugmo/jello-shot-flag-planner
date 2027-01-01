import { readLimited, reply, reserve } from '../lib/intake.js';
import { mailConfigured, sendOwnerEmail } from '../lib/mail.js';
import { discardPending, ensureGallery, savePending } from '../lib/gallery.js';
import { createReview, reviewEmail, asBase64 } from '../lib/review-links.js';
import { trayPhoto } from '../lib/photo.js';

const maxBytes = 1024 * 1024;

export async function onRequest({ request, env }) {
  const enabled = Boolean(env.PLANNER_DB && mailConfigured(env) && env.SUBMISSIONS_OFF !== '1');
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
  let unsent;
  try {
    const bytes = await readLimited(request, maxBytes);
    if (!bytes) return reply(413, 'Please try a smaller photo.');
    const photo = trayPhoto(bytes);
    if (!photo) return reply(400, 'Invalid photo.');
    if (!await reserve(env.PLANNER_DB, 'photos', 12)) return reply(429, 'The inbox is full for today.');
    await ensureGallery(env.PLANNER_DB);
    const { record, links } = await createReview();
    if (!await savePending(env.PLANNER_DB, { ...record, photo })) return reply(503, 'Gallery is full.');
    unsent = record.id;
    const attachment = { filename: 'tray.jpg', content: asBase64(photo) };
    if (env.CF_EMAIL_TOKEN) {
      attachment.type = 'image/jpeg';
      attachment.disposition = 'attachment';
    }
    const sent = await sendOwnerEmail(env, { ...reviewEmail(record, links), attachments: [attachment] });
    if (!sent) return reply(502, 'Email unavailable.');
    unsent = null;
    return reply(202, 'Photo sent for review.');
  } catch {
    return reply(503, 'Submission unavailable.');
  } finally {
    if (unsent) {
      await discardPending(env.PLANNER_DB, unsent).catch(() => console.warn('Pending cleanup deferred'));
    }
  }
}
