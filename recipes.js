// The same targets power both the photo palette and the shopping suggestions.
// Colors are approximations. Lighting, cup material and gelatin brands vary.
const Recipes = (() => {
  const colors = [
    { hex: '#b22234', name: 'Cherry', flavor: 'Cherry' },
    { hex: '#ff5546', name: 'Strawberry', flavor: 'Strawberry' },
    { hex: '#ff8c00', name: 'Orange', flavor: 'Orange' },
    { hex: '#ffd400', name: 'Lemon', flavor: 'Lemon' },
    { hex: '#2e9e3f', name: 'Lime', flavor: 'Lime' },
    { hex: '#1f6fe0', name: 'Berry blue', flavor: 'Berry blue' },
    { hex: '#29c5c3', name: 'Aqua', flavor: 'Berry blue', finish: 'green food coloring' },
    { hex: '#7a3fb0', name: 'Grape', flavor: 'Grape' },
    { hex: '#ff5fa2', name: 'Pink', flavor: 'Watermelon' },
    { hex: '#844632', name: 'Cocoa', flavor: 'Orange', finish: 'brown food coloring' },
    { hex: '#1a1a1a', name: 'Black', flavor: 'Grape', finish: 'black food coloring' },
    { hex: '#ffffff', name: 'White', flavor: 'Lemon', finish: 'white whipped topping' },
  ];

  // Match hue first. A pale yellow still calls for lemon, even though its
  // RGB distance from white may be smaller. Keep separate shades in the plan.
  const targets = Object.fromEntries(colors.map(color => [color.name, color]));
  function match(hex) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    const max = Math.max(r, g, b);
    const chroma = max - Math.min(r, g, b);
    if (max < 42 || chroma < 28) return max > 140 ? targets.White : targets.Black;
    const sector = max === r ? (g - b) / chroma
      : max === g ? 2 + (b - r) / chroma : 4 + (r - g) / chroma;
    const hue = (sector * 60 + 360) % 360;
    if (hue >= 8 && hue < 48 && max < 194) return targets.Cocoa;
    if (hue < 13 || hue >= 345) {
      if (max > 190 && chroma / max < .5) return targets.Pink;
      return max > 230 ? targets.Strawberry : targets.Cherry;
    }
    if (hue < 43) return targets.Orange;
    if (hue < 73) return targets.Lemon;
    if (hue < 163) return targets.Lime;
    if (hue < 193) return targets.Aqua;
    if (hue < 249) return targets['Berry blue'];
    if (hue < 310) return targets.Grape;
    return targets.Pink;
  }

  // Volumes in US fluid ounces. Changing the pour size affects the yield,
  // never the proportions of the batch. Round up each color independently.
  function calculate(rows, yieldPerBox, spiritPerBox) {
    if (!Number.isInteger(yieldPerBox) || yieldPerBox < 8 || yieldPerBox > 24 ||
        !Number.isInteger(spiritPerBox) || spiritPerBox < 0 || spiritPerBox > 6) {
      throw new RangeError('Invalid batch settings');
    }
    const batches = rows.filter(row => row.n > 0).map(row => {
      const boxes = Math.ceil(row.n / yieldPerBox);
      return { ...row, boxes, ...volumes(boxes), suggestion: match(row.hex) };
    });
    function volumes(boxes) {
      return { hot: 8 * boxes, cold: (8 - spiritPerBox) * boxes, spirit: spiritPerBox * boxes };
    }
    const boxes = batches.reduce((sum, row) => sum + row.boxes, 0);
    const shots = batches.reduce((sum, row) => sum + row.n, 0);
    return {
      boxes, shots, batches, extra: boxes * yieldPerBox - shots, ...volumes(boxes),
      perBox: volumes(1), yieldPerBox,
    };
  }

  function cups(oz) {
    const whole = Math.floor(oz / 8);
    const fraction = ['', '⅛', '¼', '⅜', '½', '⅝', '¾', '⅞'][oz % 8];
    return (fraction ? (whole || '') + fraction : whole) + (oz <= 8 && oz > 0 ? ' cup' : ' cups');
  }

  return { colors, match, calculate, cups };
})();

if (typeof module !== 'undefined') module.exports = Recipes;
