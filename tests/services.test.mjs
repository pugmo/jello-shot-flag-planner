// node --test tests/services.test.mjs (Node 22.13+ with node:sqlite)
// Use the real SQL and handlers. No live bindings, mail or network access.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { onRequest as guestbook } from '../functions/api/guestbook.js';
import { onRequest as submissions } from '../functions/api/submissions.js';
import { onRequest as middleware } from '../functions/_middleware.js';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const origin = 'https://planner.example';
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAACAAIBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP7//2Q==', 'base64');
const entry = { agent: 'ExampleBot/1.0', message: "I was here looking for a host's recipe guide." };

function setup(t) {
  const mail = t.mock.method(globalThis, 'fetch', async () => Response.json({ id: 'mock-receipt' }));
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(read('schema.sql'));
  const env = {
    PLANNER_DB: {
      prepare(sql) {
        const statement = db.prepare(sql);
        return { bind: (...args) => ({
          run: async () => statement.run(...args),
          first: async () => statement.get(...args) ?? null,
        }) };
      },
    },
    RESEND_API_KEY: 'fake-test-key', REVIEW_EMAIL: 'review@example.com', MAIL_FROM: 'app@example.com',
  };
  const send = (handler, path, init) => handler({ env, request: new Request(origin + '/api/' + path, init) });
  const status = () => send(submissions, 'submissions');
  const photo = (body = jpeg, headers = {}) => send(submissions, 'submissions', {
    method: 'POST', body, duplex: 'half',
    headers: { Origin: origin, 'Content-Type': 'image/jpeg', 'X-Photo-Consent': 'yes', ...headers },
  });
  const note = (body = entry, contentType = 'application/json') => send(guestbook, 'guestbook', {
    method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'Content-Type': contentType },
  });
  const query = sql => db.prepare(sql).all().map(row => ({ ...row }));
  return { mail, db, env, status, photo, note, send, query };
}

test('the inbox reveals only availability and fails closed without any required binding', async t => {
  const { env, status, photo, send, mail } = setup(t);
  const response = await status();
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), { enabled: true });
  for (const key of Object.keys(env)) {
    const original = env[key];
    delete env[key];
    assert.deepEqual(await (await status()).json(), { enabled: false });
    assert.equal((await photo()).status, 503);
    env[key] = original;
  }
  env.SUBMISSIONS_OFF = '1';
  assert.deepEqual(await (await status()).json(), { enabled: false });
  assert.equal((await photo()).status, 503);
  assert.equal((await send(submissions, 'submissions', { method: 'PUT' })).status, 405);
  assert.equal(mail.mock.callCount(), 0);
});

test('a photo is sent to the private review inbox only, never saved in D1 or echoed', async t => {
  const { env, photo, mail, query } = setup(t);
  const result = await photo();
  assert.equal(result.status, 202);
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
  assert.doesNotMatch(await result.text(), /@|fake-test-key|\/9j\//);
  assert.equal(mail.mock.callCount(), 1);
  const [url, init] = mail.mock.calls[0].arguments;
  assert.equal(url, 'https://api.resend.com/emails');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, 'Bearer ' + env.RESEND_API_KEY);
  const message = JSON.parse(init.body);
  assert.deepEqual(message.to, [env.REVIEW_EMAIL]);
  assert.equal(message.from, env.MAIL_FROM);
  assert.match(message.subject, /pending review/i);
  assert.deepEqual(message.attachments, [{ filename: 'tray.jpg', content: jpeg.toString('base64') }]);
  assert.deepEqual(query('SELECT bucket, hits FROM intake_limits'), [{ bucket: 'photos', hits: 1 }]);
  assert.deepEqual(query('SELECT * FROM guestbook'), []);
});

function cloudflareInbox(t) {
  const fixture = setup(t);
  const { env } = fixture;
  delete env.RESEND_API_KEY;
  env.CF_ACCOUNT_ID = 'ab12'.repeat(8);
  env.CF_EMAIL_TOKEN = 'mock-cloudflare-token';
  return fixture;
}

