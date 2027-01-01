// Mid-size trays can resolve a feature as a group of dots. Adjust the area
// sampled by each dot, keeping its physical center and occupancy fixed.
const PhotoMid = (() => {
  const defaults = { blend: 0.1022, compactness: 0.499, contrast: 0.0857, punch: 0, accent: 0.0815 };

  // Average perceptual subcell colors. With a provisional palette as a guide,
  // a subcell may move across a shared edge when the color improvement
  // outweighs the extra distance to its center (Gerstner et al.).
  function refine(lab, cols, fine, guide = null, { compactness = 0, blend = 1 } = {}) {
    const sums = lab.map(p => p && [0, 0, 0, 0]);
    // For the outer thirds the increase in squared distance to the center
    // of the next cell is (2/3)^2 - (1/3)^2, in units of one grid spacing.
    const penalty = compactness ** 2 / 3;
    for (let i = 0; i < lab.length; i++) {
      if (!lab[i]) continue;
      const x = i % cols, y = Math.floor(i / cols);
      const center = (3 * y + 1) * 3 * cols + 3 * x + 1;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const p = fine[center + dy * 3 * cols + dx];
          if (!p) continue;
          let best = i;
          let cost = guide ? colorError(p, guide[i]) - penalty : 0;
          const h = i + dx, v = i + dy * cols;
          if (cost > 0 && dx && x + dx >= 0 && x + dx < cols && guide[h]) {
            const distance = colorError(p, guide[h]);
            if (distance < cost) { best = h; cost = distance; }
          }
          if (cost > 0 && dy && guide[v] && colorError(p, guide[v]) < cost) best = v;
          const sum = sums[best];
          for (let c = 0; c < 3; c++) sum[c] += p[c];
          sum[3]++;
        }
      }
    }
    for (let i = 0; i < lab.length; i++) {
      const sum = sums[i];
      if (sum?.[3]) {
        for (let c = 0; c < 3; c++) lab[i][c] += blend * (sum[c] / sum[3] - lab[i][c]);
      }
    }
  }

  function convert({ lab, cols, rows, scale, amount, nColors, gelatin, dither, sample }, params = defaults) {
    const points = lab.filter(Boolean);
    if (scale >= 2) {
      const fine = sample(3);
      refine(lab, cols, fine);
      if (params.blend) {
        const palette = kmeans(points, seedColors(points, nColors), 4);
        const guide = lab.map(p => p && palette[nearestVec(p, palette)]);
        refine(lab, cols, fine, guide, params);
      }
    }
    sharpenPhoto(lab, cols, rows, amount * params.contrast);
    applyPunch(points, amount * (params.punch + (1 - params.punch) * amount));
    const reps = gelatin ? gelatinColors(points, nColors) : bestPalette(points, nColors, params.accent);
    const idx = dither ? assignDither(lab, reps, cols, rows) : lab.map(p => p ? nearestVec(p, reps) : -1);
    return { reps, idx };
  }
  return { defaults, convert };
})();
