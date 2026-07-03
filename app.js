// Jelly Shot Layout Planner
// Each active grid cell = one jelly shot. Pick a shape, paint any colors,
// and read off how many of each color you need to make.
//
// Cell values are stored as hex color strings (or null for empty), so the
// palette can hold any colors the user adds.

// Common starter colors. Flag red / white / blue use the official flag hexes so
// the US Flag preset reuses these exact swatches instead of adding duplicates.
const DEFAULT_PALETTE = [
  { hex: '#b22234', name: 'Red' },
  { hex: '#ff8c00', name: 'Orange' },
  { hex: '#ffd400', name: 'Yellow' },
  { hex: '#2e9e3f', name: 'Green' },
  { hex: '#3c3b6e', name: 'Blue' },
  { hex: '#1f6fe0', name: 'Bright Blue' },
  { hex: '#7a3fb0', name: 'Purple' },
  { hex: '#ff5fa2', name: 'Pink' },
  { hex: '#ffffff', name: 'White' },
  { hex: '#1a1a1a', name: 'Black' },
];

// Flag preset colors (must exist in the palette when generating a flag).
const FLAG_RED = '#b22234';
const FLAG_WHITE = '#ffffff';
const FLAG_CANTON = '#1f6fe0'; // Bright Blue canton (solid, no stars)

const EMPTY = null;
const ERASER = 'eraser';

const SHAPES = [
  { id: 'rectangle', label: 'Rectangle ▭' },
  { id: 'circle',    label: 'Circle ⬤' },
  { id: 'star',      label: 'Star ★' },
  { id: 'heart',     label: 'Heart ♥' },
  { id: 'triangle',  label: 'Triangle ▲' },
  { id: 'diamond',   label: 'Diamond ◆' },
];

const state = {
  cols: 23,
  rows: 13,
  shape: 'rectangle',
  theme: 'light',
  cells: [],          // hex string or null, length cols*rows
  active: [],         // boolean per cell, derived from shape mask
  palette: DEFAULT_PALETTE.map((c) => ({ ...c })),
  selected: '#b22234',
  painting: false,
  strength: 0.25,   // traditional (1.5 oz) shots' worth of liquor per jelly shot
  yieldPerBox: 10,  // jelly shots produced by one 3 oz box
  tallyRows: [],    // [{hex, name, n}] computed by updateTally, used by liquor calc
};

// Recipe + unit constants (baseline: breadboozebacon.com vodka jello shots)
const SHOT_OZ = 1.5;       // one traditional shot
const CUP_OZ = 8;          // fluid ounces per cup
const BOTTLE_750_OZ = 25.36;
const HANDLE_OZ = 59.17;   // 1.75 L
const NONBOIL_CUP_OZ = CUP_OZ; // boiling water is fixed at 1 cup/box; the other cup
                               // is split between vodka and cold water

// --- DOM refs ---
const els = {
  grid: document.getElementById('grid'),
  shapes: document.getElementById('shapes'),
  palette: document.getElementById('palette'),
  cols: document.getElementById('cols'),
  rows: document.getElementById('rows'),
  applyGrid: document.getElementById('applyGrid'),
  clearGrid: document.getElementById('clearGrid'),
  addColor: document.getElementById('addColor'),
  colorInput: document.getElementById('colorInput'),
  exportPng: document.getElementById('exportPng'),
  totalCount: document.getElementById('totalCount'),
  tallyList: document.getElementById('tallyList'),
  strength: document.getElementById('strength'),
  strengthReadout: document.getElementById('strengthReadout'),
  yield: document.getElementById('yield'),
  liquorOutput: document.getElementById('liquorOutput'),
  liquorNote: document.getElementById('liquorNote'),
  themeSwitch: document.getElementById('themeSwitch'),
  openInstructions: document.getElementById('openInstructions'),
  closeInstructions: document.getElementById('closeInstructions'),
  modalOverlay: document.getElementById('modalOverlay'),
  recipeSummary: document.getElementById('recipeSummary'),
  recipeColdLine: document.getElementById('recipeColdLine'),
  recipeYieldLine: document.getElementById('recipeYieldLine'),
  adbar: document.getElementById('adbar'),
  adbarClose: document.getElementById('adbarClose'),
};

// Per-theme colors for PNG export (canvas can't read the CSS var gradient).
const THEME_PNG = {
  light: { bg: '#eeeff1', empty: '#eceef1' },
  dark: { bg: '#14151a', empty: '#2a2e39' },
  sage: { bg: '#f5f6f4', empty: '#e7ebe5' },
  rose: { bg: '#faf5f6', empty: '#f0e4e8' },
};
const THEMES = ['light', 'dark', 'sage', 'rose'];

const paletteEntry = (hex) =>
  state.palette.find((c) => c.hex.toLowerCase() === String(hex).toLowerCase());

