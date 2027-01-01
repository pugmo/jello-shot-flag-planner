// Execute the planner's actual classic scripts without loading a browser.
// This boundary also lets the search reuse subcell samples across trials.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Recipes = require('../recipes.js');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const app = read('app.js');
const src = app.slice(app.indexOf('const imgEls ='), app.indexOf('// --- Pointer painting'));

// The original converter at ffc6d67, with the existing shared sampling,
// sharpening, gamut conversion and palette helpers.
function classic({ lab, cols, rows, amount, nColors, gelatin, dither }) {
  const points = lab.filter(Boolean);
  sharpenPhoto(lab, cols, rows, amount);
  applyPunch(points, amount);
  let reps;
  if (gelatin) {
    reps = gelatinColors(points, nColors);
  } else {
    reps = kmeans(points, seedColors(points, nColors), 8);
    const distinct = mergeReps(reps, 0.045);
    if (distinct.length < reps.length) reps = kmeans(points, distinct, 3);
  }
  const idx = dither ? assignDither(lab, reps, cols, rows)
    : lab.map(p => p ? nearestVec(p, reps) : -1);
  return { reps, idx };
}

module.exports = vm.runInThisContext(`(function(Recipes) {
  const document = { getElementById() { return { value: '', checked: false }; } };
  const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
  ${read('bench/superpixel.js')}
  ${src}
  ${classic}
  const fixed = defaults => ({
    defaults,
    convert(input, params) { return convertPhoto(input, params ? {...defaults, ...params} : defaults); },
  });
  return {
    methods: {
      classic: {convert: classic},
      low: fixed({...smallTray, smooth: 0, diffuse: 0}),
      mid: PhotoMid,
      high: fixed(largeTray),
      hybrid: fixed(mediumTray),
      auto: {convert: convertPhoto},
    },
    rgb(r,g,b) { return rgbLinToOklab([linearChannel[r],linearChannel[g],linearChannel[b]]); },
    hex: oklabToHex, error: colorError,
    prepare({rgba, width, height}, detail) {
      imgImage = {naturalWidth: width, naturalHeight: height};
      imgSrc = {rgba, sw: width, sh: height};
      imgSrc.full = photoAreas(imgSrc);
      imgCellCache = null;
      const {cols, rows, lin, scale, sample} = samplePhoto(detail);
      return {cols, rows, scale, lab: lin.map(v => v && rgbLinToOklab(v)), sample};
    }
  };
})`)(Recipes);
