import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const { chromium } = await import('playwright-core').catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  return {};
});

const tray = n => {
  const id = '01234567-89ab-4cde-8234-' + String(n).padStart(12, '0');
  return { id, approved: '2026-12-31T00:00:00Z', url: '/api/gallery/' + id };
};

test('public tray gallery', {
  skip: !chromium && 'Install playwright-core and Chrome for the browser checks',
}, async t => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ hasTouch: true });
  page.setDefaultTimeout(4500);
  const jpeg = Buffer.from(await page.evaluate(() =>
    document.createElement('canvas').toDataURL('image/jpeg').split(',')[1]), 'base64');
  const errors = [], requests = [];
  page.on('pageerror', e => errors.push(e.message));
  let manifest, secondPage;
  const removed = new Set();
  await page.route('**/*', route => {
    const { host, pathname, searchParams } = new URL(route.request().url());
    if (host !== 'planner.test') {
      if (route.request().resourceType() === 'image') errors.push('Unexpected image host ' + host);
      return route.abort();
    }
    if (pathname === '/api/gallery') {
      const cursor = searchParams.get('cursor');
      requests.push(cursor);
      return route.fulfill(cursor ? secondPage : manifest);
    }
    if (pathname.startsWith('/api/gallery/')) {
      requests.push(pathname);
      return route.fulfill(removed.has(pathname) ? { status: 404 } :
        { contentType: 'image/jpeg', headers: { 'Cache-Control': 'no-store' }, body: jpeg });
    }
    if (pathname === '/api/submissions') return route.fulfill({ json: { enabled: true } });
    const file = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!/^(ads\/)?[a-z0-9.-]+\.(js|css|html|png)$/.test(file)) return route.abort();
    return route.fulfill({ path: fileURLToPath(new URL('../' + file, import.meta.url)) });
  });
  const load = async response => {
    manifest = response;
    requests.length = 0;
    await page.goto('https://planner.test/', { waitUntil: 'networkidle' });
  };
  const tiles = page.locator('.gallery-grid button');
  const viewer = page.locator('.gallery-view');
  const fit = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  await t.test('empty, missing and malformed lists keep the gallery hidden and the planner usable', async () => {
    for (const reply of [{ status: 503 }, { json: {} }, { json: { items: [], next: null } }]) {
      await load(reply);
      assert.deepEqual(requests, [null]);
      assert.ok(await page.isHidden('#gallery'));
      assert.ok(await page.isEnabled('#fromPhoto'));
    }
  });

  await t.test('only accepted local photo paths are requested and pagination is explicit', async () => {
    const cursor = 'page 2/+&=';
    await load({ json: { items: [
      tray(1), tray(1), null, { ...tray(2), approved: null },
      { ...tray(3), url: 'https://elsewhere.test/tray.jpg' }, { ...tray(4), url: tray(5).url },
    ], next: cursor } });
    assert.equal(await tiles.count(), 1);
    await page.locator('#gallery').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector('.gallery-grid img')?.naturalWidth);
    assert.deepEqual(requests, [null, tray(1).url]);
    assert.equal(await tiles.first().locator('img').getAttribute('loading'), 'lazy');
    secondPage = { status: 503 };
    await page.click('.gallery-more');
    await page.getByText(/couldn’t load more trays/i).waitFor();
    assert.equal(await tiles.count(), 1);
    secondPage = { json: { items: [tray(1), tray(2), tray(3)], next: null } };
    await page.click('.gallery-more');
    await page.waitForSelector('.gallery-more', { state: 'hidden' });
    assert.equal(await tiles.count(), 3);
    assert.equal(requests.filter(r => r === cursor).length, 2);
    assert.ok(await tiles.nth(1).evaluate(tile => tile === document.activeElement));
  });

  await t.test('dialog supports keyboard, touch, all four themes and print exclusion', async () => {
    await load({ json: { items: [tray(1), tray(2), tray(3)], next: null } });
    for (const [width, theme] of [[1366, 'light'], [320, 'dark'], [768, 'sage'], [390, 'rose']]) {
      await page.setViewportSize({ width, height: 700 });
      await page.click('button[data-theme=' + theme + ']');
      await fit();
      await tiles.first().focus();
      await page.keyboard.press('Enter');
      await viewer.locator('img').waitFor();
      assert.ok(await viewer.getByLabel('Close photo').evaluate(b => b === document.activeElement));
      await fit();
      await page.keyboard.press('ArrowLeft');
      await viewer.getByText('Tray 3 of 3').waitFor();
      await page.keyboard.press('ArrowRight');
      await viewer.getByText('Tray 1 of 3').waitFor();
      await page.keyboard.press('Escape');
      assert.ok(await tiles.first().evaluate(tile => tile === document.activeElement));
      await tiles.last().tap();
      await viewer.locator('img').waitFor();
      await viewer.getByLabel('Previous photo').tap();
      await viewer.getByText('Tray 2 of 3').waitFor();
      await viewer.getByLabel('Close photo').tap();
      assert.ok(await viewer.isHidden());
    }
    await page.emulateMedia({ media: 'print' });
    assert.ok(await page.isHidden('#gallery'));
    await page.emulateMedia({ media: 'screen' });
    await page.click('.gallery-heading a');
    await page.waitForSelector('#trayForm');
    assert.equal(new URL(page.url()).hash, '#shareTray');
  });

  await t.test('a removed photo cannot reopen from memory and broken thumbnails disappear', async () => {
    await load({ json: { items: [tray(1), tray(2), tray(3)], next: null } });
    await tiles.first().scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector('.gallery-grid img')?.naturalWidth);
    removed.add(tray(1).url);
    await tiles.first().click();
    await page.getByText('This tray is no longer available.').waitFor();
    assert.ok(await viewer.isHidden());
    assert.equal(await tiles.count(), 2);
    await load({ json: { items: [tray(1), tray(2)], next: null } });
    await page.locator('#gallery').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelectorAll('.gallery-grid button').length === 1);
    await fit();
    await tiles.first().click();
    await viewer.locator('img').waitFor();
    assert.ok(await viewer.getByLabel('Next photo').isHidden());
    await page.keyboard.press('Escape');
    removed.add(tray(2).url);
    await tiles.first().click();
    await page.waitForSelector('#gallery', { state: 'hidden' });
    assert.ok(await viewer.isHidden());
  });
  assert.deepEqual(errors, []);
});
