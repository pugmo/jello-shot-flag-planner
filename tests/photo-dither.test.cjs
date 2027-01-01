const { test } = require('node:test');
const assert = require('node:assert/strict');
const { methods, rgb, hex } = require('../bench/engine.cjs');

test('Large trays dither light and dark gray bands without filling transparent gaps', () => {
  const cols = 60, rows = 40;
  const black = rgb(26, 26, 26), white = rgb(255, 255, 255);
  // Pure ends anchor the recipe palette. The six intermediate tones include
  // 1/12 and 11/12, which can collapse to solid colors if diffusion is weak.
  const lab = Array.from({ length: cols * rows }, (_, i) => {
    const x = i % cols, y = Math.floor(i / cols);
    if (y === 19 || y === 20) return null;
    const t = x < 12 ? 0 : x >= 48 ? 1 : (Math.floor((x - 12) / 6) + 0.5) / 6;
    return black.map((v, c) => v + t * (white[c] - v));
  });
  const { idx, reps } = methods.high.convert({
    lab: lab.map(p => p && p.slice()), cols, rows, nColors: 2,
    amount: 0, scale: 1, gelatin: true, dither: true,
  });
  assert.deepEqual(reps.map(hex).sort(), ['#1a1a1a', '#ffffff']);
  idx.forEach((k, i) => assert.equal(k === -1, lab[i] === null));

  // Compare local means at viewing distance. A per-dot test would penalize
  // intentional alternation of dark and light shots.
  let loss = 0, windows = 0;
  for (let y = 3; y < rows - 3; y++) {
    if (y >= 16 && y <= 23) continue;
    for (let x = 12; x < 48; x++) {
      let residual = 0;
      for (let r = y - 3; r <= y + 3; r++) {
        for (let c = x - 3; c <= x + 3; c++) {
          const i = r * cols + c;
          residual += reps[idx[i]][0] - lab[i][0];
        }
      }
      loss += (residual / 49) ** 2;
      windows++;
    }
  }
  const rmse = Math.sqrt(loss / windows);
  assert.ok(rmse < 0.03, '7 × 7 mean lightness error was ' + rmse);
});
