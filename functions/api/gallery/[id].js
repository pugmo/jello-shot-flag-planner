import { ensureGallery, getPhoto } from '../../lib/gallery.js';
import { validId } from '../../lib/review-links.js';

const headers = {
  'Content-Type': 'image/jpeg',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, noarchive',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; sandbox",
};

export async function onRequest({ request, env, params }) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers });
  const db = env.PLANNER_DB;
  if (!db || !validId(params.id)) return new Response(null, { status: 404, headers });
  try {
    await ensureGallery(db);
    const photo = await getPhoto(db, params.id);
    if (!photo) return new Response(null, { status: 404, headers });
    return new Response(request.method === 'HEAD' ? null : photo, { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
