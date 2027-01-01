// node --test tests/photo.test.cjs
// Compare another revision (metrics only) with PHOTO_REF=7289f4d node tests/photo.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const Recipes = require('../recipes.js');
const ref = process.env.PHOTO_REF;
const code = ref
  ? execFileSync('git', ['show', ref + ':app.js'], { cwd: root, encoding: 'utf8' })
  : fs.readFileSync(path.join(root, 'app.js'), 'utf8');

// Simulate a canvas after decoding. Exercise the same JS the browser uses, from
// source conversion through quantization, without a browser or npm packages.
const fields = new Map();
const images = [], activeURLs = new Set();
class FakeImage {
  constructor() {
    images.push(this);
    this.naturalWidth = this.naturalHeight = 1;
    this.rgba = new Uint8ClampedArray([255, 255, 255, 255]);
  }
}
const objectURLs = {
  createObjectURL() {
    const id = 'blob:' + images.length;
    activeURLs.add(id);
    return id;
  },
  revokeObjectURL(id) { activeURLs.delete(id); },
};
const document = {
  getElementById(id) {
    if (!fields.has(id)) fields.set(id, {
      value: '', checked: false, setAttribute() {}, append() {}, replaceChildren() {}, classList: { toggle() {} }
    });
    return fields.get(id);
  },
  createElement(type) {
    if (type === 'span') return { style: {}, setAttribute() {} };
    return {
      getContext() {
        return {
          beginPath() {}, arc() {}, fill() {}, stroke() {},
          drawImage(image) { this.image = image; },
          getImageData() { return { data: this.image.rgba }; }
        };
      }
    };
  }
};
const src = code.slice(code.indexOf('const imgEls ='), code.indexOf('// --- Pointer painting'));
const photo = vm.runInThisContext(`(function(document, Recipes, Image, URL) {
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const state = {yieldPerBox: 10};
  ${src}
  return {
    loadImageFile,
    cancel() { cancelPhotoWork(); },
    result() { return imgResult; },
    lab(hex) { return rgbLinToOklab(hex.slice(1).match(/../g).map(h => srgbToLinear(parseInt(h, 16)))); },
    image(image) {
      imgImage = image;
      imgSrc = buildImageSource(image);
      imgCellCache = null;
    },
    budget(n) {
      imgEls.budget.value = n;
      fitPhotoToBudget();
      return computeImageResult();
    },
    zoom(scale, x, y) {
      imgEls.zoom.value = scale * 100;
      imgPan = {x, y};
    },
    run(detail, colors, vibrance = 0, dropBg = false, dither = false, gelatin = false) {
      imgEls.detail.value = detail;
      imgEls.colors.value = colors;
      imgEls.vibrance.value = vibrance;
      imgEls.dropBg.checked = dropBg;
      imgEls.dither.checked = dither;
      if (imgEls.gelatin) imgEls.gelatin.checked = gelatin;
      return computeImageResult();
    }
  };
})`)(document, Recipes, FakeImage, objectURLs);
fields.get('imagePreview').getContext = () => document.createElement('canvas').getContext();

