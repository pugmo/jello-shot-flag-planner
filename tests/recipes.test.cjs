// Run with node --test tests/recipes.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { calculate, match, colors, cups } = require('../recipes.js');

const row = (n, hex = '#cc2244') => ({ hex, n, name: hex });
test('round each batch up independently, including the two-color 50 shot example', () => {
  const result = calculate([row(25), row(25, '#123abe'), row(0)], 10, 4);
  assert.deepEqual(result.batches.map(r => r.boxes), [3, 3]);
  assert.equal(result.shots, 50);
  assert.equal(result.boxes, 6);
  assert.equal(result.extra, 10);
  assert.equal(result.spirit, 24);
  assert.equal(result.hot, 48);
  assert.equal(result.cold, 24);
  assert.equal(calculate([row(100)], 10, 4).spirit, 40);
  assert.equal(calculate([], 10, 4).boxes, 0);
});

test('all yield and strength settings keep the same batch volume, including zero vodka', () => {
  for (let y = 8; y <= 24; y++) {
    for (let strength = 0; strength <= 6; strength++) {
      for (const n of [1, y - 1, y, y + 1, 51, 299, 2400]) {
        const { boxes, shots, extra, spirit, cold, hot, perBox } = calculate([row(n)], y, strength);
        assert.equal(perBox.spirit, strength);
        assert.equal(8 * boxes, hot);
        assert.equal(spirit, strength * boxes);
        assert.equal(cold + spirit, hot);
        assert.ok(cold > 0);
        assert.equal(shots + extra, boxes * y);
        assert.ok(extra >= 0 && extra < y);
      }
    }
  }
  for (const args of [[7, 4], [25, 4], [10, NaN], [10, 7], [10, -1], [9.5, 2]]) {
    assert.throws(() => calculate([], ...args), RangeError);
  }
});

test('measure in exact eighths of a cup instead of rounding away ingredients', () => {
  assert.deepEqual([0,1,2,3,4,5,6,7,8,9,12,16].map(cups),
    ['0 cups','⅛ cup','¼ cup','⅜ cup','½ cup','⅝ cup','¾ cup','⅞ cup','1 cup','1⅛ cups','1½ cups','2 cups']);
});

test('every gelatin target matches itself and custom shades keep their flavor family', () => {
  assert.equal(colors.length, 12);
  for (const c of colors) assert.equal(match(c.hex), c);
  for (const [hex, name] of Object.entries({
    '#3c3b6e': 'Berry blue', '#ffffa3': 'Lemon', '#f3bbbb': 'Pink', '#008080': 'Aqua',
    '#901c27': 'Cherry', '#9321ff': 'Grape', '#598530': 'Lime', '#9b4a28': 'Cocoa',
    '#FF8B32': 'Orange', '#FAFAFA': 'White', '#040404': 'Black',
  })) assert.equal(match(hex).name, name, hex);
});
