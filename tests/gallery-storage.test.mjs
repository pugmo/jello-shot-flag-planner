import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import {
  discardPending, ensureGallery, getPhoto, getReview, listApproved, moderate, savePending,
} from '../functions/lib/gallery.js';

async function setup(t) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const db = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      return { bind: (...args) => ({
        run: async () => statement.run(...args),
        all: async () => ({ results: statement.all(...args) }),
        first: async () => {
          const row = statement.get(...args);
          // D1 may return BLOBs as arrays of numbers.
          if (row?.photo) row.photo = Array.from(row.photo);
          return row ?? null;
        },
      }) };
    },
  };
  await ensureGallery(db);
  return { sqlite, db };
}

function tray(photo = Uint8Array.of(0xff, 0xd8, 0xff, 0xd9)) {
  return { id: randomUUID(), photo, reviewHash: randomUUID(), rejectHash: randomUUID(), removeHash: randomUUID() };
}

test('gallery initialization is idempotent and a pending photo is hidden even with its ID', async t => {
  const { db } = await setup(t);
  const a = tray(), b = tray();
  assert.equal(await savePending(db, a), true);
  assert.equal(await savePending(db, b), true);
  await Promise.all([ensureGallery(db), ensureGallery({ ...db })]);
  assert.deepEqual(await listApproved(db), { items: [], next: null });
  assert.equal(await getPhoto(db, a.id), null);
  for (const key of [b.reviewHash, b.rejectHash, a.removeHash, '']) {
    assert.equal(await getReview(db, a.id, key), null);
  }
  assert.deepEqual(await getReview(db, a.id, a.reviewHash),
    { status: 'pending', photo: a.photo, kind: 'approve' });
  assert.deepEqual(await getReview(db, a.id, a.rejectHash),
    { status: 'pending', photo: a.photo, kind: 'reject' });
  assert.equal(await moderate(db, a.id, a.reviewHash, 'reject'), false);
  assert.equal(await moderate(db, a.id, a.rejectHash, 'approve'), false);
  assert.equal(await moderate(db, a.id, a.removeHash, 'remove'), false);
  assert.equal(await moderate(db, a.id, b.reviewHash, 'approve'), false);
  assert.equal(await moderate(db, a.id, a.reviewHash, 'unknown'), false);
});

test('approval consumes both review keys, removal is separate and immediately hides the photo', async t => {
  const { db, sqlite } = await setup(t);
  const p = tray();
  await savePending(db, p);
  const results = await Promise.all([
    moderate(db, p.id, p.reviewHash, 'approve'),
    moderate(db, p.id, p.reviewHash, 'approve'),
    moderate(db, p.id, p.rejectHash, 'reject'),
  ]);
  assert.deepEqual(results, [true, false, false]);
  assert.equal(await getReview(db, p.id, p.reviewHash), null);
  assert.equal(await getReview(db, p.id, p.rejectHash), null);
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM tray_photos WHERE review_hash IS NULL AND reject_hash IS NULL').get().n, 1);
  assert.deepEqual(await getReview(db, p.id, p.removeHash),
    { status: 'approved', photo: p.photo, kind: 'remove' });
  await discardPending(db, p.id);
  assert.deepEqual(await getPhoto(db, p.id), p.photo);
  const { items, next } = await listApproved(db);
  assert.equal(next, null);
  assert.deepEqual(items, [{ id: p.id, approved: new Date(items[0].approved).toISOString(), url: '/api/gallery/' + p.id }]);
  assert.equal(await moderate(db, p.id, p.reviewHash, 'remove'), false);
  assert.equal(await moderate(db, p.id, p.removeHash, 'remove'), true);
  assert.equal(await moderate(db, p.id, p.removeHash, 'remove'), false);
  assert.equal(await getReview(db, p.id, p.removeHash), null);
  assert.equal(await getPhoto(db, p.id), null);
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM tray_photos').get().n, 0);
});