// --- Shape masks ---
// Test a cell center, normalized so nx, ny are in (-1, 1). ny grows downward.
function insideShape(shape, col, row, cols, rows) {
  const nx = ((col + 0.5) / cols) * 2 - 1;
  const ny = ((row + 0.5) / rows) * 2 - 1;
  switch (shape) {
    case 'circle':
      return nx * nx + ny * ny <= 1.0;
    case 'diamond':
      return Math.abs(nx) + Math.abs(ny) <= 1.0;
    case 'triangle': // apex at top
      return Math.abs(nx) <= (ny + 1) / 2;
    case 'star':
      return pointInPolygon(nx, ny, starPolygon());
    case 'heart': {
      const X = nx * 1.25;
      const Y = -ny * 1.25; // flip so Y points up
      const t = X * X + Y * Y - 1;
      return t * t * t - X * X * Y * Y * Y <= 0;
    }
    case 'rectangle':
    default:
      return true;
  }
}

let _starPoly = null;
function starPolygon() {
  if (_starPoly) return _starPoly;
  const outer = 1.0;
  const inner = 0.4;
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i * Math.PI) / 5; // 36deg steps
    pts.push([Math.sin(a) * r, -Math.cos(a) * r]); // i=0 -> top point
  }
  _starPoly = pts;
  return pts;
}

function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function recomputeActive() {
  const { cols, rows, shape } = state;
  state.active = new Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const on = insideShape(shape, c, r, cols, rows);
      state.active[i] = on;
      if (!on) state.cells[i] = EMPTY; // clear anything outside the shape
    }
  }
}

// --- Shape buttons ---
function buildShapeButtons() {
  els.shapes.innerHTML = '';
  SHAPES.forEach((s) => {
    const b = document.createElement('button');
    b.className = 'shape-btn' + (state.shape === s.id ? ' selected' : '');
    b.textContent = s.label;
    b.addEventListener('click', () => {
      state.shape = s.id;
      recomputeActive();
      buildShapeButtons();
      buildGrid();
    });
    els.shapes.appendChild(b);
  });
}

// --- Palette ---
function buildPalette() {
  els.palette.innerHTML = '';
  state.palette.forEach((c) => {
    const sw = document.createElement('button');
    sw.className = 'swatch' + (state.selected === c.hex ? ' selected' : '');
    sw.style.background = c.hex;
    sw.title = `${c.name} (double-click to rename, shift-click to remove)`;
    sw.setAttribute('aria-label', c.name);
    sw.addEventListener('click', (e) => {
      if (e.shiftKey) {
        removeColor(c.hex);
      } else {
        selectColor(c.hex);
      }
    });
    sw.addEventListener('dblclick', (e) => {
      e.preventDefault();
      renameColor(c.hex);
    });
    els.palette.appendChild(sw);
  });

  const eraser = document.createElement('button');
  eraser.className = 'swatch eraser' + (state.selected === ERASER ? ' selected' : '');
  eraser.title = 'Eraser';
  eraser.setAttribute('aria-label', 'Eraser');
  eraser.addEventListener('click', () => selectColor(ERASER));
  els.palette.appendChild(eraser);
}

function selectColor(id) {
  state.selected = id;
  buildPalette();
}

function addColor(hex) {
  if (paletteEntry(hex)) {
    selectColor(paletteEntry(hex).hex); // already exists, just select it
    return;
  }
  const name = `Color ${state.palette.length + 1}`;
  state.palette.push({ hex, name });
  selectColor(hex);
}

function removeColor(hex) {
  state.palette = state.palette.filter(
    (c) => c.hex.toLowerCase() !== hex.toLowerCase()
  );
  if (state.selected === hex) state.selected = state.palette[0]?.hex ?? ERASER;
  buildPalette();
  updateTally();
}

function renameColor(hex) {
  const entry = paletteEntry(hex);
  if (!entry) return;
  const name = prompt('Name this color (e.g. flavor):', entry.name);
  if (name && name.trim()) {
    entry.name = name.trim();
    buildPalette();
    updateTally();
  }
}

// --- Grid ---
function buildGrid() {
  els.grid.style.gridTemplateColumns = `repeat(${state.cols}, 1fr)`;
  els.grid.innerHTML = '';
  for (let i = 0; i < state.cols * state.rows; i++) {
    const cell = document.createElement('div');
    cell.className = 'cell' + (state.active[i] ? '' : ' inactive');
    cell.dataset.index = i;
    paintCellEl(cell, state.cells[i]);
    els.grid.appendChild(cell);
  }
  updateTally();
}

function paintCellEl(cell, hex) {
  if (hex) cell.style.background = hex;
  else cell.style.removeProperty('background');
}

function applyPaint(index) {
  if (!state.active[index]) return; // can't paint outside the shape
  const value = state.selected === ERASER ? EMPTY : state.selected;
  if (state.cells[index] === value) return;
  state.cells[index] = value;
  const cell = els.grid.children[index];
  if (cell) paintCellEl(cell, value);
  updateTally();
}

