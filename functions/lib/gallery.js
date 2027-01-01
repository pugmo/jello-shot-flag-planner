// Only approved rows have a public URL. Pending links expire on the clock,
// even if no new uploads arrive to trigger physical cleanup.
const pending = "approved IS NULL AND created > datetime('now', '-14 days')";
const pageSize = 12;
const maxPhoto = 1024 * 1024;
const maxStorage = 360 * maxPhoto;
const ready = new WeakSet();

export async function ensureGallery(db) {
  if (ready.has(db)) return;
  const schema = await db.prepare(`SELECT count(*) AS objects FROM sqlite_schema
    WHERE name IN ('tray_photos', 'tray_public', 'tray_pending')`).bind().first();
  if (schema?.objects === 3) {
    ready.add(db);
    return;
  }
  // Multiple isolates can cold-start together. Cache only after all the
  // idempotent statements complete, never an in-flight request or DB result.
  await db.prepare(`CREATE TABLE IF NOT EXISTS tray_photos (
    id TEXT PRIMARY KEY NOT NULL,
    created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    approved INTEGER,
    review_hash TEXT,
    reject_hash TEXT,
    remove_hash TEXT NOT NULL,
    photo BLOB NOT NULL CHECK (typeof(photo) = 'blob' AND length(photo) BETWEEN 1 AND 1048576),
    CHECK ((approved IS NULL AND review_hash IS NOT NULL AND reject_hash IS NOT NULL)
        OR (approved IS NOT NULL AND review_hash IS NULL AND reject_hash IS NULL))
  )`).bind().run();
  await db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS tray_public
    ON tray_photos(approved) WHERE approved IS NOT NULL`).bind().run();
  await db.prepare(`CREATE INDEX IF NOT EXISTS tray_pending
    ON tray_photos(created) WHERE approved IS NULL`).bind().run();
  ready.add(db);
}

export async function cleanupExpired(db) {
  await db.prepare(`DELETE FROM tray_photos
    WHERE approved IS NULL AND created <= datetime('now', '-14 days')`).bind().run();
}

export async function savePending(db, { id, photo, reviewHash, rejectHash, removeHash }) {
  const hashes = [reviewHash, rejectHash, removeHash];
  if (hashes.some(hash => typeof hash !== 'string' || !hash) || new Set(hashes).size !== 3) {
    throw new TypeError('Three distinct moderation keys are required.');
  }
  if (!(photo instanceof Uint8Array) || !photo.length || photo.length > maxPhoto) {
    throw new TypeError('Invalid photo size.');
  }
  await cleanupExpired(db);
  // Check the shared budget and insert in one statement. SQLite length(blob)
  // reads the size without pulling the entire photo into memory.
  const bytes = photo.byteLength === photo.buffer.byteLength ? photo : new Uint8Array(photo);
  const saved = await db.prepare(`INSERT INTO tray_photos
    (id, review_hash, reject_hash, remove_hash, photo)
    SELECT ?, ?, ?, ?, ?
    WHERE (SELECT coalesce(sum(length(photo)), 0) FROM tray_photos) <= ?
    RETURNING id`).bind(id, reviewHash, rejectHash, removeHash, bytes, maxStorage - bytes.length).first();
  return Boolean(saved);
}

export async function discardPending(db, id) {
  await db.prepare('DELETE FROM tray_photos WHERE id = ? AND approved IS NULL').bind(id).run();
}

export async function listApproved(db, cursor = null) {
  if (cursor !== null && (!/^[1-9]\d{0,15}$/.test(cursor) || !Number.isSafeInteger(Number(cursor)))) {
    return { items: [], next: null };
  }
  const before = cursor === null ? Number.MAX_SAFE_INTEGER : Number(cursor);
  const { results } = await db.prepare(`SELECT id, approved FROM tray_photos
    WHERE approved < ? ORDER BY approved DESC LIMIT ?`).bind(before, pageSize + 1).all();
  return {
    items: results.slice(0, pageSize).map(({ id, approved }) => ({
      id, approved: new Date(approved).toISOString(), url: '/api/gallery/' + id,
    })),
    next: results.length > pageSize ? String(results[pageSize - 1].approved) : null,
  };
}

export async function getPhoto(db, id) {
  const row = await db.prepare('SELECT photo FROM tray_photos WHERE id = ? AND approved IS NOT NULL')
    .bind(id).first();
  return row ? new Uint8Array(row.photo) : null;
}

export async function getReview(db, id, hash) {
  const row = await db.prepare(`SELECT photo, approved,
    CASE WHEN approved IS NOT NULL THEN 'remove'
         WHEN review_hash = ? THEN 'approve' ELSE 'reject' END AS kind
    FROM tray_photos WHERE id = ? AND (
      (${pending} AND (review_hash = ? OR reject_hash = ?))
      OR (approved IS NOT NULL AND remove_hash = ?))`).bind(hash, id, hash, hash, hash).first();
  return row ? {
    status: row.approved === null ? 'pending' : 'approved',
    kind: row.kind, photo: new Uint8Array(row.photo),
  } : null;
}

export async function moderate(db, id, hash, action) {
  // Each write validates the key and the current state atomically. A second
  // confirmation from a stale tab can never undo the first decision.
  let sql;
  if (action === 'approve') {
    // Use unique millisecond cursors even for approvals in the same second.
    sql = `UPDATE tray_photos SET review_hash = NULL, reject_hash = NULL,
      approved = max(unixepoch() * 1000, 1 + coalesce((SELECT max(approved) FROM tray_photos), 0))
      WHERE id = ? AND review_hash = ? AND ${pending} RETURNING id`;
  } else if (action === 'reject') {
    sql = `DELETE FROM tray_photos WHERE id = ? AND reject_hash = ? AND ${pending} RETURNING id`;
  } else if (action === 'remove') {
    sql = `DELETE FROM tray_photos WHERE id = ? AND remove_hash = ? AND approved IS NOT NULL RETURNING id`;
  } else return false;
  return Boolean(await db.prepare(sql).bind(id, hash).first());
}
