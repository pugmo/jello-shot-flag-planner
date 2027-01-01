import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewPage, resultPage } from '../functions/lib/review-page.js';

const sample = {
  id: '317a0ba8-b1e3-46e6-92d7-8abedc1db796',
  token: 'example_9-xV7d'.repeat(3),
  action: 'approve',
  photo: '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAACAAIBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP7//2Q==',
};
const actions = { approve: 'Approve and publish', reject: 'Reject and delete', remove: 'Remove from gallery' };

test('each private review displays a local image and exactly one explicit POST action', () => {
  for (const [action, button] of Object.entries(actions)) {
    const html = reviewPage({ ...sample, action });
    assert.match(html, /content="noindex,nofollow"/);
    assert.match(html, /name="referrer" content="strict-origin"/);
    assert.equal(html.match(/<form\b/g).length, 1);
    assert.equal(html.match(/<button\b/g).length, 1);
    assert.match(html, /<form method="post" action="\/api\/review">/);
    assert.ok(html.includes('>' + button + '</button>'));
    assert.ok(html.includes('src="data:image/jpeg;base64,' + sample.photo + '"'));
    assert.doesNotMatch(html, /<script|\bhref=|url\(|https?:|\bon\w+=/i);
    assert.equal(html.split(sample.token).length, 2);
    for (const [name, value] of Object.entries({ id: sample.id, token: sample.token, action, stage: 'confirm' })) {
      assert.ok(html.includes(`<input type="hidden" name="${name}" value="${value}">`));
    }
  }
});

test('invalid fields and inherited object properties never render a form or inject markup', () => {
  for (const field of Object.keys(sample)) {
    for (const value of ['"><script>alert(1)</script>', '', null, ['approve']]) {
      assert.equal(reviewPage({ ...sample, [field]: value }), resultPage('expired'));
    }
  }
  for (const key of ['constructor', '__proto__', 'toString', 'publish']) {
    assert.equal(reviewPage({ ...sample, action: key }), resultPage('expired'));
    assert.equal(resultPage(key), resultPage('error'));
  }
});

test('confirmation receipts contain no photo or moderation controls', () => {
  const statuses = new Set();
  for (const status of ['approved', 'rejected', 'removed', 'expired', 'error']) {
    const html = resultPage(status);
    statuses.add(html.match(/<h1>(.*?)<\/h1>/)[1]);
    assert.doesNotMatch(html, /<img|<script|<form|<input|\/api\/review|https?:/);
    assert.ok(html.includes(status === 'approved' ? 'href="/#gallery"' : 'href="/"'));
  }
  assert.equal(statuses.size, 5);
});

const { chromium } = await import('playwright-core').catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  return {};
});

test('mobile moderation submits only after a tap, with JavaScript disabled', {
  skip: !chromium && 'Install playwright-core and Chrome for browser checks',
}, async t => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
  t.after(() => browser.close());
  const tab = await browser.newPage({ viewport: { width: 320, height: 568 }, hasTouch: true, javaScriptEnabled: false });
  const origin = 'https://planner.test';
  let action;
  const submitted = [];
  await tab.route('**/*', route => {
    const req = route.request();
    if (req.url() !== origin + '/api/review') return route.abort();
    if (req.method() === 'POST') submitted.push(req);
    return route.fulfill({
      contentType: 'text/html',
      headers: { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" },
      body: req.method() === 'POST' ? resultPage('approved') : reviewPage({ ...sample, action }),
    });
  });
  for (action of Object.keys(actions)) {
    await tab.goto(origin + '/api/review');
    assert.equal(submitted.length, 0);
    const button = tab.getByRole('button', { name: actions[action] });
    const box = await button.boundingBox();
    assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= 320);
    await Promise.all([tab.waitForNavigation(), button.tap()]);
    assert.equal(submitted.length, 1);
    const post = submitted.pop();
    assert.equal(post.headers().origin, origin);
    assert.equal(post.headers().referer, origin + '/');
    assert.deepEqual(Object.fromEntries(new URLSearchParams(post.postData())), {
      id: sample.id, token: sample.token, action, stage: 'confirm',
    });
  }
});