// --- Tally ---
function updateTally() {
  const counts = new Map();
  let total = 0;
  for (let i = 0; i < state.cells.length; i++) {
    const v = state.cells[i];
    if (!state.active[i] || !v) continue;
    counts.set(v, (counts.get(v) || 0) + 1);
    total++;
  }

  els.totalCount.textContent = total;

  // Show only colors actually used, in palette order then any painted extras.
  const rows = [];
  const seen = new Set();
  state.palette.forEach((c) => {
    const n = counts.get(c.hex) || 0;
    if (n > 0) {
      rows.push({ hex: c.hex, name: c.name, n });
      seen.add(c.hex);
    }
  });
  counts.forEach((n, hex) => {
    if (!seen.has(hex)) rows.push({ hex, name: hex.toUpperCase(), n });
  });

  els.tallyList.innerHTML = '';
  rows.forEach((row) => {
    const li = document.createElement('li');
    const chip = document.createElement('span');
    chip.className = 'tally-chip';
    chip.style.background = row.hex;
    const name = document.createElement('span');
    name.className = 'tally-name';
    name.textContent = row.name;
    const num = document.createElement('span');
    num.className = 'tally-num';
    num.textContent = row.n;
    li.append(chip, name, num);
    els.tallyList.appendChild(li);
  });

  state.tallyRows = rows;
  updateLiquor();
}

// --- Liquor & ingredient calculator ---
// Each color = a flavor = its own box(es). Everything scales by whole boxes,
// since you make a full box at a time. Vodka per box comes from the strength
// slider; boiling water is a fixed 1 cup/box and cold water fills the rest of
// the second cup. Past ~0.53 strength there's no water left and it won't set.
function updateLiquor() {
  const strength = state.strength;     // traditional shots per jello shot
  const yld = state.yieldPerBox;

  const vodkaPerShot = strength * SHOT_OZ;          // fl oz of spirit in one shot
  const vodkaPerBox = vodkaPerShot * yld;           // fl oz per box
  const coldPerBox = NONBOIL_CUP_OZ - vodkaPerBox;  // fl oz; negative = won't set
  const willSet = coldPerBox >= 0;

  els.strengthReadout.textContent = `${strength.toFixed(2)}× a shot`;

  // Live recipe lines inside the Instructions modal.
  if (willSet) {
    els.recipeColdLine.textContent =
      `${fmtCups(vodkaPerBox)} chilled vodka + ${fmtCups(coldPerBox)} cold water (1 cup total)`;
  } else {
    els.recipeColdLine.textContent =
      'up to 1 cup chilled vodka (currently too strong to set — lower the strength)';
  }
  els.recipeYieldLine.textContent = `${yld} shots per box`;
  els.recipeSummary.textContent =
    `Your settings: ${fmtOz(vodkaPerBox)} of spirit per 3 oz box, yielding ${yld} shots each. ` +
    'Adjust the strength and yield to update these steps.';

  // boxes per flavor (only colors actually used)
  const used = state.tallyRows.filter((r) => r.n > 0);
  let totalBoxes = 0;
  const perFlavor = used.map((r) => {
    const boxes = Math.ceil(r.n / yld);
    totalBoxes += boxes;
    return { ...r, boxes };
  });

  const totalVodka = totalBoxes * vodkaPerBox;

  const items = [
    {
      icon: '🍮',
      name: 'Gelatin boxes',
      val: `${totalBoxes}`,
      sub: perFlavor.length ? '3 oz box each · one flavor per color:' : 'paint some shots first',
      flavors: perFlavor,
    },
    {
      icon: '🥃',
      name: 'Vodka / spirit',
      val: fmtOz(totalVodka),
      sub: `${fmtCups(totalVodka)} · ${fmtBottles(totalVodka)}`,
    },
  ];

  els.liquorOutput.innerHTML = '';
  items.forEach((it) => {
    const li = document.createElement('li');

    const icon = document.createElement('span');
    icon.className = 'liquor-icon';
    icon.textContent = it.icon;

    const name = document.createElement('span');
    name.className = 'liquor-name';
    name.textContent = it.name;

    const val = document.createElement('span');
    val.className = 'liquor-val';
    val.textContent = it.val;

    const sub = document.createElement('span');
    sub.className = 'liquor-sub';
    sub.textContent = it.sub;

    li.append(icon, name, val, sub);

    if (it.flavors && it.flavors.length) {
      const list = document.createElement('ul');
      list.className = 'flavor-breakdown';
      it.flavors.forEach((f) => {
        const fli = document.createElement('li');
        const dot = document.createElement('span');
        dot.className = 'flavor-dot';
        dot.style.background = f.hex;
        const t = document.createElement('span');
        t.textContent = `${f.name}: ${f.boxes} box${f.boxes === 1 ? '' : 'es'} (${f.n} shots)`;
        fli.append(dot, t);
        list.appendChild(fli);
      });
      li.appendChild(list);
    }

    els.liquorOutput.appendChild(li);
  });

  // Safety cue: only surfaced when the mix won't set, so it doesn't compete
  // with the shopping numbers the rest of the time. Full recipe math lives in
  // the Instructions modal.
  if (!willSet) {
    els.liquorNote.hidden = false;
    els.liquorNote.textContent =
      '⚠️ Too much spirit to set — the vodka exceeds 1 cup per box with no water to firm it up. Lower the strength.';
  } else {
    els.liquorNote.hidden = true;
    els.liquorNote.textContent = '';
  }
}