test('Cloudflare requires a valid account, token and all shared bindings before intake', async t => {
  const { env, status, photo, mail, query } = cloudflareInbox(t);
  assert.deepEqual(await (await status()).json(), { enabled: true });
  for (const key of Object.keys(env)) {
    const original = env[key];
    delete env[key];
    assert.deepEqual(await (await status()).json(), { enabled: false });
    assert.equal((await photo()).status, 503);
    env[key] = original;
  }
  env.SUBMISSIONS_OFF = '1';
  assert.equal((await photo()).status, 503);
  delete env.SUBMISSIONS_OFF;
  env.CF_ACCOUNT_ID = 'wrong/account';
  env.RESEND_API_KEY = 'unused';
  assert.equal((await photo()).status, 503);
  assert.equal(mail.mock.callCount(), 0);
  assert.deepEqual(query('SELECT * FROM intake_limits'), []);
});

test('Cloudflare sends one private JPEG and accepts delivery or queueing to the correct inbox', async t => {
  const { env, photo, mail, query } = cloudflareInbox(t);
  for (const state of ['delivered', 'queued']) {
    mail.mock.mockImplementation(async () => Response.json({
      success: true, errors: [],
      result: { message_id: 'mock-id', delivered: [], queued: [], permanent_bounces: [],
        suppressed_recipients: [], [state]: [env.REVIEW_EMAIL] },
    }));
    const response = await photo();
    assert.equal(response.status, 202);
    assert.doesNotMatch(await response.text(), /@|mock-|\/9j\//);
    const [url, init] = mail.mock.calls.at(-1).arguments;
    assert.equal(url, 'https://api.cloudflare.com/client/v4/accounts/' + env.CF_ACCOUNT_ID + '/email/sending/send');
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'manual');
    assert.equal(init.headers.Authorization, 'Bearer ' + env.CF_EMAIL_TOKEN);
    assert.equal(init.headers['Content-Type'], 'application/json');
    const message = JSON.parse(init.body);
    assert.deepEqual(message.to, [env.REVIEW_EMAIL]);
    assert.equal(message.from, env.MAIL_FROM);
    assert.match(message.subject, /pending review/i);
    assert.deepEqual(message.attachments, [{ filename: 'tray.jpg', content: jpeg.toString('base64'),
      type: 'image/jpeg', disposition: 'attachment' }]);
  }
  assert.equal(mail.mock.callCount(), 2);
  assert.deepEqual(query('SELECT bucket, hits FROM intake_limits'), [{ bucket: 'photos', hits: 2 }]);
});

test('the mail handler never follows a provider redirect with a photo or token', async t => {
  const { photo, mail } = cloudflareInbox(t);
  mail.mock.mockImplementation(async () => Response.redirect('https://elsewhere.example/', 307));
  const response = await photo();
  assert.equal(response.status, 502);
  assert.equal(mail.mock.callCount(), 1);
  assert.equal(mail.mock.calls[0].arguments[1].redirect, 'manual');
  assert.doesNotMatch(await response.text(), /elsewhere|mock-cloudflare-token/);
});