test('reject and failed mail remove pending rows, with no possible later approval', async t => {
  const { db, sqlite } = await setup(t);
  const a = tray(), b = tray();
  await savePending(db, a);
  await savePending(db, b);
  assert.equal(await moderate(db, a.id, a.rejectHash, 'reject'), true);
  assert.equal(await moderate(db, a.id, a.rejectHash, 'reject'), false);
  await discardPending(db, b.id);
  for (const p of [a, b]) {
    assert.equal(await moderate(db, p.id, p.reviewHash, 'approve'), false);
    assert.equal(await getReview(db, p.id, p.reviewHash), null);
  }
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM tray_photos').get().n, 0);
});

test('expired reviews fail immediately and next submission purges only expired pending rows', async t => {
  const { db, sqlite } = await setup(t);
  const a = tray(), b = tray(), recent = tray();
  for (const p of [a, b, recent]) await savePending(db, p);
  await moderate(db, b.id, b.reviewHash, 'approve');
  sqlite.prepare("UPDATE tray_photos SET created=datetime('now','-14 days') WHERE id <> ?").run(recent.id);
  assert.equal(await getReview(db, a.id, a.reviewHash), null);
  assert.equal(await getReview(db, a.id, a.rejectHash), null);
  assert.equal(await moderate(db, a.id, a.reviewHash, 'approve'), false);
  assert.equal(await moderate(db, a.id, a.rejectHash, 'reject'), false);
  const exists = id => Boolean(sqlite.prepare('SELECT id FROM tray_photos WHERE id=?').get(id));
  assert.equal(exists(a.id), true);
  await savePending(db, tray());
  assert.equal(exists(a.id), false);
  assert.equal(exists(recent.id), true);
  assert.deepEqual(await getPhoto(db, b.id), b.photo);
  assert.equal(await moderate(db, b.id, b.removeHash, 'remove'), true);
});

test('keyset pages remain ordered and complete across concurrent additions and deletion of a boundary row', async t => {
  const { db } = await setup(t);
  const publish = async () => {
    const p = tray();
    await savePending(db, p);
    assert.equal(await moderate(db, p.id, p.reviewHash, 'approve'), true);
    return p;
  };
  const rows = [];
  for (let i = 0; i < 25; i++) rows.unshift(await publish());
  await savePending(db, tray());
  const first = await listApproved(db, null);
  assert.equal(first.items.length, 12);
  assert.match(first.next, /^\d+$/);
  await publish();
  await moderate(db, rows[11].id, rows[11].removeHash, 'remove');
  const second = await listApproved(db, first.next);
  const last = await listApproved(db, second.next);
  assert.equal(last.next, null);
  assert.deepEqual([...first.items, ...second.items, ...last.items].map(row => row.id), rows.map(row => row.id));
  for (const invalid of ['bad', '1 OR true', '0', '1.1', '9999999999999999']) {
    assert.deepEqual(await listApproved(db, invalid), { items: [], next: null });
  }
});

test('storage checks distinct keys, exact byte ranges, individual and shared limits', async t => {
  const { db, sqlite } = await setup(t);
  const p = tray();
  await assert.rejects(savePending(db, { ...p, removeHash: p.reviewHash }), /distinct/);
  await assert.rejects(savePending(db, tray(new Uint8Array(0))), /size/);
  await assert.rejects(savePending(db, tray(new Uint8Array(1048577))), /size/);
  const photo = new Uint8Array(1048578).fill(7).subarray(1, 1048577);
  const large = tray(photo);
  assert.equal(await savePending(db, large), true);
  assert.deepEqual((await getReview(db, large.id, large.reviewHash)).photo, photo);
  // Simulate a full gallery without allocating hundreds of megabytes in CI.
  sqlite.aggregate('sum', { start: 359 * 1048576, step: (n, size) => n + size });
  assert.equal(await savePending(db, p), false);
  assert.equal(await getReview(db, p.id, p.reviewHash), null);
});