// --- Formatting helpers ---
function fmtOz(oz) {
  return `${round(oz, 1)} fl oz`;
}
function fmtCups(oz) {
  const cups = round(oz / CUP_OZ, 1);
  return `${cups} cup${cups === 1 ? '' : 's'}`;
}
function fmtBottles(oz) {
  if (oz >= HANDLE_OZ) {
    const n = round(oz / HANDLE_OZ, 1);
    return `${n} × 1.75 L handle${n === 1 ? '' : 's'}`;
  }
  const n = round(oz / BOTTLE_750_OZ, 1);
  return `${n} × 750 mL bottle${n === 1 ? '' : 's'}`;
}
function round(n, places) {
  const p = 10 ** places;
  return Math.round(n * p) / p;
}

// --- US flag generator ---
// Paints the flag into the current grid: a solid Bright Blue canton (top-left,
// ~2/5 wide and 7/13 tall) plus 13 red/white stripes. With 13 rows the stripes
// land one-per-row for a clean flag; other row counts still degrade gracefully.
function generateFlag() {
  state.shape = 'rectangle';

  // make sure flag colors are in the palette
  [[FLAG_RED, 'Red'], [FLAG_WHITE, 'White'], [FLAG_CANTON, 'Bright Blue']].forEach(
    ([hex, name]) => {
      if (!paletteEntry(hex)) state.palette.push({ hex, name });
    }
  );

  const { cols, rows } = state;
  state.cells = new Array(cols * rows).fill(EMPTY);
  recomputeActive();

  const cantonH = Math.max(1, Math.round((rows * 7) / 13));
  const cantonW = Math.max(1, Math.round(cols * 0.4));

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const i = r * cols + col;
      if (r < cantonH && col < cantonW) {
        state.cells[i] = FLAG_CANTON;
      } else {
        const stripe = Math.floor((r / rows) * 13);
        state.cells[i] = stripe % 2 === 0 ? FLAG_RED : FLAG_WHITE;
      }
    }
  }
  els.cols.value = cols;
  els.rows.value = rows;
  buildShapeButtons();
  buildPalette();
  buildGrid();
}

// --- Resize ---
function resizeGrid() {
  const newCols = clamp(parseInt(els.cols.value, 10) || 1, 1, 60);
  const newRows = clamp(parseInt(els.rows.value, 10) || 1, 1, 40);
  const old = state.cells;
  const oldCols = state.cols;
  const oldRows = state.rows;
  const next = new Array(newCols * newRows).fill(EMPTY);
  for (let r = 0; r < newRows; r++) {
    for (let c = 0; c < newCols; c++) {
      if (r < oldRows && c < oldCols) next[r * newCols + c] = old[r * oldCols + c] ?? EMPTY;
    }
  }
  state.cols = newCols;
  state.rows = newRows;
  state.cells = next;
  els.cols.value = newCols;
  els.rows.value = newRows;
  recomputeActive();
  buildGrid();
}

function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

// --- Clear ---
function clearGrid() {
  state.cells = new Array(state.cols * state.rows).fill(EMPTY);
  recomputeActive();
  buildGrid();
}

// --- Theme ---
// The theme sets a data-theme attribute on <html>; styles.css does the rest.
// A user's explicit choice is remembered; otherwise we follow the OS.
function setTheme(name, userInitiated) {
  if (!THEMES.includes(name)) name = 'light';
  state.theme = name;
  document.documentElement.dataset.theme = name;
  els.themeSwitch.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('active', b.dataset.theme === name);
  });
  if (userInitiated) {
    try { localStorage.setItem('jspl:theme', name); } catch (e) { /* ignore */ }
  }
}

function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem('jspl:theme'); } catch (e) { /* ignore */ }
  const prefersDark = window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  setTheme(saved || (prefersDark ? 'dark' : 'light'), false);

  els.themeSwitch.querySelectorAll('button').forEach((b) => {
    b.addEventListener('click', () => setTheme(b.dataset.theme, true));
  });

  // Follow OS changes only while the user hasn't picked a theme themselves.
  if (window.matchMedia) {
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onScheme = (e) => {
      let chosen = null;
      try { chosen = localStorage.getItem('jspl:theme'); } catch (err) { /* ignore */ }
      if (!chosen) setTheme(e.matches ? 'dark' : 'light', false);
    };
    if (mql.addEventListener) mql.addEventListener('change', onScheme);
    else if (mql.addListener) mql.addListener(onScheme);
  }
}

// --- Instructions modal ---
function openModal() { els.modalOverlay.hidden = false; }
function closeModal() { els.modalOverlay.hidden = true; }

// --- PNG export (draws active cells as filled circles) ---
function exportPng() {
  const cell = 24, gap = 3, pad = 12;
  const w = state.cols * cell + (state.cols - 1) * gap + pad * 2;
  const h = state.rows * cell + (state.rows - 1) * gap + pad * 2;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const png = THEME_PNG[state.theme] || THEME_PNG.light;
  ctx.fillStyle = png.bg;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < state.cells.length; i++) {
    if (!state.active[i]) continue;
    const col = i % state.cols;
    const row = Math.floor(i / state.cols);
    const x = pad + col * (cell + gap);
    const y = pad + row * (cell + gap);
    ctx.fillStyle = state.cells[i] || png.empty;
    ctx.beginPath();
    ctx.arc(x + cell / 2, y + cell / 2, cell / 2, 0, Math.PI * 2);
    ctx.fill();
  }
  const link = document.createElement('a');
  link.download = 'jello-layout.png';
  link.href = canvas.toDataURL('image/png');
  link.click();
}

