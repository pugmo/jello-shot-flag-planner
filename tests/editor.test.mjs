// node --test tests/editor.test.mjs
// Geometry runs in plain Node. Browser checks also need playwright-core and Chrome.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const source = readFileSync(new URL('app.js', root), 'utf8');

test('all shape masks have paintable cells and are horizontally symmetric', () => {
  const inside = vm.runInNewContext(source.slice(
    source.indexOf('function insideShape('), source.indexOf('function recomputeActive(')
  ) + '\ninsideShape', { Math });
  for (const shape of ['rectangle', 'circle', 'diamond', 'triangle', 'heart', 'star']) {
    for (let cols = 1; cols <= 60; cols++) {
      for (let rows = 1; rows <= 40; rows++) {
        let painted = false;
        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < Math.ceil(cols / 2); x++) {
            const a = inside(shape, x, y, cols, rows);
            const b = inside(shape, cols - x - 1, y, cols, rows);
            if (a !== b) assert.fail(shape + ' asymmetric at ' + [x, y, cols, rows]);
            if (a) painted = true;
          }
        }
        assert.ok(painted, shape + ' empty at ' + [cols, rows]);
      }
    }
  }
});

const { chromium } = await import('playwright-core').catch(error => {
  if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  return {};
});
test('layout editor in Chromium', { skip: !chromium && 'Install playwright-core to run editor browser checks' }, async t => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 1366, height: 768 } });
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://**/*', r => r.abort());
  await page.goto(new URL('index.html', root).href);
  const total = async () => Number(await page.textContent('#totalCount'));
  const frame = () => page.evaluate(() => new Promise(requestAnimationFrame));
  const resize = async (cols, rows) => {
    await page.fill('#cols', String(cols));
    await page.fill('#rows', String(rows));
    await page.click('#applyGrid');
  };

  await t.test('the photo entry point and example fit on first screen at six common sizes', async () => {
    for (const [width, height] of [[320, 640], [390, 844], [768, 1024], [1024, 768], [1366, 768], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      assert.equal(await page.evaluate(() => document.body.scrollWidth), width);
      for (const id of ['#fromPhoto', '#grid']) {
        const rect = await page.locator(id).boundingBox();
        assert.ok(rect.y >= 0 && rect.y + rect.height <= height, id + ' outside screen at ' + width);
      }
    }
    assert.ok(await total() > 0);
  });

  await t.test('invalid resize is rejected, a fast brush stroke covers all 60 cells, right drag erases and undo restores', async () => {
    const count = await total();
    await resize(61, 40);
    assert.equal(await total(), count);
    await resize('2e1', '1e1');
    assert.deepEqual(await page.evaluate(() => [state.cols, state.rows]), [20, 10]);
    await resize(60, 40);
    await page.click('#clearGrid');
    assert.equal(await total(), 0);
    const drag = async button => {
      const grid = await page.locator('#grid').boundingBox();
      const y = grid.y + grid.height / 80;
      await page.mouse.move(grid.x + grid.width / 120, y);
      await page.mouse.down({ button });
      await page.mouse.move(grid.x + grid.width * 119 / 120, y);
      await page.mouse.up({ button });
      await frame();
    };
    await drag('left');
    assert.equal(await total(), 60);
    await drag('right');
    assert.equal(await total(), 0);
    await page.click('#undo');
    assert.equal(await total(), 60);
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await total(), 0);
  });

  await t.test('painting a full row within one animation frame schedules exactly one tally', async () => {
    const results = await page.evaluate(async () => {
      const original = updateTally;
      let renders = 0;
      updateTally = () => { renders++; original(); };
      try {
        state.painting = {};
        paintLine(-1, 0, state.selected);
        paintLine(0, 59, state.selected);
        await new Promise(requestAnimationFrame);
        return [renders, Number(els.totalCount.textContent)];
      } finally {
        updateTally = original;
        state.painting = false;
      }
    });
    assert.deepEqual(results, [1, 60]);
  });

  await t.test('keyboard navigation, clear, redo, masks and presets keep counts and focus in sync', async () => {
    await page.click('#flagPreset');
    assert.equal(await total(), 299);
    await page.getByRole('button', { name: 'Heart', exact: true }).click();
    const heart = await total();
    assert.ok(heart < 299 && heart > 0);
    assert.equal(await page.locator('.cell:not(.inactive)').count(), heart);
    await page.click('#undo');
    assert.equal(await total(), 299);
    await page.click('#clearGrid');
    await page.focus('#grid');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Space');
    await frame();
    assert.equal(await total(), 1);
    await page.keyboard.press('Delete');
    await frame();
    assert.equal(await total(), 0);
    await page.keyboard.press('Control+z');
    assert.equal(await total(), 1);
    await page.click('#redo');
    assert.equal(await total(), 0);
  });

  await t.test('color input commits once, rename keeps the next click, and replacing colors merges batches', async () => {
    await page.click('#cocktailPreset');
    const original = await total();
    const inputs = await page.evaluate(() => {
      const before = state.palette.length;
      for (const hex of ['#111111', '#222222', '#333333']) {
        els.colorInput.value = hex;
        els.colorInput.dispatchEvent(new Event('input'));
      }
      const whileMoving = state.palette.length;
      els.colorInput.dispatchEvent(new Event('change'));
      return [whileMoving - before, state.palette.length - before];
    });
    assert.deepEqual(inputs, [0, 1]);
    await page.click('.swatch[aria-label="Red"]');
    await page.fill('#colorName', 'Summer cherry');
    await page.click('.swatch[aria-label="Pink"]');
    assert.equal(await page.inputValue('#colorName'), 'Pink');
    assert.match(await page.textContent('#tallyList'), /Summer cherry/);
    const batches = await page.locator('#tallyList li').count();
    await page.locator('#replaceColor').evaluate(input => {
      input.value = '#b22234';
      input.dispatchEvent(new Event('change'));
    });
    assert.equal(await page.locator('#tallyList li').count(), batches - 1);
    assert.equal(await total(), original);
    await page.click('#removeColor');
    assert.ok(await total() < original);
    await page.click('#undo');
    assert.equal(await total(), original);
  });

  await t.test('mobile zoom supports taps on a dense grid without overflowing the document', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await resize(60, 40);
    await page.click('#clearGrid');
    await page.tap('#zoomGrid');
    await page.tap('#shot-0');
    await frame();
    assert.equal(await total(), 1);
    assert.equal(await page.evaluate(() => document.body.scrollWidth), 390);
    await page.tap('.eraser');
    await page.tap('#shot-0');
    await frame();
    assert.equal(await total(), 0);
    await page.tap('#zoomGrid');
    assert.equal(await page.getAttribute('#zoomGrid', 'aria-pressed'), 'false');
  });

  await t.test('paste opens a private preview only in the editor and never applies without confirmation', async () => {
    await page.click('#cocktailPreset');
    const before = await total();
    const prevented = await page.evaluate(async () => {
      const sample = document.createElement('canvas');
      sample.width = sample.height = 32;
      sample.getContext('2d').fillRect(0, 0, 32, 32);
      const blob = await new Promise(resolve => sample.toBlob(resolve));
      const data = new DataTransfer();
      data.items.add(new File([blob], 'pasted.png', { type: 'image/png' }));
      return ['#colorName', '#grid'].map(id => !document.querySelector(id).dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
      ));
    });
    assert.deepEqual(prevented, [false, true]);
    await page.waitForSelector('#applyImage:enabled');
    await page.click('#cancelImage');
    assert.equal(await total(), before);
  });

  await t.test('PNG export is a valid image at the layout aspect ratio', async () => {
    const downloaded = page.waitForEvent('download');
    await page.click('#exportPng');
    const png = readFileSync(await (await downloaded).path());
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    const ratio = png.readUInt32BE(16) / png.readUInt32BE(20);
    const gridRatio = await page.evaluate(() => state.cols / state.rows);
    assert.ok(Math.abs(ratio - gridRatio) < 0.05);
  });

  await t.test('controls fit at 200% text size on mobile, tablet and desktop', async () => {
    await page.click('#cocktailPreset');
    await page.addStyleTag({ content: 'html { font-size: 200% }' });
    for (const width of [320, 390, 834, 1366]) {
      await page.setViewportSize({ width, height: 844 });
      const clipped = await page.evaluate(() => {
        const items = document.querySelectorAll('body, .topbar, .controls, .controls button, .shapes, .grid-dims label');
        return [...items].filter(el => el.scrollWidth > el.clientWidth + 2).map(el => el.className);
      });
      assert.deepEqual(clipped, [], 'overflow at ' + width);
    }
  });
  assert.deepEqual(errors, []);
});
