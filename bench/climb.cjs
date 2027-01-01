// node bench/climb.cjs low [restarts] [seed] [method]
// No holdout scenes are loaded here. Emit a compact record of the winning
// parameters and accepted updates for each deterministic starting point.
const { cases, measure } = require('./grade.cjs');

// [lower bound, upper bound, step]. Keep the search space and initial
// settings independent of shipped defaults for reproducible reruns.
const search = {
  low: {
    detail: [0, 1, 0.15], center: [0, 1, 0.25], mix: [0, 1, 0.2],
    punch: [0, 1, 0.15], sharpen: [0, 0.5, 0.1],
  },
  mid: {
    blend: [0, 1, 0.05], compactness: [0.1, 0.7, 0.05], contrast: [0, 1.2, 0.1],
    punch: [0, 1, 0.1], accent: [0, 8, 1],
  },
  high: {
    subcell: [0, 1, 0.25], sharpen: [0, 0.8, 0.05], punch: [0, 1, 0.1],
    smooth: [0, 0.8, 0.05], diffuse: [0.85, 1, 0.05],
  },
};

search.hybrid = { ...search.low, smooth: search.high.smooth, diffuse: search.high.diffuse };

const starts = {
  low: { detail: 0.35, center: 0.25, mix: 0.8, punch: 0.45, sharpen: 0.1 },
  mid: { blend: 0.7, compactness: 0.3, contrast: 0.3, punch: 0.5, accent: 2 },
  high: { subcell: 0.5, sharpen: 0.15, punch: 0.2, smooth: 0.2, diffuse: 0.9 },
  hybrid: { detail: 0.218, center: 0.3181, mix: 1, punch: 0, sharpen: 0, smooth: 0.7065, diffuse: 0.85 },
};

function climb(band, restarts = 5, seed = 2027, method = band) {
  if (!['low', 'mid', 'high'].includes(band) || !Object.hasOwn(starts, method) ||
      !Number.isInteger(restarts) || restarts < 1 || !Number.isInteger(seed)) {
    throw Error('Expected low|mid|high [positive start count] [integer seed] [low|mid|high|hybrid]');
  }
  const train = cases(band, 'train');
  const ranges = search[method];
  const keys = Object.keys(starts[method]);
  let state = seed;
  const random = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 2**32;
  const cache = new Map();
  function trial(params) {
    const id = JSON.stringify(params);
    if (!cache.has(id)) cache.set(id, measure(train, method, params).mean);
    return { params, ...cache.get(id) };
  }
  const initial = trial(starts[method]);
  let best = initial;
  const history = [];
  for (let restart = 0; restart < restarts; restart++) {
    const start = {...starts[method]};
    if (restart) for (const k of keys) {
      const [min, max] = ranges[k];
      start[k] = +(min + random() * (max - min)).toFixed(4);
    }
    let current = trial(start);
    const accepted = [];
    for (const step of [2, 1, 0.5, 0.25]) {
      // At each step size, stop after a full sweep without improvement.
      for (let sweep = 0; sweep < 12; sweep++) {
        const previous = current;
        const offset = Math.floor(random() * keys.length);
        for (let i = 0; i < keys.length; i++) {
          const k = keys[(i + offset) % keys.length];
          const [min, max, unit] = ranges[k];
          const origin = current.params;
          for (const sign of [-1, 1]) {
            const value = Math.max(min, Math.min(max, origin[k] + unit * step * sign));
            const next = trial({...origin, [k]: +value.toFixed(4)});
            if (next.loss + 1e-9 < current.loss) current = next;
          }
          if (origin !== current.params) accepted.push([k, current.params[k], +current.loss.toFixed(8)]);
        }
        if (current === previous) break;
      }
    }
    if (current.loss < best.loss) best = current;
    history.push({start, accepted, loss: current.loss});
  }
  return {band, method, seed, cases: train.length, trials: cache.size, classic: measure(train, 'classic').mean, initial, best, history};
}

if (require.main === module) {
  const [band, restarts = '5', seed = '2027', method] = process.argv.slice(2);
  console.log(JSON.stringify(climb(band, Number(restarts), Number(seed), method), null, 2));
}
module.exports = {climb, starts};