// --- Photo → grid ---------------------------------------------------------
// Turn an uploaded image into a bounded dot design: sample one average color
// per cell, quantize the whole image down to N flavors (median cut), and paint.
// Fully client-side; the image never leaves the browser. Isolated like a preset.
const imgEls = {
  overlay: document.getElementById('imageOverlay'),
  drop: document.getElementById('imageDrop'),
  file: document.getElementById('imageFile'),
  dropText: document.getElementById('dropText'),
  preview: document.getElementById('imagePreview'),
  detail: document.getElementById('imgDetail'),
  detailReadout: document.getElementById('imgDetailReadout'),
  colors: document.getElementById('imgColors'),
  colorsReadout: document.getElementById('imgColorsReadout'),
  vibrance: document.getElementById('imgVibrance'),
  vibranceReadout: document.getElementById('imgVibranceReadout'),
  dither: document.getElementById('imgDither'),
  dropBg: document.getElementById('imgDropBg'),
  meta: document.getElementById('imgMeta'),
  apply: document.getElementById('applyImage'),
  cancel: document.getElementById('cancelImage'),
  close: document.getElementById('closeImage'),
  fromPhoto: document.getElementById('fromPhoto'),
  undoPhoto: document.getElementById('undoPhoto'),
};

let imgImage = null;      // the loaded HTMLImageElement
let imgSrc = null;        // { lin: Float32Array, sw, sh } — linear-light source pixels, cached per image
let imgCellCache = null;  // { cols, rows, lin: [[r,g,b], …] } — per-cell linear averages, cached per grid size
let imgResult = null;     // last computed { cols, rows, palette, cells, droppedBg }
let imgRaf = 0;           // rAF handle to coalesce slider input
let imgSnapshot = null;   // pre-apply state, for one-level undo

// ---- Color space (sRGB ↔ linear ↔ OKLab) --------------------------------
// We cluster and match in OKLab (perceptually uniform) and average in linear
// light, so colors and nearest-matches read the way eyes see them.
function srgbToLinear(c) {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function linearToSrgb(x) {
  x = Math.min(1, Math.max(0, x));
  const v = x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  return Math.round(v * 255);
}
function rgbLinToOklab(c) {
  const l = Math.cbrt(0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2]);
  const m = Math.cbrt(0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2]);
  const s = Math.cbrt(0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2]);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
function oklabToHex(o) {
  const l_ = o[0] + 0.3963377774 * o[1] + 0.2158037573 * o[2];
  const m_ = o[0] - 0.1055613458 * o[1] - 0.0638541728 * o[2];
  const s_ = o[0] - 0.0894841775 * o[1] - 1.291485548 * o[2];
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const b = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  const h = (v) => linearToSrgb(v).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

// ---- Sampling (gamma-correct) --------------------------------------------
// Decode the image to linear light once (alpha composited over white), cached
// per image; then average source pixels per grid cell in linear space.
function buildImageSource(img) {
  const cap = 320;
  const scale = Math.min(1, cap / Math.max(img.naturalWidth, img.naturalHeight));
  const sw = Math.max(1, Math.round(img.naturalWidth * scale));
  const sh = Math.max(1, Math.round(img.naturalHeight * scale));
  const cv = document.createElement('canvas');
  cv.width = sw;
  cv.height = sh;
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, 0, 0, sw, sh);
  const d = ctx.getImageData(0, 0, sw, sh).data;
  const lin = new Float32Array(sw * sh * 3);
  for (let i = 0; i < sw * sh; i++) {
    const k = i * 4;
    const a = d[k + 3] / 255;
    lin[i * 3] = srgbToLinear(d[k]) * a + (1 - a);
    lin[i * 3 + 1] = srgbToLinear(d[k + 1]) * a + (1 - a);
    lin[i * 3 + 2] = srgbToLinear(d[k + 2]) * a + (1 - a);
  }
  return { lin, sw, sh };
}
function sampleCellsLinear(src, cols, rows) {
  const { lin, sw, sh } = src;
  const cells = new Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const y0 = Math.floor((r * sh) / rows);
    const y1 = Math.max(y0 + 1, Math.floor(((r + 1) * sh) / rows));
    for (let c = 0; c < cols; c++) {
      const x0 = Math.floor((c * sw) / cols);
      const x1 = Math.max(x0 + 1, Math.floor(((c + 1) * sw) / cols));
      let R = 0;
      let G = 0;
      let B = 0;
      let n = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const k = (y * sw + x) * 3;
          R += lin[k];
          G += lin[k + 1];
          B += lin[k + 2];
          n++;
        }
      }
      cells[r * cols + c] = [R / n, G / n, B / n];
    }
  }
  return cells;
}

