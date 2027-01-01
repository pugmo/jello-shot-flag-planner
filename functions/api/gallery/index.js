import { ensureGallery, listApproved, cleanupExpired } from '../../lib/gallery.js';

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
let nextCleanup = 0;

export async function onRequest({ request, env, waitUntil }) {
  if (request.method !== 'GET') return new Response(null, { status: 405, headers });
  const db = env.PLANNER_DB;
  if (!db) return Response.json({ items: [], next: null }, { headers });
  try {
    await ensureGallery(db);
    const cursor = new URL(request.url).searchParams.get('cursor');
    const result = await listApproved(db, cursor);
    // Opportunistic maintenance if uploads stop. Access already expires in SQL.
    if (waitUntil && Date.now() >= nextCleanup) {
      nextCleanup = Date.now() + 6 * 3600 * 1000;
      waitUntil(cleanupExpired(db).catch(() => console.warn('Gallery cleanup deferred')));
    }
    return Response.json(result, { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