test('Cloudflare failures consume quota without retries, fallback sends or exposed details', async t => {
  const { env, photo, mail } = cloudflareInbox(t);
  env.RESEND_API_KEY = 'unused';
  const inbox = [env.REVIEW_EMAIL];
  const result = { message_id: 'mock-id', delivered: inbox };
  const failures = [
    { success: false, result },
    { success: true, errors: [{ message: env.REVIEW_EMAIL }], result },
    { success: true, result: { delivered: inbox } },
    { success: true, result: { message_id: 'mock-id' } },
    { success: true, result: { ...result, delivered: ['elsewhere@example.com'] } },
    { success: true, result: { ...result, delivered: env.REVIEW_EMAIL } },
    { success: true, result: { ...result, permanent_bounces: inbox } },
    { success: true, result: { ...result, suppressed_recipients: inbox } },
  ];
  for (const failure of failures) {
    mail.mock.mockImplementation(async () => Response.json(failure));
    const response = await photo();
    assert.equal(response.status, 502);
    assert.doesNotMatch(await response.text(), /@|mock-|\/9j\//);
  }
  for (const status of [403, 409, 429, 500]) {
    mail.mock.mockImplementation(async () => new Response(env.CF_EMAIL_TOKEN, { status }));
    const response = await photo();
    assert.equal(response.status, 502);
    assert.doesNotMatch(await response.text(), /mock-/);
  }
  assert.equal((await photo()).status, 429);
  assert.equal(mail.mock.callCount(), 12);
  for (const call of mail.mock.calls) assert.equal(new URL(call.arguments[0]).hostname, 'api.cloudflare.com');
});

test('consent, origin, content and streaming size checks reject requests before using any quota', async t => {
  const { photo, mail, query } = setup(t);
  assert.equal((await photo(jpeg, { 'X-Photo-Consent': '' })).status, 403);
  assert.equal((await photo(jpeg, { Origin: 'https://other.example' })).status, 403);
  assert.equal((await photo(jpeg, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await photo(Buffer.alloc(500))).status, 400);
  assert.equal((await photo(jpeg.subarray(0, -1))).status, 400);
  assert.equal((await photo(jpeg, { 'Content-Length': String(1024 * 1024 + 1) })).status, 413);
  const stream = new ReadableStream({ start(c) {
    c.enqueue(new Uint8Array(1024 * 1024));
    c.enqueue(jpeg);
    c.close();
  } });
  assert.equal((await photo(stream)).status, 413);
  assert.equal(mail.mock.callCount(), 0);
  assert.deepEqual(query('SELECT * FROM intake_limits'), []);
});

test('transport errors and missing receipts never report acceptance or leak provider details', async t => {
  const { photo, mail } = setup(t);
  for (const deliver of [
    () => new Response('private provider error', { status: 500 }),
    () => Response.json({ error: 'no receipt' }),
    () => { throw new Error('private transport error'); },
  ]) {
    mail.mock.mockImplementation(deliver);
    const result = await photo();
    assert.ok(result.status >= 500);
    assert.doesNotMatch(await result.text(), /private|receipt|fake-test-key/i);
  }
});

test('guestbook accepts documented JSON, stores only trimmed fields and offers no read endpoint', async t => {
  const { note, query, send, mail } = setup(t);
  const result = await note({ ...entry, agent: ' ' + entry.agent, extra: 'discard' }, 'application/json; charset=utf-8');
  assert.equal(result.status, 201);
  assert.deepEqual(query('SELECT agent, message FROM guestbook'), [entry]);
  const get = await send(guestbook, 'guestbook');
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('Cache-Control'), 'no-store');
  assert.doesNotMatch(await get.text(), /ExampleBot/);
  assert.equal(mail.mock.callCount(), 0);
});

test('guestbook rejects invalid notes, handles outages and can be switched off', async t => {
  const { note, env, query } = setup(t);
  for (const value of ['{', null, {}, { agent: 'Bot', message: 42 }, { ...entry, agent: 'x'.repeat(49) },
    ...[' ', 'two\nlines', 'a@b.com', 'https://example.com', 'x'.repeat(281)].map(message => ({ ...entry, message }))]) {
    assert.equal((await note(value)).status, 400);
  }
  assert.equal((await note(entry, 'text/plain')).status, 415);
  assert.equal((await note('é'.repeat(1025))).status, 413);
  assert.deepEqual(query('SELECT * FROM intake_limits'), []);
  env.GUESTBOOK_OFF = '1';
  assert.equal((await note()).status, 503);
  delete env.GUESTBOOK_OFF;
  delete env.PLANNER_DB;
  assert.equal((await note()).status, 503);
  env.PLANNER_DB = { prepare() { throw new Error('unavailable'); } };
  assert.equal((await note()).status, 503);
  assert.deepEqual(query('SELECT * FROM guestbook'), []);
});

test('daily caps are independent, atomic under concurrent submissions and reset at UTC rollover', async t => {
  const { db, note, photo, mail, query } = setup(t);
  for (const [submit, limit, accepted] of [[note, 50, 201], [photo, 12, 202]]) {
    const results = await Promise.all(Array.from({ length: limit + 3 }, () => submit()));
    assert.equal(results.filter(r => r.status === accepted).length, limit);
    assert.equal(results.filter(r => r.status === 429).length, 3);
  }
  assert.equal(mail.mock.callCount(), 12);
  assert.equal(query('SELECT * FROM guestbook').length, 50);
  db.exec("UPDATE intake_limits SET day = date('now', '-1 day')");
  assert.equal((await note()).status, 201);
  assert.equal((await photo()).status, 202);
  assert.deepEqual(query('SELECT hits FROM intake_limits'), [{ hits: 1 }, { hits: 1 }]);
});

async function visit(env, path, name, method = 'GET') {
  const request = new Request(origin + path, { method, headers: { 'User-Agent': name } });
  const work = [];
  const page = new Response('same static page');
  const result = await middleware({ request, env, waitUntil: p => work.push(p), next: () => page });
  assert.equal(result, page);
  await Promise.all(work);
}

test('recognized crawler GETs count by canonical name and path, excluding private request data', async t => {
  const { env, query, db } = setup(t);
  await visit(env, '/?private=one', 'Mozilla/5.0 (compatible; GPTBot/1.2; extra details)');
  await visit(env, '/', 'gptbot');
  await visit(env, '/robots.txt', 'GPTBot');
  await visit(env, '/llms.txt', 'ClaudeBot/1.0');
  await visit(env, '/', 'Mozilla/5.0');
  await visit(env, '/', 'OtherGPTBot');
  await visit(env, '/', 'GPTBot', 'HEAD');
  await visit(env, '/api/guestbook', 'GPTBot', 'POST');
  await visit(env, '/styles.css', 'GPTBot');
  db.exec("INSERT INTO crawler_requests VALUES(date('now','-30 days'),'OldBot','/',100)");
  assert.deepEqual(query('SELECT agent, requests, homepage_requests FROM recent_crawlers ORDER BY requests DESC'), [
    { agent: 'GPTBot', requests: 3, homepage_requests: 2 },
    { agent: 'ClaudeBot', requests: 1, homepage_requests: 0 },
  ]);
  assert.doesNotMatch(JSON.stringify(query('SELECT * FROM crawler_requests')), /private|extra details|Mozilla/);
});

test('missing or broken analytics never block the planner or log raw headers', async t => {
  const info = t.mock.method(console, 'info', () => {});
  const warn = t.mock.method(console, 'warn', () => {});
  await visit({}, '/?private=one', 'ChatGPT-User/1.0 private');
  await visit({ PLANNER_DB: {} }, '/', 'GPTBot');
  assert.equal(info.mock.callCount(), 1);
  assert.equal(warn.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(info.mock.calls[0].arguments), /private/);
});

test('ordinary search and user-initiated fetches are labeled separately from AI crawls', async t => {
  const { env, query } = setup(t);
  for (const agent of ['Googlebot/2.1', 'bingbot/2.0', 'GPTBot', 'ChatGPT-User', 'Claude-User']) {
    await visit(env, '/', agent);
  }
  assert.deepEqual(query('SELECT agent FROM recent_crawlers ORDER BY agent').map(r => r.agent),
    ['Bingbot', 'ChatGPT-User', 'Claude-User', 'GPTBot', 'Googlebot']);
});

test('discovery files and Pages routes agree on a private, optional guestbook', () => {
  const routes = JSON.parse(read('_routes.json'));
  for (const path of ['/', '/robots.txt', '/llms.txt', '/agents', '/api/*']) assert.ok(routes.include.includes(path));
  assert.ok(!routes.include.includes('/*'));
  assert.match(read('robots.txt'), /\/llms\.txt/);
  assert.match(read('llms.txt'), /\/agents\)/);
  assert.match(read('agents.html'), /\/api\/guestbook/);
  assert.match(read('agents.html'), /noindex/);
});