// ---- Vibrance / auto-contrast (in OKLab) ---------------------------------
// Stretch lightness to the 2–98th percentile and boost chroma (muted colors
// more than already-saturated ones). amount 0..1; 0 leaves the image untouched.
function applyPunch(lab, amount) {
  if (amount <= 0) return;
  const Ls = lab.map((v) => v[0]).sort((a, b) => a - b);
  const lo = Ls[Math.floor(Ls.length * 0.02)];
  const hi = Ls[Math.floor(Ls.length * 0.98)];
  const range = Math.max(1e-3, hi - lo);
  for (const v of lab) {
    const stretched = clamp((v[0] - lo) / range, 0, 1);
    v[0] += (stretched - v[0]) * amount;
    const chroma = Math.hypot(v[1], v[2]);
    const rolloff = 1 - Math.min(1, chroma * 3.2);
    const f = 1 + amount * 0.9 * rolloff;
    v[1] *= f;
    v[2] *= f;
  }
}

// ---- Quantization (median-cut seed → k-means → merge near-dupes) ----------
function medianCutLab(points, n) {
  if (!points.length) return [[0, 0, 0]];
  let buckets = [points];
  while (buckets.length < n) {
    let bi = -1;
    let br = -1;
    let bc = 0;
    buckets.forEach((b, idx) => {
      if (b.length < 2) return;
      const r = vecRanges(b);
      const ch = r.indexOf(Math.max(r[0], r[1], r[2]));
      if (r[ch] > br) {
        br = r[ch];
        bi = idx;
        bc = ch;
      }
    });
    if (bi < 0) break;
    const b = buckets[bi];
    b.sort((p, q) => p[bc] - q[bc]);
    const mid = b.length >> 1;
    buckets.splice(bi, 1, b.slice(0, mid), b.slice(mid));
  }
  return buckets.map(vecMean);
}
function vecRanges(b) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const p of b) {
    for (let c = 0; c < 3; c++) {
      if (p[c] < lo[c]) lo[c] = p[c];
      if (p[c] > hi[c]) hi[c] = p[c];
    }
  }
  return [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
}
function vecMean(b) {
  const s = [0, 0, 0];
  for (const p of b) {
    s[0] += p[0];
    s[1] += p[1];
    s[2] += p[2];
  }
  const n = b.length || 1;
  return [s[0] / n, s[1] / n, s[2] / n];
}
function nearestVec(p, arr) {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < arr.length; i++) {
    const dx = p[0] - arr[i][0];
    const dy = p[1] - arr[i][1];
    const dz = p[2] - arr[i][2];
    const d = dx * dx + dy * dy + dz * dz;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}
function kmeans(points, seed, iters) {
  let cent = seed.map((r) => r.slice());
  for (let it = 0; it < iters; it++) {
    const sums = cent.map(() => [0, 0, 0, 0]);
    for (const p of points) {
      const k = nearestVec(p, cent);
      sums[k][0] += p[0];
      sums[k][1] += p[1];
      sums[k][2] += p[2];
      sums[k][3]++;
    }
    let moved = false;
    for (let k = 0; k < cent.length; k++) {
      if (sums[k][3] > 0) {
        const nx = [sums[k][0] / sums[k][3], sums[k][1] / sums[k][3], sums[k][2] / sums[k][3]];
        if (Math.abs(nx[0] - cent[k][0]) + Math.abs(nx[1] - cent[k][1]) + Math.abs(nx[2] - cent[k][2]) > 1e-4) moved = true;
        cent[k] = nx;
      }
    }
    if (!moved) break;
  }
  return cent;
}
function mergeReps(reps, thr) {
  const kept = [];
  for (const r of reps) {
    if (kept.every((k) => Math.hypot(k[0] - r[0], k[1] - r[1], k[2] - r[2]) > thr)) kept.push(r);
  }
  return kept;
}

// ---- Assignment (nearest, or Floyd–Steinberg dither over the grid) --------
function assignNearest(lab, reps) {
  return lab.map((p) => nearestVec(p, reps));
}
function assignDither(lab, reps, cols, rows) {
  const work = lab.map((v) => v.slice());
  const idx = new Array(lab.length);
  const push = (cc, rr, e, w) => {
    if (cc < 0 || cc >= cols || rr < 0 || rr >= rows) return;
    const j = rr * cols + cc;
    work[j][0] += e[0] * w;
    work[j][1] += e[1] * w;
    work[j][2] += e[2] * w;
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const p = work[i];
      const k = nearestVec(p, reps);
      idx[i] = k;
      const e = [p[0] - reps[k][0], p[1] - reps[k][1], p[2] - reps[k][2]];
      push(c + 1, r, e, 7 / 16);
      push(c - 1, r + 1, e, 3 / 16);
      push(c, r + 1, e, 5 / 16);
      push(c + 1, r + 1, e, 1 / 16);
    }
  }
  return idx;
}

// Background = the rep that dominates the border, if it covers ≥ half of it.
function detectBgRep(idx, cols, rows) {
  const counts = new Map();
  let total = 0;
  const mark = (i) => {
    counts.set(idx[i], (counts.get(idx[i]) || 0) + 1);
    total++;
  };
  for (let c = 0; c < cols; c++) {
    mark(c);
    mark((rows - 1) * cols + c);
  }
  for (let r = 1; r < rows - 1; r++) {
    mark(r * cols);
    mark(r * cols + cols - 1);
  }
  let bg = -1;
  let bc = -1;
  counts.forEach((n, k) => {
    if (n > bc) {
      bc = n;
      bg = k;
    }
  });
  // Only treat it as background if one color clearly dominates the border, so a
  // busy edge doesn't get mistaken for a solid backdrop.
  return total > 0 && bc / total >= 0.7 ? bg : -1;
}