function fixture(w, h, paint) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  const colors = [];
  for (let i = 0; i < w * h; i++) {
    const hex = paint(i % w, (i / w) | 0);
    colors.push(hex);
    if (hex) rgba.set([...hex.slice(1).match(/../g).map(v => parseInt(v, 16)), 255], i * 4);
  }
  photo.image({ naturalWidth: w, naturalHeight: h, rgba });
  return colors;
}
const rgb = (...channels) => '#' + channels.map(c =>
  Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('');
const errorSquared = (a, b) => {
  if (!a || !b) return a === b ? 0 : 1;
  const x = photo.lab(a), y = photo.lab(b);
  return x.reduce((total, v, i) => total + (v - y[i]) ** 2, 0);
};
const rmse = (a, b) => Math.sqrt(a.reduce((sum, c, i) => sum + errorSquared(c, b[i]), 0) / a.length);

test('Synthetic color fidelity, in OKLab units (lower is better)', () => {
  const scenes = {
    // A bright, rare accent must not disappear into a large uniform field.
    accent: (x, y) => x === 12 && y === 10 ? '#f5f00e' : x < 2 ? '#ededeb' : '#2e327a',
    sunset: (x, y) => (x - 18) ** 2 + (y - 10) ** 2 <= 8 ? '#fffbd4'
      : y > 14 + Math.sin(x / 2) * 3 ? rgb(60, 35, x * 2 + 40)
      : rgb(120 + y * 7, 65 + y * 5, 252 - y * 11),
    portrait: (x, y) => {
      const r = ((x - 12) / 8) ** 2 + ((y - 10) / 10) ** 2;
      if (r > 1) return rgb(25 + x, 130 + y, 190);
      if (y < 4 || y === 9 && [9, 10, 14, 15].includes(x)) return '#30232c';
      if (y === 14 && x >= 10 && x <= 14) return '#d34060';
      return rgb(233 - r * 40, 180 - r * 65, 155 - r * 52);
    },
    gradient: (x, y) => rgb(40 + 9 * x, 30 + 10 * y, 185 - x * 6),
    sky: (x, y) => y > 10 + 3 * Math.sin(x) ? '#246a44' : y < 3 ? '#ffffff' : '#6ec4f2',
  };
  const scores = {};
  for (const [name, paint] of Object.entries(scenes)) {
    const original = fixture(24, 20, paint);
    const result = photo.run(24, 6);
    scores[name] = +rmse(original, result.cells).toFixed(5);
  }
  const mean = Object.values(scores).reduce((sum, n) => sum + n) / Object.keys(scores).length;
  console.log('Color RMSE', scores, 'mean', mean.toFixed(5));
  if (!ref) {
    assert.equal(scores.accent, 0);
    assert.equal(scores.sky, 0);
    assert.ok(mean < 0.025, 'Mean error exceeds the photo quality budget.');
  }
});

test('Gelatin palette preserves exact pairs and produces valid recipes', { skip: !!ref }, () => {
  let exact = 0;
  const colors = Recipes.colors;
  for (let i = 0; i < colors.length; i++) {
    for (let j = 0; j < i; j++) {
      const expected = fixture(10, 4, x => (x < 5 ? colors[i] : colors[j]).hex);
      const r = photo.run(10, 2, 0, false, false, true);
      if (r.cells.every((hex, k) => hex === expected[k])) exact++;
      const rows = r.palette.map(c => ({ ...c, n: r.cells.filter(v => v === c.hex).length }));
      const recipe = Recipes.calculate(rows, 10, 4);
      assert.equal(recipe.shots, 40);
      for (const batch of recipe.batches) {
        assert.ok(colors.some(c => c.hex === batch.hex && c.name === batch.name));
        assert.equal(batch.suggestion.hex, batch.hex);
      }
    }
  }
  console.log('Exact two-color designs in gelatin mode', exact);
  assert.equal(exact, colors.length * (colors.length - 1) / 2);
});

test('Shot fit obeys limits and photo proportions, even for cutouts and panoramas', { skip: !!ref }, () => {
  for (const [w, h] of [[1, 1], [90, 60], [60, 95], [100, 1], [1, 80], [90, 89]]) {
    for (const cutout of [false, true]) {
      fixture(w, h, (x, y) => cutout && (x > w * 0.5 || y > h * 0.7) ? null : '#f12579');
      photo.run(24, 6);
      for (const limit of [1, 5, 12, 100, 150, 250, 1600, 2400]) {
        const r = photo.budget(limit);
        assert.ok(r.shots <= limit);
        assert.equal(r.shots, r.cells.filter(Boolean).length);
        assert.ok(r.cols <= 60 && r.rows <= 40 && r.cols >= 1 && r.rows >= 1);
        assert.ok(w > h ? Math.abs(r.rows - r.cols * h / w) <= 1 : Math.abs(r.cols - r.rows * w / h) <= 1);
        if (!cutout && w === 90 && h === 60 && limit === 2400) assert.equal(r.shots, 2400);
      }
    }
  }
});

test('thin strokes on transparent or removed backgrounds survive nonmonotonic shot counts', { skip: !!ref }, () => {
  for (const background of [null, '#ffffff']) {
    for (const plus of [false, true]) {
      fixture(100, 100, (x, y) => x === 49 || x === 50 || (plus && (y === 49 || y === 50))
        ? '#cc0011' : background);
      photo.run(40, 3, 0, !!background);
      const result = photo.budget(150);
      assert.equal(result.cols, 39);
      assert.equal(result.shots, plus ? 77 : 39);
      for (let i = 0; i < 39; i++) {
        assert.equal(result.cells[39 * i + 19], '#cc0011');
        if (plus) assert.equal(result.cells[39 * 19 + i], '#cc0011');
      }
    }
  }
});

test('Fractional-area sampling and pan work when upscaling tiny files', { skip: !!ref }, () => {
  fixture(2, 1, x => x ? '#ffffff' : '#000000');
  assert.deepEqual(photo.run(3, 3).cells.slice(0, 3), ['#000000', '#bcbcbc', '#ffffff']);
  photo.zoom(2, 0, 0.5);
  assert.deepEqual(photo.run(30, 3).palette.map(p => p.hex), ['#000000']);
  photo.zoom(2, 1, 0.5);
  assert.deepEqual(photo.run(30, 3).palette.map(p => p.hex), ['#ffffff']);
  photo.zoom(1, 0.5, 0.5);
});

test('Default contrast keeps small shadow details in a low-contrast portrait', () => {
  fixture(150, 100, (x, y) => {
    const pupil = (x - 55) ** 2 + (y - 45) ** 2 < 11 || (x - 95) ** 2 + (y - 45) ** 2 < 11;
    const shade = 145 + 21 * Math.cos(x / 12) + 14 * Math.sin(y / 20);
    return pupil ? '#151410' : rgb(shade + 24, shade, shade - 31);
  });
  const { cells } = photo.run(15, 6, 30);
  const L = cells.map(c => photo.lab(c)[0]);
  const contrast = i => [-16,-15,-14,-1,1,14,15,16].reduce((s, d) => s + L[i+d], 0) / 8 - L[i];
  const mean = (contrast(65) + contrast(69)) / 2;
  console.log('Synthetic eye contrast vs. neighboring dots (higher is better)', mean.toFixed(3));
  if (!ref) assert.ok(mean > 0.13);
});

test('Default conversion preserves flat colors, transparency and enclosed white marks', () => {
  const border = (x, y) => x < 4 || y < 4 || x >= 16 || y >= 16;
  const logo = (x, y) => border(x, y) ? null : (x - 10) ** 2 + (y - 10) ** 2 < 16 ? '#ffffff' : '#b0215a';
  const target = fixture(20, 20, logo);
  const transparent = photo.run(20, 3).cells;
  fixture(20, 20, (x, y) => logo(x, y) || '#ffffff');
  const removed = photo.run(20, 3, 0, true).cells;
  const flat = fixture(20, 20, () => '#ffffff');
  const solid = photo.run(20, 6, 30).cells;
  const scores = [transparent, removed, solid].map((cells, i) => {
    const expected = i === 2 ? flat : target;
    return cells.filter((c, j) => c === expected[j]).length / expected.length;
  });
  console.log('Exact cell accuracy (transparent, solid backdrop, flat white)', scores);
  if (!ref) assert.deepEqual(scores, [1, 1, 1]);
});

test('Palette contains only used colors, respects limits and is deterministic', () => {
  fixture(239, 157, (x, y) => (x < 32 && y < 37) ? null : rgb(x, y, (x ^ y) % 255));
  const t = performance.now();
  for (const n of [2, 3, 6, 12]) {
    for (const dither of [true, false]) {
      const r = photo.run(40, n, 30, false, dither);
      assert.deepEqual(r, photo.run(40, n, 30, false, dither));
      assert.ok(r.palette.length > 0 && r.palette.length <= n);
      assert.equal(r.cells.length, r.cols * r.rows);
      assert.deepEqual(new Set(r.palette.map(p => p.hex)), new Set(r.cells.filter(Boolean)));
      assert.equal(r.palette.length, new Set(r.palette.map(p => p.name)).size);
      for (const color of r.palette) assert.match(color.hex, /^#[a-f0-9]{6}$/);
    }
  }
  console.log('Mean time per conversion, 40 × 26 (ms)', ((performance.now() - t) / 16).toFixed(2));
});

test('Invalid, superseded or canceled decodes cannot apply a stale photo', { skip: !!ref }, () => {
  const file = { size: 1024, type: 'image/png' };
  const apply = fields.get('applyImage'), message = fields.get('imgMessage');
  photo.loadImageFile(file);
  const old = images.at(-1);
  photo.loadImageFile(file);
  const current = images.at(-1);
  old.onload();
  assert.equal(photo.result(), null);
  assert.ok(apply.disabled);
  current.onload();
  assert.ok(!apply.disabled);
  assert.ok(photo.result().shots > 0);
  photo.loadImageFile({ ...file, type: 'text/plain' });
  assert.equal(photo.result(), null);
  assert.ok(apply.disabled);
  assert.match(message.textContent, /choose an image/i);
  photo.loadImageFile({ ...file, size: 50 * 1024 * 1024 });
  assert.match(message.textContent, /too large/i);
  photo.loadImageFile(file);
  images.at(-1).naturalWidth = 0;
  images.at(-1).onerror();
  assert.ok(apply.disabled);
  assert.match(message.textContent, /try saving/i);
  photo.loadImageFile(file);
  images.at(-1).rgba[3] = 0;
  images.at(-1).onload();
  assert.match(message.textContent, /transparent/i);
  photo.loadImageFile(file);
  photo.cancel();
  images.at(-1).onload();
  assert.equal(photo.result(), null);
  assert.equal(activeURLs.size, 0);
});

test('Held-out conversions preserve masks and improve on the original in each size range', {
  skip: !!ref && ref !== 'ffc6d67',
}, () => {
  const { cases, grade, measure, render } = require('../bench/grade.cjs');
  const { scenes } = require('../bench/scenes.cjs');
  const images = scenes('test');
  // Anchor the baseline against ffc6d67 even as shared code evolves.
  const expected = { low: 0.11030, mid: 0.09878, high: 0.08925 };
  for (const [band, baseline] of Object.entries(expected)) {
    const inputs = cases(band, 'test');
    assert.equal(grade(inputs[0], inputs[0].target).loss, 0);
    const old = measure(inputs, 'classic'), tuned = measure(inputs, 'auto');
    assert.ok(Math.abs(old.mean.loss - baseline) < 0.0001, 'Baseline changed in ' + band);
    assert.ok(tuned.mean.loss < 0.8 * old.mean.loss, 'Photo quality regressed in ' + band);
    assert.ok(tuned.mean.color < old.mean.color && tuned.mean.structure < old.mean.structure);
    for (const image of images) {
      photo.image({ naturalWidth: image.width, naturalHeight: image.height, rgba: image.rgba });
      for (const input of inputs.filter(c => c.name === image.name)) {
        const { cols, rows, nColors, amount, dither, gelatin } = input;
        const result = photo.run(Math.max(cols, rows), nColors, 100 * amount, false, dither, gelatin);
        // PHOTO_REF=ffc6d67 also checks that the offline reference really
        // produces the original revision's dots, including recipe colors.
        assert.deepEqual(result.cells, render(input, ref ? 'classic' : 'auto'));
        assert.equal(result.shots, input.target.filter(Boolean).length);
      }
    }
  }
});

test('A crop or mask change invalidates fine samples across grid-size boundaries', { skip: !!ref }, () => {
  const image = (x, y) => x < 5 || x >= 175 || y < 5 || y >= 115 ? '#ffffff'
    : x < 90 ? '#1f6fe0' : '#b22234';
  fixture(180, 120, image);
  for (const detail of [16, 17, 32, 33]) {
    const full = photo.run(detail, 6, 30);
    const cut = photo.run(detail, 6, 30, true);
    assert.ok(cut.shots < full.shots);
    photo.zoom(2, 0, 0.5);
    assert.deepEqual(new Set(photo.run(detail, 6, 30, true).cells.filter(Boolean)), new Set(['#1f6fe0']));
    photo.zoom(2, 1, 0.5);
    assert.deepEqual(new Set(photo.run(detail, 6, 30, true).cells.filter(Boolean)), new Set(['#b22234']));
    photo.zoom(1, 0.5, 0.5);
    assert.deepEqual(photo.run(detail, 6, 30), full);
  }
});
