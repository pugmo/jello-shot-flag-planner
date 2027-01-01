export function reply(status, message) {
  return Response.json({ message }, {
    status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
}

// Bound even streamed requests with no Content-Length before parsing anything.
export async function readLimited(request, limit) {
  if (!request.body || Number(request.headers.get('Content-Length')) > limit) return null;
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

// Global UTC day limits bound mail and database writes without storing client IDs.
// SQLite checks and increments atomically, including concurrent requests.
export async function reserve(db, bucket, limit) {
  const row = await db.prepare(`INSERT INTO intake_limits(bucket, day, hits)
    VALUES(?, date('now'), 1)
    ON CONFLICT(bucket) DO UPDATE SET day = excluded.day,
      hits = CASE WHEN day = excluded.day THEN hits + 1 ELSE 1 END
    WHERE day <> excluded.day OR hits < ? RETURNING hits`).bind(bucket, limit).first();
  return Boolean(row);
}