// Grid dimensions from the Detail slider, keeping the photo's aspect ratio and
// respecting the app's max grid (60 × 40).
function imageGridDims() {
  const detail = clamp(parseInt(imgEls.detail.value, 10) || 24, 10, 40);
  const ar = imgImage.naturalWidth / imgImage.naturalHeight;
  let cols;
  let rows;
  if (ar >= 1) {
    cols = detail;
    rows = Math.max(1, Math.round(detail / ar));
  } else {
    rows = detail;
    cols = Math.max(1, Math.round(detail * ar));
  }
  return { cols: clamp(cols, 1, 60), rows: clamp(rows, 1, 40) };
}

// Recompute the quantized result from the current controls + image.
function computeImageResult() {
  const { cols, rows } = imageGridDims();
  const nColors = clamp(parseInt(imgEls.colors.value, 10) || 6, 2, 12);
  const amount = clamp(parseInt(imgEls.vibrance.value, 10) || 0, 0, 100) / 100;
  const dither = imgEls.dither.checked;
  const dropBg = imgEls.dropBg.checked;

  // Per-cell linear averages, cached until the grid size changes.
  if (!imgCellCache || imgCellCache.cols !== cols || imgCellCache.rows !== rows) {
    imgCellCache = { cols, rows, lin: sampleCellsLinear(imgSrc, cols, rows) };
  }
  const lab = imgCellCache.lin.map(rgbLinToOklab);
  applyPunch(lab, amount);

  let reps = medianCutLab(lab.map((v) => v.slice()), nColors);
  reps = kmeans(lab, reps, 6);
  reps = mergeReps(reps, 0.05);

  const idx = dither ? assignDither(lab, reps, cols, rows) : assignNearest(lab, reps);
  const bgRep = dropBg ? detectBgRep(idx, cols, rows) : -1;

  // Build the palette from colors actually used (first-appearance order) so the
  // shopping list never lists an empty flavor. Background cells become empty.
  const repHex = reps.map(oklabToHex);
  const cells = new Array(cols * rows);
  const order = [];
  const nameByHex = new Map();
  for (let i = 0; i < idx.length; i++) {
    if (idx[i] === bgRep) {
      cells[i] = null;
      continue;
    }
    const hex = repHex[idx[i]];
    cells[i] = hex;
    if (!nameByHex.has(hex)) {
      nameByHex.set(hex, `Photo ${order.length + 1}`);
      order.push(hex);
    }
  }
  const palette = order.map((hex) => ({ hex, name: nameByHex.get(hex) }));
  return { cols, rows, palette, cells, droppedBg: bgRep >= 0 };
}

function drawImagePreview(result) {
  const cvs = imgEls.preview;
  const cell = clamp(Math.floor(340 / result.cols), 4, 18);
  const w = result.cols * cell;
  const h = result.rows * cell;
  cvs.width = w;
  cvs.height = h;
  const ctx = cvs.getContext('2d');
  const bg = (THEME_PNG[state.theme] || THEME_PNG.light).bg;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  const rad = (cell / 2) * 0.86;
  for (let i = 0; i < result.cells.length; i++) {
    if (!result.cells[i]) continue; // empty (dropped background) cell
    const col = i % result.cols;
    const row = Math.floor(i / result.cols);
    ctx.fillStyle = result.cells[i];
    ctx.beginPath();
    ctx.arc(col * cell + cell / 2, row * cell + cell / 2, rad, 0, Math.PI * 2);
    ctx.fill();
  }
}

function refreshImagePreview() {
  imgRaf = 0;
  if (!imgImage) return;
  imgResult = computeImageResult();
  drawImagePreview(imgResult);
  imgEls.detailReadout.textContent = `${imgResult.cols}×${imgResult.rows}`;
  imgEls.colorsReadout.textContent = imgEls.colors.value;
  imgEls.vibranceReadout.textContent = `${imgEls.vibrance.value}%`;
  const flavors = imgResult.palette.length;
  imgEls.meta.textContent =
    `${imgResult.cols} × ${imgResult.rows} cells · ${flavors} flavor${flavors === 1 ? '' : 's'}` +
    (imgResult.droppedBg ? ' · background dropped' : '');
}

function scheduleImagePreview() {
  if (imgRaf) return;
  imgRaf = requestAnimationFrame(refreshImagePreview);
}

function loadImageFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    imgImage = img;
    imgSrc = buildImageSource(img);
    imgCellCache = null;
    [imgEls.detail, imgEls.colors, imgEls.vibrance, imgEls.dither, imgEls.dropBg, imgEls.apply]
      .forEach((el) => { el.disabled = false; });
    imgEls.dropText.textContent = `${file.name} — tweak the controls below.`;
    refreshImagePreview();
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    imgEls.meta.textContent = "Couldn't read that image — try a different file.";
  };
  img.src = url;
}

function openImageModal() {
  imgEls.overlay.hidden = false;
  if (!imgImage) {
    imgEls.meta.textContent = 'Choose a photo to get started.';
  } else {
    refreshImagePreview();
  }
}
function closeImageModal() { imgEls.overlay.hidden = true; }

