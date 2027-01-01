// node bench/compare.cjs [train|test] [--json]
const { cases, measure, sizes } = require('./grade.cjs');

function compare(split) {
  const summary = {};
  for (const band of Object.keys(sizes)) {
    const inputs = cases(band, split);
    const scores = {};
    for (const method of ['classic', 'low', 'mid', 'high', 'hybrid', 'auto']) {
      scores[method] = measure(inputs, method);
    }
    // Control for the revised vibrance curve with a paired neutral run.
    const neutral = inputs.map(x => ({...x, amount: 0}));
    const baseline = measure(neutral, 'classic').mean.loss;
    const tuned = measure(neutral, 'auto').mean.loss;
    const rows = inputs.map(({name, mode, cols, rows, nColors, dither, gelatin, amount}, i) => ({
      name, mode, cols, rows, nColors, dither, gelatin, amount,
      before: scores.classic.results[i].loss, after: scores.auto.results[i].loss,
    }));
    summary[band] = {
      cases: rows.length,
      wins: rows.filter(r => r.after < r.before - 1e-9).length,
      ties: rows.filter(r => Math.abs(r.after - r.before) <= 1e-9).length,
      reduction: 1 - scores.auto.mean.loss / scores.classic.mean.loss,
      neutral: {before: baseline, after: tuned},
      neutralReduction: 1 - tuned / baseline,
      means: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, v.mean])),
      rows,
    };
  }
  const groups = Object.values(summary);
  const sum = fn => groups.reduce((total, group) => total + fn(group), 0);
  const count = sum(g => g.cases);
  const overall = {
    cases: count, wins: sum(g => g.wins), ties: sum(g => g.ties),
    reduction: 1 - sum(g => g.cases * g.means.auto.loss) / sum(g => g.cases * g.means.classic.loss),
    neutralReduction: 1 - sum(g => g.cases * g.neutral.after) / sum(g => g.cases * g.neutral.before),
  };
  return {...summary, overall};
}

if (require.main === module) {
  const split = process.argv.slice(2).find(arg => arg !== '--json') || 'test';
  const results = compare(split);
  if (process.argv.includes('--json')) console.log(JSON.stringify(results, null, 2));
  else for (const [band, r] of Object.entries(results)) {
    console.log(split, band, r.cases, 'cases, lower is better');
    if (r.means) {
      const rounded = Object.entries(r.means).map(([k, v]) =>
        [k, Object.fromEntries(Object.entries(v).map(([metric, n]) => [metric, +n.toFixed(5)]))]);
      console.table(Object.fromEntries(rounded));
    }
    console.log('Auto', r.wins, 'wins,', r.ties, 'ties,',
      (r.reduction * 100).toFixed(1) + '% lower loss,',
      (r.neutralReduction * 100).toFixed(1) + '% lower with vibrance disabled');
  }
}
module.exports = { compare };
