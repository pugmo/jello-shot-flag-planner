const { methods, prepare, hex, rgb, error } = require('./engine.cjs');
const { scenes } = require('./scenes.cjs');
const gelatinColors = new Set(require('../recipes.js').colors.map(c => c.hex));

// Reference from every source pixel, independent of the candidates' subcells.
// Average perceptual colors over the exact visible footprint of each shot.
function reference({width, height, rgba}, {cols, rows, lab}) {
  const dx = width / cols, dy = height / rows;
  return lab.map((p, i) => {
    if (!p) return null;
    const x0 = (i % cols) * dx, y0 = Math.floor(i / cols) * dy;
    const x1 = Math.min(width, x0 + dx), y1 = Math.min(height, y0 + dy);
    const sum = [0, 0, 0];
    let weight = 0;
    for (let y = Math.floor(y0); y < y1; y++) {
      for (let x = Math.floor(x0); x < x1; x++) {
        const j = 4 * (y * width + x);
        const area = (Math.min(x1, x+1) - Math.max(x0, x)) * (Math.min(y1, y+1) - Math.max(y0, y));
        const w = area * rgba[j+3] / 255;
        const color = rgb(rgba[j], rgba[j+1], rgba[j+2]);
        for (let c = 0; c < 3; c++) sum[c] += w * color[c];
        weight += w;
      }
    }
    return sum.map(n => n / weight);
  });
}

// Compare actual quantized, gamut-clamped dots. A 3x3 window measures
// structure and color when viewed from further away. Signed neighbor
// differences distinguish a reversed edge from a correctly placed edge.
function grade({ cols, rows, target, dither }, actual) {
  let n = 0, edges = 0, color = 0, blend = 0, structure = 0, edge = 0;
  for (let i = 0; i < target.length; i++) {
    if (!target[i]) continue;
    n++;
    color += error(target[i], actual[i]);
    const x = i % cols, y = Math.floor(i / cols);
    let dr = 0, da = 0, db = 0, sx = 0, sy = 0, sq = 0, residual = 0, weight = 0;
    for (let r = Math.max(y-1, 0); r <= Math.min(rows-1, y+1); r++) {
      for (let c = Math.max(x-1, 0); c <= Math.min(cols-1, x+1); c++) {
        const j = r * cols + c, p = target[j], q = actual[j];
        if (!p) continue;
        const w = (r === y ? 2 : 1) * (c === x ? 2 : 1);
        weight += w;
        dr += w * (p[0] - q[0]);
        da += w * (p[1] - q[1]);
        db += w * (p[2] - q[2]);
        sx += w * p[0];
        sy += w * q[0];
        sq += w * (p[0] ** 2 + q[0] ** 2);
        residual += w * (p[0] - q[0]) ** 2;
        if (j > i && w === 2) {
          const a = target[i][0] - p[0], b = actual[i][0] - q[0];
          edge += (a-b) ** 2 / (a*a + b*b + 0.01);
          edges++;
        }
      }
    }
    blend += (dr*dr + da*da + db*db) / weight ** 2;
    const variance = sq / weight - (sx*sx + sy*sy) / weight ** 2;
    // Var(X-Y) / (Var(X)+Var(Y)+C) is the complement of the
    // contrast-structure factor in SSIM.
    structure += Math.max(0, residual / weight - (dr / weight) ** 2) / (variance + 0.0025);
  }
  if (!n) throw Error('Cannot grade a fully transparent image');
  color = Math.sqrt(color / n);
  blend = Math.sqrt(blend / n);
  edge /= edges || 1;
  structure /= n;
  const loss = dither
    ? 0.2 * color + 0.65 * blend + 0.1 * structure + 0.05 * edge
    : 0.35 * color + 0.25 * blend + 0.25 * structure + 0.15 * edge;
  return { loss, color, blend, structure, edge };
}

function render(input, method, params) {
  const lab = input.lab.map(v => v && v.slice());
  if (!lab.some(Boolean)) return lab;
  const {cols, rows, scale, sample, amount, nColors, gelatin, dither} = input;
  const {reps, idx} = methods[method].convert({
    lab, cols, rows, scale, sample, amount, nColors, gelatin, dither,
  }, params);
  const palette = reps.map(hex);
  if (idx.length !== lab.length || palette.length > input.nColors ||
      palette.some(h => !/^#[0-9a-f]{6}$/.test(h) || (input.gelatin && !gelatinColors.has(h)))) {
    throw Error('Invalid grid or palette');
  }
  return idx.map((k, i) => {
    if (input.lab[i] ? !palette[k] : k !== -1) throw Error('Shot mask changed');
    return k === -1 ? null : palette[k];
  });
}

const sizes = {low: [10, 14, 16], mid: [18, 24, 32], high: [34, 40, 60]};
function cases(band, split) {
  const inputs = [];
  for (const [s, image] of scenes(split).entries()) {
    const seen = new Set();
    for (const [i, size] of sizes[band].entries()) {
      const grid = prepare(image, size);
      const detail = Math.max(grid.cols, grid.rows);
      if (seen.has(detail)) continue;
      seen.add(detail);
      const target = reference(image, grid);
      const modes = [
        {nColors: 6, amount: 0.3, gelatin: false, dither: false},
        {nColors: 4, amount: 0.3, gelatin: true, dither: false},
        {nColors: 5, amount: 0.3, gelatin: false, dither: true},
        {nColors: 9, amount: 0, gelatin: false, dither: false},
      ];
      for (const mode of [0, 1 + (i+s)%3]) {
        inputs.push({name: image.name, mode, ...modes[mode], ...grid, target});
      }
    }
  }
  return inputs;
}

function measure(inputs, method, params) {
  const results = inputs.map(input => {
    const cache = new Map();
    const actual = render(input, method, params).map(h => {
      if (!h) return null;
      if (!cache.has(h)) cache.set(h, rgb(...[1,3,5].map(i => parseInt(h.slice(i, i+2), 16))));
      return cache.get(h);
    });
    return grade(input, actual);
  });
  const mean = {};
  for (const key of Object.keys(results[0])) mean[key] = results.reduce((sum, r) => sum + r[key], 0) / results.length;
  if (!Number.isFinite(mean.loss)) throw Error('Invalid score');
  return {mean, results};
}

module.exports = { cases, measure, grade, render, sizes, methods };
