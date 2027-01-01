import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { trayPhoto } from '../functions/lib/photo.js';

const { chromium } = await import('playwright-core').catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  return {};
});

const fixture = { name: 'two-color.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">' +
  '<rect fill="#b22234" width="100" height="100"/>' +
  '<rect fill="#1f6fe0" x="100" width="100" height="100"/></svg>') };

test('photo to printable recipe and separate voluntary submission', {
  skip: !chromium && 'Install playwright-core and Chrome for browser checks',
}, async t => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const errors = [], api = [];
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(error.message));
  // Fulfill from files and replace the email API. No live requests.
  let status = 503;
  await page.route('**/*', async route => {
    const request = route.request();
    const { host, pathname } = new URL(request.url());
    if (host !== 'planner.test') return route.abort();
    if (pathname === '/api/submissions') {
      api.push(request);
      if (request.method() === 'GET') return route.fulfill({ json: { enabled: true } });
      return route.fulfill({ status, json: {} });
    }
    const file = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!/^(ads\/)?[a-z0-9.-]+\.(js|css|html|png)$/.test(file)) return route.abort();
    return route.fulfill({ path: fileURLToPath(new URL('../' + file, import.meta.url)) });
  });
  await page.goto('https://planner.test/');
  const click = id => page.locator('#' + id).click();
  const text = id => page.locator('#' + id).innerText();
  const focused = () => page.evaluate(() => document.activeElement.id);
  const original = await text('totalCount');

  await t.test('failed file selection recovers, 50-shot limit fits and preview agrees with tally', async () => {
    await click('fromPhoto');
    const input = page.locator('#imageFile');
    await input.setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('invalid') });
    await page.waitForFunction(() => document.querySelector('#imgMessage').innerText.includes('JPEG'));
    assert.ok(await page.isDisabled('#applyImage'));
    await input.setInputFiles(fixture);
    await page.waitForSelector('#applyImage:enabled');
    await page.fill('#imgBudget', '0');
    await page.keyboard.press('Tab');
    assert.equal(await page.inputValue('#imgBudget'), '1');
    await page.fill('#imgBudget', '50');
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => document.querySelector('#imgMeta').innerText === '50 shots · 2 colors · 6 boxes');
    const pixel = () => page.evaluate(() => document.getElementById('imagePreview').getContext('2d').getImageData(0,0,1,1).data[3]);
    assert.equal(await pixel(), 0);
    await click('comparePhoto');
    assert.equal(await pixel(), 255);
    await click('comparePhoto');
    assert.equal(await pixel(), 0);
    assert.ok(await page.evaluate(() => document.querySelector('main').inert));
    await click('applyImage');
    assert.equal(await focused(), 'fromPhoto');
    assert.equal(await text('totalCount'), '50');
    assert.equal(await page.locator('#grid .filled').count(), 50);
    assert.deepEqual(await page.locator('.tally-num').allTextContents(), ['25','25']);
    assert.match(await text('liquorOutput'), /6 boxes/);
    assert.match(await text('liquorOutput'), /24 fl oz/);
    assert.equal(api.length, 0);
  });

  await t.test('print mode includes all rows, per-color directions and no ads, Escape restores focus', async () => {
    await page.click('a.prep-link');
    assert.equal(await focused(), 'prepList');
    await click('openInstructions');
    assert.equal(await focused(), 'closeInstructions');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await focused(), 'printRecipe');
    await page.keyboard.press('Tab');
    assert.equal(await focused(), 'closeInstructions');
    assert.match(await text('recipeSummary'), /50 planned · about 10 extra/);
    assert.equal(await page.locator('#recipeBatches li').count(), 2);
    assert.match(await text('recipeBatches'), /3 cups boiling water \+ 1½ cups chilled vodka \+ 1½ cups cold water/);
    await page.emulateMedia({ media: 'print' });
    assert.ok(await page.isVisible('#grid'));
    assert.ok(await page.isVisible('#recipeBatches'));
    assert.ok(await page.isHidden('#adbar'));
    assert.ok(await page.isHidden('#shareTray'));
    assert.ok(await page.isHidden('.ad-mrec'));
    await page.emulateMedia({ media: 'screen' });
    await page.keyboard.press('Escape');
    assert.equal(await focused(), 'openInstructions');
  });

  await t.test('changing yield preserves concentrations, alcohol-free and empty states remain consistent', async () => {
    await page.fill('#yield', '13');
    await page.keyboard.press('Tab');
    assert.match(await text('liquorOutput'), /4 boxes/);
    assert.match(await text('liquorOutput'), /16 fl oz/);
    await page.focus('#strength');
    await page.keyboard.press('Home');
    await click('openInstructions');
    assert.match(await text('recipeColdLine'), /^1 cup cold water$/);
    assert.doesNotMatch(await text('modalOverlay'), /vodka|spirit/i);
    await click('closeInstructions');
    await click('undoPhoto');
    assert.equal(await text('totalCount'), original);
    assert.equal(await focused(), 'fromPhoto');
    await click('clearGrid');
    assert.equal(await text('totalCount'), '0');
    assert.ok(await page.isDisabled('#openInstructions'));
    assert.equal(api.length, 0);
  });

  await t.test('email requires a separate photo, consent and a successful response', async () => {
    await page.click('#shareTray summary');
    await page.waitForSelector('#trayForm');
    assert.match(await text('trayForm'), /Cloudflare.*private preview.*seven days/);
    assert.equal(api.length, 1);
    assert.equal(api[0].method(), 'GET');
    assert.ok(await page.isDisabled('#sendTray'));
    assert.equal(await page.locator('#trayFile').inputValue(), '');
    await page.setInputFiles('#trayFile', fileURLToPath(new URL('../favicon.png', import.meta.url)));
    await page.waitForSelector('#trayPreview');
    assert.ok(await page.isDisabled('#sendTray'));
    await page.check('#trayConsent');
    await click('sendTray');
    await page.waitForFunction(() => document.querySelector('#shareStatus').innerText.includes('try again'));
    assert.equal(api.length, 2);
    assert.equal(api[1].headers()['x-photo-consent'], 'yes');
    assert.equal(api[1].headers()['content-type'], 'image/jpeg');
    assert.equal(api[1].postDataBuffer().readUInt16BE(), 0xffd8);
    assert.ok(trayPhoto(api[1].postDataBuffer()), 'server accepts the JPEG generated by this browser');
    status = 202;
    await click('sendTray');
    await page.waitForSelector('#trayForm', { state: 'hidden' });
    assert.match(await text('shareStatus'), /sent for review/);
    assert.equal(api.length, 3);
  });
  assert.deepEqual(errors, []);
});