function applyImageToGrid() {
  if (!imgResult) return;
  // Stash current state for one-level undo.
  imgSnapshot = {
    cols: state.cols,
    rows: state.rows,
    shape: state.shape,
    selected: state.selected,
    palette: state.palette.map((c) => ({ ...c })),
    cells: state.cells.slice(),
  };
  state.cols = imgResult.cols;
  state.rows = imgResult.rows;
  state.shape = 'rectangle'; // a photo is rectangular; user can re-apply a shape after
  state.palette = imgResult.palette.map((c) => ({ ...c }));
  state.cells = imgResult.cells.slice();
  state.selected = state.palette[0] ? state.palette[0].hex : ERASER;
  els.cols.value = state.cols;
  els.rows.value = state.rows;
  recomputeActive();
  buildShapeButtons();
  buildPalette();
  buildGrid();
  imgEls.undoPhoto.hidden = false;
  closeImageModal();
}

function undoImageToGrid() {
  if (!imgSnapshot) return;
  state.cols = imgSnapshot.cols;
  state.rows = imgSnapshot.rows;
  state.shape = imgSnapshot.shape;
  state.selected = imgSnapshot.selected;
  state.palette = imgSnapshot.palette.map((c) => ({ ...c }));
  state.cells = imgSnapshot.cells.slice();
  els.cols.value = state.cols;
  els.rows.value = state.rows;
  recomputeActive();
  buildShapeButtons();
  buildPalette();
  buildGrid();
  imgSnapshot = null;
  imgEls.undoPhoto.hidden = true;
}

// --- Pointer painting ---
function indexFromEvent(e) {
  const target = e.target.closest('.cell');
  if (!target) return -1;
  return parseInt(target.dataset.index, 10);
}

els.grid.addEventListener('pointerdown', (e) => {
  const i = indexFromEvent(e);
  if (i < 0) return;
  e.preventDefault();
  state.painting = true;
  if (e.button === 2) {
    const prev = state.selected;
    state.selected = ERASER;
    applyPaint(i);
    state.selected = prev;
  } else {
    applyPaint(i);
  }
});

els.grid.addEventListener('pointerover', (e) => {
  if (!state.painting) return;
  const i = indexFromEvent(e);
  if (i >= 0) applyPaint(i);
});

window.addEventListener('pointerup', () => (state.painting = false));
els.grid.addEventListener('contextmenu', (e) => e.preventDefault());

// --- Wire up controls ---
els.applyGrid.addEventListener('click', resizeGrid);
els.clearGrid.addEventListener('click', clearGrid);
els.strength.addEventListener('input', () => {
  state.strength = parseFloat(els.strength.value);
  updateLiquor();
});
els.yield.addEventListener('change', () => {
  state.yieldPerBox = clamp(parseInt(els.yield.value, 10) || 1, 1, 24);
  els.yield.value = state.yieldPerBox;
  updateLiquor();
});
els.addColor.addEventListener('click', () => els.colorInput.click());
els.colorInput.addEventListener('input', (e) => addColor(e.target.value));
els.exportPng.addEventListener('click', exportPng);

// Instructions modal
els.openInstructions.addEventListener('click', openModal);
els.closeInstructions.addEventListener('click', closeModal);
els.modalOverlay.addEventListener('click', (e) => {
  if (e.target === els.modalOverlay) closeModal();
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !els.modalOverlay.hidden) closeModal();
});

// Ad bar dismiss
els.adbarClose.addEventListener('click', () => {
  document.body.classList.add('adbar-dismissed');
});

// Photo → grid
imgEls.fromPhoto.addEventListener('click', openImageModal);
imgEls.close.addEventListener('click', closeImageModal);
imgEls.cancel.addEventListener('click', closeImageModal);
imgEls.overlay.addEventListener('click', (e) => {
  if (e.target === imgEls.overlay) closeImageModal();
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !imgEls.overlay.hidden) closeImageModal();
});
imgEls.file.addEventListener('change', (e) => loadImageFile(e.target.files[0]));
imgEls.detail.addEventListener('input', scheduleImagePreview);
imgEls.colors.addEventListener('input', scheduleImagePreview);
imgEls.vibrance.addEventListener('input', scheduleImagePreview);
imgEls.dither.addEventListener('change', scheduleImagePreview);
imgEls.dropBg.addEventListener('change', scheduleImagePreview);
imgEls.apply.addEventListener('click', applyImageToGrid);
imgEls.undoPhoto.addEventListener('click', undoImageToGrid);
['dragover', 'dragleave', 'drop'].forEach((type) => {
  imgEls.drop.addEventListener(type, (e) => {
    e.preventDefault();
    if (type === 'dragover') imgEls.drop.classList.add('dragover');
    else imgEls.drop.classList.remove('dragover');
    if (type === 'drop' && e.dataTransfer.files[0]) loadImageFile(e.dataTransfer.files[0]);
  });
});

// --- Init ---
initTheme();
state.cells = new Array(state.cols * state.rows).fill(EMPTY);
recomputeActive();
buildShapeButtons();
buildPalette();
generateFlag(); // start with a flag so the page is never blank
