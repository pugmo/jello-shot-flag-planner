import { readLimited } from '../lib/intake.js';
import { ensureGallery, getReview, moderate } from '../lib/gallery.js';
import { asBase64, tokenHash, validId } from '../lib/review-links.js';
import { reviewPage, resultPage } from '../lib/review-page.js';

function page(body, status = 200, nonce = '') {
  return new Response(body, { status, headers: {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'strict-origin',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; " +
      "base-uri 'none'; form-action 'self'; frame-ancestors 'none'" +
      (nonce ? "; script-src 'nonce-" + nonce + "'" : ''),
  }});
}

// A mail scanner can follow the link, even with scripts, without making a decision.
// The only automatic POST asks for a preview. No credentials go in the server URL.
export function openTray() {
  const nonce = crypto.randomUUID().replaceAll('-', '');
  return page(`<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Review a tray | Jello Shot Planner</title>
    <body style="font:18px/1.5 system-ui;color:#32232d;background:#fcf8f4;max-width:28em;margin:10vh auto;padding:1rem">
    <b>Jello Shot Planner</b>
    <p id="status">Open the complete link from your review email in a browser with JavaScript enabled.</p>
    <form method="post" action="/api/review" hidden></form>
    <script nonce="${nonce}">
      const parts = location.hash.slice(1).split('/');
      history.replaceState(null, '', '/api/review');
      const [action, id, token] = parts;
      if (parts.length === 3 && ['approve', 'reject', 'remove'].includes(action)
          && /^[a-f0-9-]{36}$/.test(id) && /^[a-f0-9]{64}$/.test(token)) {
        document.getElementById('status').textContent = 'Loading the private preview…';
        const form = document.forms[0];
        for (const [name, value] of Object.entries({action, id, token, stage: 'preview'})) {
          const field = document.createElement('input');
          field.type = 'hidden';
          field.name = name;
          field.value = value;
          form.appendChild(field);
        }
        form.submit();
      }
    </script></body></html>`, 200, nonce);
}

export async function onRequest({ request, env }) {
  const expired = () => page(resultPage('expired'), 410);
  const unavailable = () => page(resultPage('error'), 503);
  if (request.method !== 'POST') return page(null, 405);
  if (request.headers.get('Origin') !== new URL(request.url).origin ||
      request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/x-www-form-urlencoded') {
    return page(resultPage('expired'), 403);
  }
  const db = env.PLANNER_DB;
  if (!db) return unavailable();
  try {
    const body = await readLimited(request, 512);
    if (!body) return expired();
    const fields = new URLSearchParams(new TextDecoder().decode(body));
    const [id, action, token, stage] = ['id', 'action', 'token', 'stage'].map(name => fields.get(name));
    if (!validId(id) || !/^[a-f0-9]{64}$/.test(token) || !['approve', 'reject', 'remove'].includes(action)
        || !['preview', 'confirm'].includes(stage)) return expired();
    const hash = await tokenHash(token);
    await ensureGallery(db);
    if (stage === 'preview') {
      const row = await getReview(db, id, hash);
      if (row?.kind !== action) return expired();
      return page(reviewPage({ id, token, action, photo: asBase64(row.photo) }));
    }
    if (!await moderate(db, id, hash, action)) return expired();
    return page(resultPage({ approve: 'approved', reject: 'rejected', remove: 'removed' }[action]));
  } catch {
    return unavailable();
  }
}
