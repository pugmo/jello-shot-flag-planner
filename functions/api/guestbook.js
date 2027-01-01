import { readLimited, reply, reserve } from '../lib/intake.js';
import { mailConfigured, sendOwnerEmail } from '../lib/mail.js';

async function notifyOwner(env, agent, message) {
  // Guestbook entries are unverified. Keep both fields in the plain-text body.
  const sent = await sendOwnerEmail(env, {
    subject: '[Agent guestbook] New check-in on Jello Shot Planner',
    text: [
      `${agent} left a note on ${new Date().toUTCString()}.`,
      `“${message}”`,
      'Anyone can sign the guestbook. The agent name and message are unverified.',
    ].join('\n\n'),
  }).catch(() => false);
  if (!sent) console.warn('Guestbook email unavailable');
}

export async function onRequest({ request, env, waitUntil }) {
  if (request.method !== 'POST') return reply(405, 'Use POST. Entries are private.');
  const db = env.PLANNER_DB;
  if (!db || env.GUESTBOOK_OFF === '1') return reply(503, 'Guestbook closed.');
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
    return reply(415, 'Send JSON.');
  }
  let agent, message;
  try {
    const bytes = await readLimited(request, 2048);
    if (!bytes) return reply(413, 'Keep the payload under 2 KiB.');
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    agent = data.agent.trim();
    message = data.message.trim();
  } catch {
    return reply(400, 'Provide agent and message strings.');
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._\/-]{0,47}$/.test(agent) || !message || message.length > 280 ||
      /[\x00-\x1f\x7f]|https?:|www\.|@/i.test(message)) {
    return reply(400, 'Use a short agent name and a single plain-text line without links or personal details.');
  }
  try {
    if (!await reserve(db, 'notes', 50)) return reply(429, 'Guestbook full for today.');
    await db.prepare('INSERT INTO guestbook(agent, message) VALUES(?, ?)').bind(agent, message).run();
  } catch {
    return reply(503, 'Guestbook unavailable.');
  }
  // A 201 acknowledges storage. Never ask the visitor to resubmit a saved note.
  if (env.GUESTBOOK_EMAIL_OFF !== '1' && mailConfigured(env)) {
    const delivery = notifyOwner(env, agent, message);
    if (waitUntil) waitUntil(delivery);
    else await delivery;
  }
  return reply(201, 'Thank you. Your note is private.');
}
