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
  { id: 'rectangle', label: 'Rectangle' },
  { id: 'circle',    label: 'Circle' },
  { id: 'star',      label: 'Star' },
  { id: 'heart',     label: 'Heart' },
  { id: 'triangle',  label: 'Triangle' },
  { id: 'diamond',   label: 'Diamond' },
];

const state = {
  cols: 17,
  rows: 14,
  shape: 'rectangle',
  theme: 'light',
  cells: [],          // hex string or null, length cols*rows
  active: [],         // boolean per cell, derived from shape mask
  palette: DEFAULT_PALETTE.map((c) => ({ ...c })),
  selected: '#b22234',
  painting: false,
  strength: 4,      // fl oz of 80-proof spirit per box
  yieldPerBox: 10,  // jelly shots produced by one 3 oz box
  tallyRows: [],    // [{hex, name, n}] computed by updateTally, used by liquor calc
};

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
  prepHint: document.getElementById('prepHint'),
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
  light: { bg: '#fbf8f3', empty: '#e6ded8' },
  dark: { bg: '#14151a', empty: '#373c4a' },
  sage: { bg: '#f5f6f4', empty: '#dae3d6' },
  rose: { bg: '#faf5f6', empty: '#ebdbe0' },
};
const THEMES = ['light', 'dark', 'sage', 'rose'];

const paletteEntry = (hex) =>
  state.palette.find((c) => c.hex.toLowerCase() === String(hex).toLowerCase());

// --- Shape masks ---
// Test a cell center, normalized so nx, ny are in (-1, 1). ny grows downward.
function insideShape(shape, col, row, cols, rows) {
  // Center the integer coordinates before dividing. Mirrored cells then
  // have exactly opposite signs even when they sit on a shape boundary.
  const nx = (2 * col + 1 - cols) / cols;
  const ny = (2 * row + 1 - rows) / rows;
  switch (shape) {
    case 'circle':
      return nx * nx + ny * ny <= 1.0;
    case 'diamond':
      return Math.abs(nx) + Math.abs(ny) <= 1.0;
    case 'triangle': // apex at top
      return Math.abs(2 * col + 1 - cols) * 2 * rows <= (2 * row + 1) * cols;
    case 'star':
      // No cell center falls inside the star at 2 × 2. Keep tiny grids editable.
      return (cols === 2 && rows === 2) || pointInPolygon(nx, ny, starPolygon());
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

// Store one snapshot per edit, including an entire drag as a single edit.
// Importing a new photo starts a separate history (Undo photo restores the original).
const undoStack = [];
const redoStack = [];
const editor = {
  undo: document.getElementById('undo'),
  redo: document.getElementById('redo'),
  name: document.getElementById('colorName'),
  replace: document.getElementById('replaceColor'),
  remove: document.getElementById('removeColor'),
  board: document.getElementById('board'),
  zoom: document.getElementById('zoomGrid'),
};

function editorSnapshot() {
  const { cols, rows, shape, selected, cells, palette } = state;
  return { cols, rows, shape, selected, cells: cells.slice(), palette: palette.map(c => ({ ...c })) };
}
function updateHistoryButtons() {
  editor.undo.disabled = !undoStack.length;
  editor.redo.disabled = !redoStack.length;
}
function resetEditorHistory() {
  undoStack.length = redoStack.length = 0;
  updateHistoryButtons();
  setZoom(false);
}
function startEdit() {
  undoStack.push(editorSnapshot());
  if (undoStack.length > 30) undoStack.shift();
  redoStack.length = 0;
  updateHistoryButtons();
}
function restoreEdit(redo = false) {
  const from = redo ? redoStack : undoStack;
  if (!from.length || state.painting) return;
  (redo ? undoStack : redoStack).push(editorSnapshot());
  Object.assign(state, from.pop());
  updateHistoryButtons();
  els.cols.value = state.cols;
  els.rows.value = state.rows;
  recomputeActive();
  buildShapeButtons();
  buildPalette();
  buildGrid();
}

// --- Shape buttons ---
function buildShapeButtons() {
  els.shapes.innerHTML = '';
  SHAPES.forEach((s) => {
    const b = document.createElement('button');
    b.className = 'shape-btn' + (state.shape === s.id ? ' selected' : '');
    b.textContent = s.label;
    b.setAttribute('aria-pressed', state.shape === s.id);
    b.addEventListener('click', () => {
      if (state.shape === s.id) return;
      startEdit();
      state.shape = s.id;
      recomputeActive();
      for (const button of els.shapes.children) {
        button.classList.toggle('selected', button === b);
        button.setAttribute('aria-pressed', button === b);
      }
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
    sw.className = 'swatch';
    sw.dataset.color = c.hex;
    sw.style.background = c.hex;
    sw.title = c.name;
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
      editor.name.select();
    });
    els.palette.appendChild(sw);
  });

  const eraser = document.createElement('button');
  eraser.className = 'swatch eraser';
  eraser.dataset.color = ERASER;
  eraser.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 14 11-11 7 7-11 11H9l-6-6zM7 10l7 7m-4 4h11"/></svg>Eraser';
  eraser.title = 'Eraser';
  eraser.setAttribute('aria-label', 'Eraser');
  eraser.addEventListener('click', () => selectColor(ERASER));
  els.palette.appendChild(eraser);
  selectColor(state.selected);
}

function selectColor(id) {
  state.selected = id;
  // Preserve keyboard focus and double clicks by keeping the buttons mounted.
  for (const sw of els.palette.children) {
    const selected = sw.dataset.color === id;
    sw.classList.toggle('selected', selected);
    sw.setAttribute('aria-pressed', selected);
  }
  const entry = paletteEntry(id);
  editor.name.value = entry?.name ?? 'Eraser';
  editor.replace.value = entry?.hex ?? '#ffffff';
  editor.name.disabled = editor.replace.disabled = editor.remove.disabled = !entry;
  document.getElementById('colorHint').textContent = entry
    ? 'Edit a color or its name to update every matching shot.'
    : 'Tap or drag on the layout to remove shots.';
}

function addColor(hex) {
  if (paletteEntry(hex)) {
    selectColor(paletteEntry(hex).hex); // already exists, just select it
    return;
  }
  startEdit();
  const name = DEFAULT_PALETTE.find(c => c.hex === hex)?.name || hex.toUpperCase();
  state.palette.push({ hex, name });
  state.selected = hex;
  buildPalette();
}

function removeColor(hex) {
  if (!paletteEntry(hex)) return;
  startEdit();
  state.palette = state.palette.filter(c => c.hex !== hex);
  state.cells = state.cells.map(cell => cell === hex ? EMPTY : cell);
  if (state.selected === hex) state.selected = state.palette[0]?.hex ?? ERASER;
  buildPalette();
  buildGrid();
}

function renameColor(name) {
  const entry = paletteEntry(state.selected);
  if (!entry) return;
  editor.name.value = name.trim() || entry.name;
  if (entry.name === editor.name.value) return;
  startEdit();
  entry.name = editor.name.value;
  entry.customName = true;
  // A change on blur may be followed by a click on another swatch. Replacing
  // the buttons between pointerdown and click would discard that selection.
  const selected = els.palette.querySelector('.selected');
  selected.title = entry.name;
  selected.setAttribute('aria-label', entry.name);
  state.cells.forEach((hex, i) => {
    if (hex === entry.hex) gridCells[i].setAttribute('aria-label', entry.name);
  });
  updateTally();
}

function replaceColor(hex) {
  const prev = state.selected;
  const entry = paletteEntry(prev);
  if (!entry || hex === prev) return;
  startEdit();
  const match = paletteEntry(hex);
  if (match) {
    // Reusing a swatch combines the two batches.
    state.palette = state.palette.filter(c => c !== entry);
    hex = match.hex;
  } else {
    if (!entry.customName) entry.name = DEFAULT_PALETTE.find(c => c.hex === hex)?.name || hex.toUpperCase();
    entry.hex = hex;
  }
  state.cells = state.cells.map(cell => cell === prev ? hex : cell);
  state.selected = hex;
  buildPalette();
  buildGrid();
}

// --- Grid ---
let cursor = 0;
let gridCells = [];
let pendingTally = 0;

function setCursor(index) {
  gridCells[cursor]?.classList.remove('cursor');
  cursor = index;
  const cell = gridCells[cursor];
  cell.classList.add('cursor');
  els.grid.setAttribute('aria-activedescendant', cell.id);
}

function buildGrid() {
  document.getElementById('layoutSize').textContent = `${state.cols} × ${state.rows}`;
  els.grid.style.setProperty('--columns', state.cols);
  els.grid.style.setProperty('--rows', state.rows);
  els.grid.setAttribute('aria-rowcount', state.rows);
  els.grid.setAttribute('aria-colcount', state.cols);
  const fragment = document.createDocumentFragment();
  gridCells = [];
  let row;
  for (let i = 0; i < state.cells.length; i++) {
    if (i % state.cols === 0) {
      row = document.createElement('div');
      row.className = 'grid-row';
      row.setAttribute('role', 'row');
      fragment.appendChild(row);
    }
    const cell = document.createElement('div');
    cell.id = 'shot-' + i;
    cell.dataset.index = i;
    cell.className = 'cell' + (state.active[i] ? '' : ' inactive');
    cell.setAttribute('role', 'gridcell');
    if (!state.active[i]) {
      cell.setAttribute('aria-disabled', 'true');
      cell.setAttribute('aria-label', 'Outside shape');
    } else paintCellEl(cell, state.cells[i]);
    row.appendChild(cell);
    gridCells.push(cell);
  }
  els.grid.replaceChildren(fragment);
  setCursor(state.active[cursor] ? cursor : Math.max(0, state.active.indexOf(true)));
  if (pendingTally) cancelAnimationFrame(pendingTally);
  pendingTally = 0;
  updateTally();
}

function paintCellEl(cell, hex) {
  if (hex) cell.style.backgroundColor = hex;
  else cell.style.removeProperty('background-color');
  cell.classList.toggle('filled', !!hex);
  cell.setAttribute('aria-label', hex ? (paletteEntry(hex)?.name || hex) : 'Empty');
}

function applyPaint(index, value) {
  if (!state.active[index] || state.cells[index] === value) return;
  if (!state.painting || !state.painting.edited) {
    startEdit();
    if (state.painting) state.painting.edited = true;
  }
  state.cells[index] = value;
  paintCellEl(gridCells[index], value);
  // Paint immediately. Count and render ingredients at most once per frame.
  if (!pendingTally) pendingTally = requestAnimationFrame(() => {
    pendingTally = 0;
    updateTally();
  });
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

  if (els.totalCount.textContent !== String(total)) {
    els.totalCount.textContent = total;
    document.getElementById('shotUnit').textContent = total === 1 ? 'shot' : 'shots';
  }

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

  state.tallyRows = rows;
  updateLiquor();
}

function recipeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

function recipeChip(hex) {
  const chip = recipeElement('span', 'tally-chip');
  chip.style.background = hex;
  return chip;
}

function boxCount(n) {
  return n + (n === 1 ? ' box' : ' boxes');
}

function flavorHint({ flavor, finish }) {
  return finish ? flavor + ' + ' + finish : flavor;
}

function mixLabel({ spirit, cold }) {
  return spirit ? Recipes.cups(spirit) + ' chilled vodka + ' + Recipes.cups(cold) + ' cold water'
    : Recipes.cups(cold) + ' cold water';
}

function currentRecipe() {
  return Recipes.calculate(state.tallyRows, state.yieldPerBox, state.strength);
}

// Keep the shopping list compact. Only build the complete directions on demand.
function updateLiquor() {
  const { batches, boxes, spirit, extra, shots } = currentRecipe();
  const strengthText = state.strength ? Recipes.cups(state.strength) : 'None';
  els.strengthReadout.textContent = strengthText;
  els.strength.setAttribute('aria-valuetext', state.strength ? strengthText + ' per box' : 'Alcohol-free');
  const display = batches.map(({ hex, name, n, boxes, suggestion }) => {
    const li = recipeElement('li');
    const label = recipeElement('span', 'tally-name', name);
    const flavor = flavorHint(suggestion);
    const sub = (flavor.toLowerCase() === name.toLowerCase() ? '' : flavor + ' · ') + boxCount(boxes);
    label.append(recipeElement('small', '', sub));
    li.append(recipeChip(hex), label, recipeElement('span', 'tally-num', n));
    return li;
  });
  els.tallyList.replaceChildren(...display);
  els.prepHint.textContent = shots
    ? 'One portion per filled dot. Flavors are approximate color matches.'
    : 'Add a photo or paint a dot to start your list.';
  const items = [
    ['Gelatin', boxCount(boxes), boxes ? '3 oz each · ' + (extra ? 'about ' + extra + ' extra ' + (extra === 1 ? 'pour' : 'pours') : 'no extra pours') : ''],
    ['Vodka', spirit + ' fl oz', spirit ? Recipes.cups(spirit) + ' · buy ' + Math.ceil(spirit * 29.57353 / 750) + ' × 750 mL' :
      state.strength ? '' : 'Alcohol-free · use cold water instead'],
  ];
  els.liquorOutput.replaceChildren(...items.map(([label, value, sub]) => {
    const li = recipeElement('li');
    li.append(recipeElement('span', 'liquor-name', label), recipeElement('span', 'liquor-val', value));
    if (sub) li.append(recipeElement('span', 'liquor-sub', sub));
    return li;
  }));
  els.openInstructions.disabled = !shots;
}

function renderRecipe() {
  const plan = currentRecipe();
  const { boxes, shots, batches, perBox, extra, spirit, yieldPerBox } = plan;
  els.recipeSummary.textContent = shots + ' planned · about ' + extra + ' extra · ' +
    (spirit ? (perBox.spirit / yieldPerBox).toFixed(2) + ' fl oz of vodka per serving' : 'Alcohol-free');
  const supplies = new Set(batches.map(row => row.suggestion.finish).filter(Boolean));
  const flavors = new Map();
  for (const { suggestion, boxes } of batches) {
    flavors.set(suggestion.flavor, (flavors.get(suggestion.flavor) || 0) + boxes);
  }
  document.getElementById('flavorTotals').textContent = [...flavors]
    .map(([flavor, count]) => flavor + ' × ' + count).join(' · ');
  document.getElementById('recipeTips').textContent =
    'Flavors are approximate matches. For different shades, tint a small sample first, then adjust each batch a drop at a time.' +
    (supplies.has('white whipped topping') ? ' Add whipped topping just before serving.' : '');
  document.getElementById('shoppingList').textContent =
    boxCount(boxes) + ' of flavored gelatin (3 oz each), ' +
    (spirit ? spirit + ' fl oz of 80-proof vodka (' + Recipes.cups(spirit) + '), ' : '') +
    (shots + extra) + ' portion cups (2 oz)' + (supplies.size ? ', ' + [...supplies].join(', ') : '') + '.';
  document.getElementById('recipeBatches').replaceChildren(...batches.map(row => {
    const li = recipeElement('li');
    const label = recipeElement('div');
    const flavor = flavorHint(row.suggestion);
    label.append(recipeElement('strong', '', row.name + ' · ' + row.n + ' to place'),
      recipeElement('span', '', boxCount(row.boxes) + ' · ' + flavor),
      recipeElement('span', '', Recipes.cups(row.hot) + ' boiling water + ' + mixLabel(row)));
    li.append(recipeChip(row.hex), label);
    return li;
  }));
  els.recipeColdLine.textContent = mixLabel(perBox);
  els.recipeYieldLine.textContent = yieldPerBox + ' portion cups per box';
  document.getElementById('recipeFoot').textContent = spirit
    ? 'For adults of legal drinking age. Label alcoholic trays clearly and serve responsibly.'
    : 'This batch is alcohol-free. Label the tray if you’re serving other versions too.';
}

// --- Examples ---
const COCKTAIL = [
  '.............gg..',
  '..yy........g....',
  '....y......rrr...',
  '.....y.....rrr...',
  '.bbbbbbbbbbbbbbb.',
  '..bpppppppppppb..',
  '...bpppppppppb...',
  '....bpppppppb....',
  '.....bpppppb.....',
  '......bpppb......',
  '.......bbb.......',
  '........b........',
  '........b........',
  '.....bbbbbbb.....',
];
function loadExample(name) {
  setZoom(false);
  state.palette = DEFAULT_PALETTE.map(c => ({ ...c }));
  state.selected = state.palette[0].hex;
  state.shape = 'rectangle';
  if (name === 'flag') {
    state.cols = 23;
    state.rows = 13;
    generateFlag();
    return;
  }
  const key = { r: FLAG_RED, b: FLAG_CANTON, p: '#ff5fa2', y: '#ffd400', g: '#2e9e3f' };
  state.cols = COCKTAIL[0].length;
  state.rows = COCKTAIL.length;
  state.cells = Array.from(COCKTAIL.join(''), mark => key[mark] || EMPTY);
  els.cols.value = state.cols;
  els.rows.value = state.rows;
  recomputeActive();
  buildShapeButtons();
  buildPalette();
  buildGrid();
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
  const newCols = els.cols.valueAsNumber;
  const newRows = els.rows.valueAsNumber;
  if (!els.cols.validity.valid || !els.rows.validity.valid) return;
  const old = state.cells;
  const oldCols = state.cols;
  const oldRows = state.rows;
  if (newCols === oldCols && newRows === oldRows) return;
  startEdit();
  setZoom(false);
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
  if (!state.cells.some(Boolean)) return;
  startEdit();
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
    b.setAttribute('aria-pressed', b.dataset.theme === name);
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

// --- Shared dialogs ---
let currentDialog = null;
function showDialog(overlay, opener) {
  if (currentDialog) return;
  const background = [...document.body.children].filter(el =>
    el !== overlay && !el.hidden && !el.inert && el.tagName !== 'SCRIPT');
  currentDialog = { overlay, opener, background };
  overlay.hidden = false;
  for (const el of background) el.inert = true;
  document.body.classList.add('dialog-open');
  overlay.querySelector('.modal').scrollTop = 0;
  overlay.querySelector('.modal-close').focus({ preventScroll: true });
}

function hideDialog(overlay) {
  if (currentDialog?.overlay !== overlay) return;
  const { opener, background } = currentDialog;
  currentDialog = null;
  overlay.hidden = true;
  for (const el of background) el.inert = false;
  document.body.classList.remove('dialog-open');
  opener.focus({ preventScroll: true });
}

function openModal() {
  if (pendingTally) {
    cancelAnimationFrame(pendingTally);
    pendingTally = 0;
    updateTally();
  }
  if (!state.tallyRows.length) return;
  renderRecipe();
  showDialog(els.modalOverlay, els.openInstructions);
}
function closeModal() { hideDialog(els.modalOverlay); }

// --- PNG export (draws active cells as filled circles) ---
function exportPng() {
  const cell = 36, gap = 4, pad = 18;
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
    ctx.arc(x + cell / 2, y + cell / 2, state.cells[i] ? cell / 2 : cell / 6, 0, Math.PI * 2);
    ctx.fill();
    if (state.cells[i]) {
      ctx.strokeStyle = state.theme === 'dark' ? '#ffffff50' : '#38151f30';
      ctx.stroke();
    }
  }
  canvas.toBlob(blob => {
    if (!blob) return;
    const link = document.createElement('a');
    link.download = 'jello-layout.png';
    link.href = URL.createObjectURL(blob);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  });
}

// --- Photo → grid ---------------------------------------------------------
// All decoding, sampling and color matching happen locally.
const imgEls = {
  overlay: document.getElementById('imageOverlay'),
  drop: document.getElementById('imageDrop'),
  file: document.getElementById('imageFile'),
  dropText: document.getElementById('dropText'),
  compare: document.getElementById('comparePhoto'),
  preview: document.getElementById('imagePreview'),
  editor: document.getElementById('imageEditor'),
  budget: document.getElementById('imgBudget'),
  zoom: document.getElementById('imgZoom'),
  zoomReadout: document.getElementById('imgZoomReadout'),
  panHint: document.getElementById('imgPanHint'),
  tip: document.getElementById('photoTip'),
  gelatin: document.getElementById('imgGelatin'),
  palette: document.getElementById('imgPalette'),
  message: document.getElementById('imgMessage'),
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

let imgImage = null;      // original dimensions only; don't keep large photos alive
let imgSrc = null;        // bounded RGBA buffer and summed areas
let imgCellCache = null;  // sample again only after size, crop or mask changes
let imgResult = null;
let imgRequest = null;    // object URL for the current in-flight decode
let imgPan = { x: 0.5, y: 0.5 };
let showOriginal = false;
let imgDrag = null;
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

// ---- Sampling -----------------------------------------------------------
// Keep straight alpha for detecting a backdrop. Integrate premultiplied linear
// light so edge pixels don't pick up white halos or hidden RGB from a PNG.
const linearChannel = Float32Array.from({ length: 256 }, (_, i) => srgbToLinear(i));

function buildImageSource(img) {
  const scale = Math.min(1, 384 / Math.max(img.naturalWidth, img.naturalHeight));
  const sw = Math.max(1, Math.round(img.naturalWidth * scale));
  const sh = Math.max(1, Math.round(img.naturalHeight * scale));
  const cv = document.createElement('canvas');
  cv.width = sw;
  cv.height = sh;
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, sw, sh);
  const rgba = ctx.getImageData(0, 0, sw, sh).data;
  const src = { rgba, sw, sh, canvas: cv };
  src.full = photoAreas(src);
  return src;
}

// Flood from a dominant opaque border before quantizing. Enclosed details of
// the same color (eyes, counters in lettering) must survive.
function edgeBackground({ rgba, sw, sh }) {
  const border = [];
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (!y || y === sh - 1 || !x || x === sw - 1) border.push(y * sw + x);
    }
  }
  const median = [0, 1, 2].map(c =>
    border.map(i => rgba[i * 4 + c]).sort((a, b) => a - b)[border.length >> 1]);
  const mask = new Uint8Array(sw * sh);
  const queue = [];
  function visit(i) {
    const j = i * 4;
    if (mask[i] || rgba[j + 3] < 220) return;
    const d2 = (rgba[j] - median[0]) ** 2 + (rgba[j + 1] - median[1]) ** 2 +
      (rgba[j + 2] - median[2]) ** 2;
    if (d2 <= 34 ** 2) {
      mask[i] = 1;
      queue.push(i);
    }
  }
  border.forEach(visit);
  if (queue.length < 0.7 * border.length) return null;
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k];
    if (i % sw) visit(i - 1);
    if (i % sw < sw - 1) visit(i + 1);
    if (i >= sw) visit(i - sw);
    if (i < sw * (sh - 1)) visit(i + sw);
  }
  return queue.length === sw * sh ? null : mask;
}

// A summed-area table allows many fast shot-limit and crop previews without
// walking every source pixel. Each row has a leading zero and so does the top.
function photoAreas({ rgba, sw, sh }, mask) {
  const stride = (sw + 1) * 4;
  const sums = new Float64Array(stride * (sh + 1));
  let maxAlpha = 0;
  for (let y = 0; y < sh; y++) {
    const row = [0, 0, 0, 0];
    for (let x = 0; x < sw; x++) {
      const i = y * sw + x;
      const a = mask && mask[i] ? 0 : rgba[i * 4 + 3] / 255;
      maxAlpha = Math.max(maxAlpha, a);
      const j = stride * (y + 1) + (x + 1) * 4;
      for (let c = 0; c < 4; c++) {
        row[c] += c === 3 ? a : linearChannel[rgba[i * 4 + c]] * a;
        sums[j + c] = sums[j + c - stride] + row[c];
      }
    }
  }
  return { sums, stride, maxAlpha };
}

function photoCrop(src, zoom) {
  const width = src.sw / zoom, height = src.sh / zoom;
  const left = imgPan.x * (src.sw - width), top = imgPan.y * (src.sh - height);
  return { left, top, width, height };
}

// Bilinear interpolation of the integral gives exact fractional cell areas.
// Small icons can be enlarged without a systematic top-left sampling bias.
function sampleCellsLinear(src, areas, cols, rows, zoom, alphaScratch = null) {
  const { sums, stride, maxAlpha } = areas;
  const { left, top, width, height } = photoCrop(src, zoom);
  const corners = alphaScratch || new Float64Array((cols + 1) * (rows + 1) * 4);
  const step = (cols + 1) * 4;
  for (let y = 0; y <= rows; y++) {
    const py = top + height * y / rows, iy = Math.min(src.sh - 1, Math.floor(py)), fy = py - iy;
    for (let x = 0; x <= cols; x++) {
      const px = left + width * x / cols, ix = Math.min(src.sw - 1, Math.floor(px)), fx = px - ix;
      const p = y * step + x * 4, j = iy * stride + ix * 4;
      for (let c = alphaScratch ? j + 3 : j; c < j + 4; c++) {
        corners[p + c - j] =
          (sums[c] * (1 - fx) + sums[c + 4] * fx) * (1 - fy) +
          (sums[c + stride] * (1 - fx) + sums[c + stride + 4] * fx) * fy;
      }
    }
  }
  const cells = [];
  let filled = 0;
  const area = i => corners[i] + corners[i + step + 4] - corners[i + 4] - corners[i + step];
  // Avoid breaking perfectly symmetric edges with floating-point noise.
  const threshold = 0.4 * maxAlpha * width * height / (cols * rows) + 1e-9;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * step + x * 4;
      const a = area(i + 3);
      if (alphaScratch) {
        if (a > threshold) filled++;
        continue;
      }
      cells.push(a > threshold ? [area(i) / a, area(i + 1) / a, area(i + 2) / a] : null);
    }
  }
  return alphaScratch ? filled : cells;
}

// ---- Contrast and detail ------------------------------------------------
// Bring back small features (eyes, outlines) lost to averaging. Ignore subtle
// texture and flat-color artwork, and avoid sharpening along the outer edge.
function sharpenPhoto(lab, cols, rows, amount) {
  if (!amount || cols < 5 || rows < 5) return;
  const light = lab.map(p => p?.[0]);
  const levels = new Set(light.map(v => Math.round(v * 64)));
  if (levels.size < 12) return;
  const strength = Math.min(1, amount / 0.3);
  for (let y = 1; y < rows - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      const i = y * cols + x;
      if (!lab[i]) continue;
      let sum = 0, count = 0;
      for (let r = Math.max(y - 2, 0); r <= Math.min(y + 2, rows - 1); r++) {
        for (let c = Math.max(x - 2, 0); c <= Math.min(x + 2, cols - 1); c++) {
          const v = light[r * cols + c];
          if (v !== undefined) { sum += v; count++; }
        }
      }
      const delta = light[i] - sum / count;
      const edge = Math.sign(delta) * Math.max(0, Math.abs(delta) - 0.04);
      lab[i][0] = clamp(light[i] + strength * clamp(edge * 1.35, -0.16, 0.055), 0, 1);
    }
  }
}

// Leave flat logos alone. Percentile stretching is unstable when most cells
// share one tone, so only boost contrast when the exposure range supports it.
function applyPunch(lab, amount) {
  if (amount <= 0 || !lab.length) return;
  const levels = lab.map(p => p[0]).sort((a, b) => a - b);
  const lo = levels[Math.floor(levels.length * 0.02)];
  const hi = levels[Math.floor(levels.length * 0.98)];
  if (hi - lo < 0.08) return;
  for (const v of lab) {
    const stretched = clamp((v[0] - lo) / (hi - lo), 0, 1);
    v[0] += clamp(stretched - v[0], -0.4, 0.4) * amount;
    const rolloff = 1 - Math.min(1, Math.hypot(v[1], v[2]) * 3.2);
    const f = 1 + amount * 0.9 * rolloff;
    v[1] *= f;
    v[2] *= f;
  }
}

// ---- Quantization -------------------------------------------------------
// Farthest-first seeds keep rare high-contrast details (e.g. eyes). Seed with
// the color nearest the overall mean, then repeatedly take the worst match.
function colorError(p, q) {
  return (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
}
function seedColors(points, n) {
  const mean = [0, 0, 0];
  for (const p of points) for (let c = 0; c < 3; c++) mean[c] += p[c] / points.length;
  let next = nearestVec(mean, points);
  const error = new Float64Array(points.length).fill(Infinity);
  const seed = [];
  while (seed.length < n) {
    const p = points[next];
    seed.push(p);
    let worst = 0;
    for (let i = 0; i < points.length; i++) {
      error[i] = Math.min(error[i], colorError(p, points[i]));
      if (error[i] > worst) { worst = error[i]; next = i; }
    }
    if (worst < 0.04 ** 2) break;
  }
  return seed;
}

// Start with all recipe colors. Remove whichever would cost the least total
// squared error if its dots took their second choice. This keeps two-color
// logos exact instead of using up a slot on a compromise color.
function gelatinColors(points, count) {
  const choices = Recipes.colors.map(c =>
    rgbLinToOklab([1, 3, 5].map(i => linearChannel[parseInt(c.hex.slice(i, i + 2), 16)])));
  const distances = choices.map(q => points.map(p => colorError(p, q)));
  while (choices.length > count) {
    const penalty = new Array(choices.length).fill(0);
    for (let i = 0; i < points.length; i++) {
      let nearest = Infinity, second = Infinity, winner = 0;
      for (let j = 0; j < choices.length; j++) {
        const d = distances[j][i];
        if (d < nearest) { second = nearest; nearest = d; winner = j; }
        else if (d < second) second = d;
      }
      penalty[winner] += second - nearest;
    }
    const remove = penalty.indexOf(Math.min(...penalty));
    choices.splice(remove, 1);
    distances.splice(remove, 1);
  }
  return choices;
}
function nearestVec(p, arr) {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < arr.length; i++) {
    const d = colorError(p, arr[i]);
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

// Alternative to farthest-first. Split the cluster with the largest total
// squared error, using its farthest pair of approximate endpoints as seeds.
function splitPalette(points, count) {
  function cluster(group) {
    const mean = [0, 0, 0];
    for (const p of group) for (let c = 0; c < 3; c++) mean[c] += p[c] / group.length;
    const loss = group.reduce((s, p) => s + colorError(p, mean), 0);
    return { group, mean, loss };
  }
  function farthest(group, target) {
    let best = group[0], distance = -1;
    for (const p of group) {
      const d = colorError(p, target);
      if (d > distance) { distance = d; best = p; }
    }
    return best;
  }
  const parts = [cluster(points)];
  while (parts.length < count) {
    const worst = parts.reduce((a, b) => a.loss > b.loss ? a : b);
    if (worst.loss < 1e-10) break;
    const { group, mean } = worst;
    const a = farthest(group, mean), b = farthest(group, a);
    const pair = kmeans(group, [a, b], 4);
    const halves = [[], []];
    for (const p of group) halves[nearestVec(p, pair)].push(p);
    parts.splice(parts.indexOf(worst), 1, ...halves.map(cluster));
  }
  return parts.map(part => part.mean);
}

function bestPalette(points, nColors, accent = 1) {
  function fit(seed) {
    const centroids = kmeans(points, seed, 10);
    const distinct = mergeReps(centroids, 0.035);
    return distinct.length < centroids.length ? kmeans(points, distinct, 4) : centroids;
  }
  function score(reps) {
    let total = 0, worst = 0;
    for (const p of points) {
      const error = colorError(p, reps[nearestVec(p, reps)]);
      total += error;
      worst = Math.max(worst, error);
    }
    return total + accent * worst;
  }
  const first = fit(seedColors(points, nColors));
  // Don't require an extra batch for indistinguishable shades.
  if (first.length < nColors) return first;
  const second = fit(splitPalette(points, nColors));
  return score(first) <= score(second) ? first : second;
}

// ---- Assignment (nearest, or Floyd–Steinberg dither over the grid) --------
function assignDither(lab, reps, cols, rows) {
  const work = lab.map(v => v && v.slice());
  const idx = new Array(lab.length).fill(-1);
  const push = (cc, rr, e, w) => {
    if (cc < 0 || cc >= cols || rr < 0 || rr >= rows) return;
    const j = rr * cols + cc;
    if (!work[j]) return;
    work[j][0] += e[0] * w;
    work[j][1] += e[1] * w;
    work[j][2] += e[2] * w;
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const p = work[i];
      if (!p) continue;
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

// ---- Resolution-dependent sampling and assignment -----------------------
// Profiles from the offline search in bench/climb.cjs. The planner only
// evaluates the selected profile, even while dragging the grid-size slider.
const smallTray = { detail: 0.218, center: 0.3181, mix: 1, punch: 0, sharpen: 0, smooth: 0.7065, diffuse: 0.85 };
const mediumTray = { detail: 0.15, center: 0.125, mix: 1, punch: 0, sharpen: 0, smooth: 0.1772, diffuse: 0.85 };
const largeTray = { subcell: 1, punch: 0, sharpen: 0.1739, smooth: 0.7065, diffuse: 0.85 };

function photoProfile(cols, rows) {
  const edge = Math.max(cols, rows);
  return edge <= 16 ? smallTray : edge <= 32 ? mediumTray : largeTray;
}

// Binomial blur, renormalized at the image boundary and around holes.
function detailGuide(lab, x, y, cols, rows) {
  const sum = [0, 0, 0];
  let weight = 0;
  for (let r = Math.max(0, y - 1); r <= Math.min(rows - 1, y + 1); r++) {
    for (let c = Math.max(0, x - 1); c <= Math.min(cols - 1, x + 1); c++) {
      const p = lab[r * cols + c];
      if (!p) continue;
      const w = (r === y ? 2 : 1) * (c === x ? 2 : 1);
      weight += w;
      for (let k = 0; k < 3; k++) sum[k] += w * p[k];
    }
  }
  return sum.map(v => v / weight);
}

function recoverDetails({ lab, cols, rows, scale, sample }, { detail, center, mix }) {
  if (scale > 1 && mix) {
    const fine = sample(4);
    // Keep the guide fixed during this pass, independent of traversal order.
    const guides = lab.map((p, i) => p && detailGuide(lab, i % cols, Math.floor(i / cols), cols, rows));
    for (let i = 0; i < lab.length; i++) {
      const guide = guides[i];
      if (!guide) continue;
      const sum = [0, 0, 0];
      let total = 0;
      const start = Math.floor(i / cols) * cols * 16 + (i % cols) * 4;
      // Adapt Weber et al.'s detail-preserving downscaler to a bounded
      // 4 × 4 sample. A noise floor limits the effect of very small changes.
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 4; x++) {
          const p = fine[start + y * cols * 4 + x];
          if (!p) continue;
          const radius = ((x - 1.5) ** 2 + (y - 1.5) ** 2 - 0.5) / 4;
          const w = (1 - center * radius) * (0.03 ** 2 + colorError(p, guide)) ** (detail / 2);
          for (let c = 0; c < 3; c++) sum[c] += w * p[c];
          total += w;
        }
      }
      if (total) {
        const blend = mix * Math.min(1, scale - 1);
        for (let c = 0; c < 3; c++) lab[i][c] += blend * (sum[c] / total - lab[i][c]);
      }
    }
  }
}

function sampleLargeTray({ lab, cols, scale, sample }, { subcell }) {
  // A linear-light average favors bright areas. Mixing in the mean of
  // four perceptual samples can bring back thin dark details.
  if (scale >= 2 && subcell) {
    const fine = sample(2);
    for (let i = 0; i < lab.length; i++) {
      const p = lab[i];
      if (!p) continue;
      const j = 4 * cols * Math.floor(i / cols) + 2 * (i % cols);
      const a = fine[j], b = fine[j + 1], c = fine[j + 2 * cols], d = fine[j + 2 * cols + 1];
      if (!a || !b || !c || !d) continue;
      for (let k = 0; k < 3; k++) {
        p[k] += subcell * ((a[k] + b[k] + c[k] + d[k]) * 0.25 - p[k]);
      }
    }
  }
}

// Positive strength encourages similar errors on either side of an edge.
// Negative strength refines the dither by canceling nearby errors. The
// latter kernel is the normalized autocorrelation of a [1, 2, 1] blur.
function refineAssignment(lab, reps, idx, cols, rows, strength) {
  if (!strength || reps.length < 2) return;
  const dither = strength < 0;
  const kernel = [1, 2 / 3, 1 / 6];
  const radius = dither ? 2 : 1;
  const target = [0, 0, 0];
  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    for (let t = 0; t < lab.length; t++) {
      const i = pass % 2 ? lab.length - 1 - t : t;
      const p = lab[i];
      if (!p) continue;
      let weight = 1;
      target.fill(0);
      const x = i % cols, y = Math.floor(i / cols);
      for (let dy = Math.max(-y, -radius); dy <= Math.min(rows - 1 - y, radius); dy++) {
        for (let dx = Math.max(-x, -radius); dx <= Math.min(cols - 1 - x, radius); dx++) {
          const j = i + dx + dy * cols, q = lab[j];
          if (j === i || !q || (!dither && dx && dy)) continue;
          const spatial = dither ? kernel[Math.abs(dx)] * kernel[Math.abs(dy)] : 1;
          const w = strength * spatial / (1 + colorError(p, q) / 0.01);
          if (!dither) weight += w;
          const r = reps[idx[j]];
          for (let k = 0; k < 3; k++) target[k] += w * (r[k] - q[k]);
        }
      }
      for (let k = 0; k < 3; k++) target[k] = p[k] + target[k] / weight;
      const best = nearestVec(target, reps);
      if (best !== idx[i]) { idx[i] = best; changed = true; }
    }
    if (!changed) break;
  }
}

function convertPhoto(input, params = photoProfile(input.cols, input.rows)) {
  const { lab, cols, rows, amount, nColors, gelatin, dither } = input;
  if (params.subcell !== undefined) sampleLargeTray(input, params);
  else recoverDetails(input, params);

  const points = lab.filter(Boolean);
  sharpenPhoto(lab, cols, rows, amount * params.sharpen);
  // The tuned quadratic response is gentler at 30% and still reaches
  // full contrast at 100%. A linear component is available to the search.
  applyPunch(points, amount * (params.punch + (1 - params.punch) * amount));
  const reps = gelatin ? gelatinColors(points, nColors) : bestPalette(points, nColors);
  const idx = dither ? assignDither(lab, reps, cols, rows)
    : lab.map(p => p ? nearestVec(p, reps) : -1);
  refineAssignment(lab, reps, idx, cols, rows, dither ? -params.diffuse : params.smooth);
  return { reps, idx };
}

// ---- Fitting and palette -------------------------------------------------
function photoColorName(hex) {
  if (imgEls.gelatin.checked) return Recipes.colors.find(c => c.hex === hex).name;
  const [l, a, b] = rgbLinToOklab([1, 3, 5].map(i => linearChannel[parseInt(hex.slice(i, i + 2), 16)]));
  if (Math.hypot(a, b) < 0.033) {
    return l < 0.26 ? 'Black' : l > 0.93 ? 'White' : l < 0.48 ? 'Charcoal' : l > 0.77 ? 'Silver' : 'Gray';
  }
  const h = (Math.atan2(b, a) * 180 / Math.PI + 360) % 360;
  const hue = h < 12 ? 'pink' : h < 42 ? 'red' : h < 78 ? (l < 0.64 ? 'brown' : 'orange') :
    h < 112 ? 'yellow' : h < 138 ? 'lime' : h < 166 ? 'green' : h < 202 ? 'teal' :
    h < 231 ? 'aqua' : h < 279 ? 'blue' : h < 331 ? 'purple' : 'pink';
  return l < 0.43 ? 'Dark ' + hue : l > 0.82 ? 'Light ' + hue : hue[0].toUpperCase() + hue.slice(1);
}

function imageGridDims(detail = Number(imgEls.detail.value)) {
  const ar = imgImage.naturalWidth / imgImage.naturalHeight;
  const max = ar > 1 ? Math.min(60, Math.round(40 * ar)) : 40;
  const edge = clamp(Math.round(detail), 1, max);
  const cols = ar > 1 ? edge : Math.max(1, Math.round(edge * ar));
  const rows = ar > 1 ? Math.max(1, Math.round(edge / ar)) : edge;
  return { cols, rows, max };
}

function photoIntegrals() {
  if (imgEls.dropBg.checked && imgSrc.cutout === undefined) {
    const mask = edgeBackground(imgSrc);
    imgSrc.cutout = mask ? photoAreas(imgSrc, mask) : null;
  }
  return (imgEls.dropBg.checked && imgSrc.cutout) || imgSrc.full;
}

function samplePhoto(detail) {
  const { cols, rows } = imageGridDims(detail);
  const areas = photoIntegrals();
  const zoom = Number(imgEls.zoom.value) / 100 || 1;
  const key = [cols, rows, zoom, imgPan.x, imgPan.y, areas === imgSrc.full].join('/');
  if (imgCellCache?.key !== key) {
    const lin = sampleCellsLinear(imgSrc, areas, cols, rows, zoom);
    const shots = lin.filter(Boolean).length;
    // Only sample subcells if this resolution's method needs them. Keep the
    // extra work out of the shot-limit search and reuse it on palette edits.
    const source = imgSrc, fine = new Map();
    const sample = factor => {
      if (!fine.has(factor)) {
        const sub = sampleCellsLinear(source, areas, cols * factor, rows * factor, zoom);
        fine.set(factor, sub.map(v => v && rgbLinToOklab(v)));
      }
      return fine.get(factor);
    };
    const scale = Math.max(imgSrc.sw / cols, imgSrc.sh / rows) / zoom;
    imgCellCache = { key, cols, rows, lin, shots, droppedBg: areas !== imgSrc.full, sample, scale };
  }
  return imgCellCache;
}

// A thin line can vanish on an even grid and reappear on the next odd one.
// Count alpha coverage at every possible size, reusing the same scratch array.
// Opaque images need just a multiplication instead of a sampling pass.
function fitPhotoToBudget() {
  const budget = clamp(Math.floor(Number(imgEls.budget.value)), 1, 2400);
  const areas = photoIntegrals();
  const zoom = Number(imgEls.zoom.value) / 100 || 1;
  const opaque = areas.sums.at(-1) === imgSrc.sw * imgSrc.sh;
  const key = opaque ? 'full' : [zoom, imgPan.x, imgPan.y, imgEls.dropBg.checked].join('/');
  if (imgSrc.fit?.key !== key) {
    const { max } = imageGridDims();
    const counts = [];
    const scratch = opaque ? null : new Float64Array(61 * 41 * 4);
    for (let edge = 1; edge <= max; edge++) {
      const { cols, rows } = imageGridDims(edge);
      counts.push(opaque ? cols * rows : sampleCellsLinear(imgSrc, areas, cols, rows, zoom, scratch));
    }
    imgSrc.fit = { key, counts };
  }
  const { counts } = imgSrc.fit;
  let best = 0;
  counts.forEach((n, i) => {
    if (n <= budget && n >= counts[best]) best = i;
  });
  imgEls.detail.value = best + 1;
}

function computeImageResult() {
  const { cols, rows, lin, shots, droppedBg, sample, scale } = samplePhoto();
  const nColors = clamp(Number(imgEls.colors.value), 2, 12);
  const amount = clamp(Number(imgEls.vibrance.value), 0, 100) / 100;
  const lab = lin.map(v => v && rgbLinToOklab(v));
  if (!shots) return { cols, rows, cells: lin.slice(), palette: [], shots, droppedBg };
  const { reps, idx } = convertPhoto({
    lab, cols, rows, amount, nColors, sample, scale,
    gelatin: imgEls.gelatin.checked, dither: imgEls.dither.checked,
  });
  const repHex = reps.map(oklabToHex);
  const cells = idx.map(i => i < 0 ? null : repHex[i]);
  const names = new Map();
  const palette = [...new Set(cells.filter(Boolean))].map(hex => {
    const base = photoColorName(hex);
    const count = (names.get(base) || 0) + 1;
    names.set(base, count);
    return { hex, name: count === 1 ? base : base + ' ' + count };
  });
  return { cols, rows, palette, cells, shots, droppedBg };
}

function drawImagePreview(result) {
  const cvs = imgEls.preview;
  const cell = Math.floor(840 / Math.max(result.cols, result.rows));
  cvs.width = result.cols * cell;
  cvs.height = result.rows * cell;
  const ctx = cvs.getContext('2d');
  imgEls.compare.textContent = showOriginal ? 'Show dots' : 'Show original';
  if (showOriginal) {
    const { left, top, width, height } = photoCrop(imgSrc, Number(imgEls.zoom.value) / 100);
    ctx.drawImage(imgSrc.canvas, left, top, width, height, 0, 0, cvs.width, cvs.height);
  } else {
    ctx.lineWidth = Math.max(1, cell * 0.026);
    ctx.strokeStyle = 'rgba(100, 100, 120, 0.4)';
    result.cells.forEach((hex, i) => {
      if (!hex) return;
      const x = (i % result.cols + 0.5) * cell;
      const y = (Math.floor(i / result.cols) + 0.5) * cell;
      ctx.fillStyle = hex;
      ctx.beginPath();
      ctx.arc(x, y, cell * 0.46, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
  }

  const counts = new Map();
  for (const c of result.cells) if (c) counts.set(c, (counts.get(c) || 0) + 1);
  let boxes = 0;
  imgEls.palette.replaceChildren();
  for (const { hex, name } of result.palette) {
    const n = counts.get(hex);
    boxes += Math.ceil(n / state.yieldPerBox);
    const swatch = document.createElement('span');
    swatch.style.backgroundColor = hex;
    swatch.title = name + ' · ' + n;
    swatch.setAttribute('role', 'img');
    swatch.setAttribute('aria-label', swatch.title);
    imgEls.palette.append(swatch);
  }
  const { shots, cols, rows, palette } = result;
  const summary = `${shots} shot${shots === 1 ? '' : 's'} · ${palette.length} color${palette.length === 1 ? '' : 's'} · ${boxes} box${boxes === 1 ? '' : 'es'}`;
  imgEls.meta.textContent = shots ? summary : 'No dots visible. Try zooming in or changing the background setting.';
  cvs.setAttribute('aria-label', showOriginal ? 'Original photo at the current zoom' : `${cols} by ${rows} layout, ${summary}`);
}

let imgFit = true; // explicit grid-size changes replace the numeric shot limit
function refreshImagePreview() {
  imgRaf = 0;
  if (!imgImage) return;
  if (imgFit) fitPhotoToBudget();
  imgResult = computeImageResult();
  if (!imgFit) imgEls.budget.value = Math.max(1, imgResult.shots);
  drawImagePreview(imgResult);
  const canPan = Number(imgEls.zoom.value) > 100;
  imgEls.panHint.hidden = !canPan;
  imgEls.tip.hidden = canPan || Number(imgEls.budget.value) >= 400 || imgResult.shots === 0;
  imgEls.preview.tabIndex = canPan ? 0 : -1;
  imgEls.preview.classList.toggle('pannable', canPan);
  imgEls.detailReadout.textContent = `${imgResult.cols} × ${imgResult.rows}`;
  imgEls.detail.setAttribute('aria-valuetext', imgEls.detailReadout.textContent);
  imgEls.colorsReadout.textContent = imgEls.colors.value;
  imgEls.vibranceReadout.textContent = imgEls.vibrance.value + '%';
  imgEls.zoomReadout.textContent = imgEls.zoom.value + '%';
  imgEls.message.textContent = imgEls.dropBg.checked && !imgResult.droppedBg
    ? 'No solid background found. Transparent areas stay empty automatically.' : '';
  imgEls.apply.disabled = !imgResult.shots;
}

function scheduleImagePreview() {
  if (!imgRaf) imgRaf = requestAnimationFrame(refreshImagePreview);
}

function cancelPhotoWork() {
  if (imgRequest) URL.revokeObjectURL(imgRequest);
  if (imgRaf) cancelAnimationFrame(imgRaf);
  imgRequest = imgDrag = null;
  imgRaf = 0;
}

function loadImageFile(file) {
  if (!file) return;
  cancelPhotoWork();
  imgImage = imgSrc = imgCellCache = imgResult = null;
  imgEls.apply.disabled = true;
  imgEls.editor.hidden = true;
  imgEls.compare.hidden = true;
  showOriginal = false;
  imgEls.dropText.textContent = 'Choose a photo or drop it here';
  imgEls.file.value = ''; // allow re-selecting the same file
  if ((file.type && !file.type.startsWith('image/')) || !file.size) {
    imgEls.message.textContent = 'Please choose an image such as a JPEG, PNG or WebP.';
    return;
  }
  if (file.size > 30 * 1024 * 1024) {
    imgEls.message.textContent = 'That file is too large. Try a photo under 30 MB.';
    return;
  }
  imgEls.message.textContent = 'Preparing your preview…';
  const url = URL.createObjectURL(file);
  imgRequest = url;
  const img = new Image();
  img.onload = img.onerror = () => {
    // Ignore an old decode that finished after replacement or cancellation.
    if (imgRequest !== url) return;
    URL.revokeObjectURL(url);
    imgRequest = null;
    try {
      const { naturalWidth, naturalHeight } = img;
      if (!naturalWidth || !naturalHeight) throw new Error('No image data');
      imgSrc = buildImageSource(img);
      if (!imgSrc.full.maxAlpha) {
        imgEls.message.textContent = 'This image is fully transparent. Choose another photo.';
        return;
      }
      imgImage = { naturalWidth, naturalHeight };
      imgPan = { x: 0.5, y: 0.5 };
      imgEls.zoom.value = 100;
      imgEls.detail.max = imageGridDims().max;
      imgFit = true;
      refreshImagePreview();
      imgEls.dropText.textContent = 'Change photo';
      imgEls.editor.hidden = false;
      imgEls.compare.hidden = false;
    } catch {
      imgImage = imgSrc = imgCellCache = imgResult = null;
      imgEls.message.textContent = 'Couldn’t read that photo. Try saving it as a JPEG or PNG.';
    }
  };
  img.src = url;
}

function openImageModal() {
  showOriginal = false;
  showDialog(imgEls.overlay, imgEls.fromPhoto);
  if (imgImage) refreshImagePreview();
  else if (!imgRequest) {
    imgEls.message.textContent = 'A close-up with a simple background works best. Your photo stays on this device.';
    imgEls.file.focus({ preventScroll: true });
  }
}
function closeImageModal() {
  cancelPhotoWork();
  hideDialog(imgEls.overlay);
}

function applyImageToGrid() {
  // Keyboard users can apply between two animation frames.
  if (imgRaf) {
    cancelAnimationFrame(imgRaf);
    refreshImagePreview();
  }
  if (!imgResult?.shots) return;
  // Stash current state for one-level undo.
  imgSnapshot = {
    cols: state.cols,
    rows: state.rows,
    shape: state.shape,
    selected: state.selected,
    palette: state.palette.map((c) => ({ ...c })),
    cells: state.cells.slice(),
  };
  resetEditorHistory();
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
  resetEditorHistory();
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
  imgEls.fromPhoto.focus({ preventScroll: true });
}

// --- Pointer painting ---
// Pointer capture also works on touchscreens, where pointerover may never
// fire. Map the full square around a dot so small gaps never swallow taps.
function indexFromEvent(e, rect) {
  const col = Math.floor((e.clientX - rect.left) / rect.width * state.cols);
  const row = Math.floor((e.clientY - rect.top) / rect.height * state.rows);
  if (col < 0 || col >= state.cols || row < 0 || row >= state.rows) return -1;
  return row * state.cols + col;
}

function paintLine(start, end, value) {
  if (end < 0) return;
  if (start < 0 || start === end) return applyPaint(end, value);
  const x = start % state.cols, y = Math.floor(start / state.cols);
  const dx = end % state.cols - x, dy = Math.floor(end / state.cols) - y;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  for (let s = 1; s <= steps; s++) {
    const col = x + Math.round(dx * s / steps);
    const row = y + Math.round(dy * s / steps);
    applyPaint(row * state.cols + col, value);
  }
}

function setZoom(on) {
  editor.board.classList.toggle('zoomed', on);
  editor.zoom.setAttribute('aria-pressed', on);
  editor.zoom.textContent = on ? 'Fit grid' : 'Zoom in';
  const touch = window.matchMedia?.('(pointer: coarse)').matches;
  document.getElementById('paintTip').textContent = touch
    ? (on ? 'Tap to paint. Swipe to move around.' : 'Tap or drag to paint. Select the eraser to clear dots.')
    : (on ? 'Drag to paint. Scroll to move around.' : 'Drag to paint. Right-click to erase.');
}

els.grid.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary || state.painting || (e.button !== 0 && e.button !== 2)) return;
  const rect = els.grid.getBoundingClientRect();
  const i = indexFromEvent(e, rect);
  if (i < 0) return;
  const tapOnly = e.pointerType === 'touch' && editor.board.classList.contains('zoomed');
  if (!tapOnly) e.preventDefault();
  els.grid.focus({ preventScroll: true });
  els.grid.setPointerCapture(e.pointerId);
  setCursor(i);
  const value = e.button === 2 || state.selected === ERASER ? EMPTY : state.selected;
  state.painting = { id: e.pointerId, value, last: i, rect, tapOnly };
  if (!tapOnly) applyPaint(i, value);
});

els.grid.addEventListener('pointermove', (e) => {
  const stroke = state.painting;
  if (stroke.id !== e.pointerId || stroke.tapOnly) return;
  const i = indexFromEvent(e, stroke.rect);
  if (stroke.last === i) return;
  paintLine(stroke.last, i, stroke.value);
  stroke.last = i;
});

function endStroke(e) {
  const stroke = state.painting;
  if (stroke.id !== e.pointerId) return;
  if (e.type === 'pointerup') {
    const i = indexFromEvent(e, stroke.rect);
    if (!stroke.tapOnly || i === stroke.last) paintLine(stroke.last, i, stroke.value);
    if (i >= 0) setCursor(i);
  }
  state.painting = false;
}
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  els.grid.addEventListener(event, endStroke);
}
window.addEventListener('blur', () => { state.painting = false; });
els.grid.addEventListener('contextmenu', (e) => e.preventDefault());
els.grid.addEventListener('keydown', e => {
  if (state.painting || e.altKey || e.ctrlKey || e.metaKey) return;
  const col = cursor % state.cols;
  let next = cursor;
  switch (e.key) {
    case 'ArrowRight': if (col < state.cols - 1) next++; break;
    case 'ArrowLeft': if (col > 0) next--; break;
    case 'ArrowUp': if (cursor >= state.cols) next -= state.cols; break;
    case 'ArrowDown': if (cursor + state.cols < state.cells.length) next += state.cols; break;
    case 'Home': next -= col; break;
    case 'End': next += state.cols - 1 - col; break;
    case 'Enter':
    case ' ': applyPaint(cursor, state.selected === ERASER ? EMPTY : state.selected); break;
    case 'Delete':
    case 'Backspace': applyPaint(cursor, EMPTY); break;
    default: return;
  }
  e.preventDefault();
  setCursor(next);
  gridCells[next].scrollIntoView({ block: 'nearest', inline: 'nearest' });
});
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented ||
      e.target.closest('input, textarea, select, [contenteditable], [role="dialog"]') ||
      document.querySelector('.modal-overlay:not([hidden]), dialog[open]')) return;
  const key = e.key.toLowerCase();
  if (key !== 'z' && key !== 'y') return;
  e.preventDefault();
  restoreEdit(key === 'y' || e.shiftKey);
});

// Use the image from an explicit paste only. Don't read the clipboard on load
// or intercept text input, other dialogs, or the separate submission form.
document.addEventListener('paste', e => {
  if (e.defaultPrevented || !e.clipboardData || (currentDialog && currentDialog.overlay !== imgEls.overlay)) return;
  if (e.target !== document.body && !e.target.closest?.('.layout, .topbar, #imageOverlay')) return;
  if (e.target.closest('textarea, [contenteditable], input:not([type=file])')) return;
  const file = [...e.clipboardData.files].find(f => f.type.startsWith('image/'));
  if (!file) return;
  e.preventDefault();
  if (imgEls.overlay.hidden) openImageModal();
  loadImageFile(file);
});

// File drops on the workspace or photo button share the same local preview.
for (const zone of [editor.board, document.getElementById('photoStart')]) {
  zone.addEventListener('dragover', e => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    zone.classList.add('dragover');
  });
  zone.addEventListener('dragleave', e => {
    if (!zone.contains(e.relatedTarget)) zone.classList.remove('dragover');
  });
  zone.addEventListener('drop', e => {
    e.preventDefault();
    zone.classList.remove('dragover');
    if (!e.dataTransfer.files.length) return;
    openImageModal();
    loadImageFile(e.dataTransfer.files[0]);
  });
}

// --- Wire up controls ---
document.getElementById('gridSize').addEventListener('submit', e => {
  e.preventDefault();
  resizeGrid();
});
for (const name of ['cocktail', 'flag']) {
  document.getElementById(name + 'Preset').addEventListener('click', () => {
    startEdit();
    loadExample(name);
  });
}
editor.zoom.addEventListener('click', () => setZoom(!editor.board.classList.contains('zoomed')));
editor.undo.addEventListener('click', () => restoreEdit());
editor.redo.addEventListener('click', () => restoreEdit(true));
editor.name.addEventListener('change', () => renameColor(editor.name.value));
editor.name.addEventListener('keydown', e => {
  if (e.key === 'Enter') editor.name.blur();
});
editor.replace.addEventListener('change', () => replaceColor(editor.replace.value));
editor.remove.addEventListener('click', () => removeColor(state.selected));
els.clearGrid.addEventListener('click', clearGrid);
els.strength.addEventListener('input', () => {
  state.strength = parseFloat(els.strength.value);
  updateLiquor();
});
els.yield.addEventListener('input', () => {
  if (els.yield.value && els.yield.validity.valid) {
    state.yieldPerBox = els.yield.valueAsNumber;
    updateLiquor();
  }
});
els.yield.addEventListener('change', () => {
  state.yieldPerBox = els.yield.value === '' ? state.yieldPerBox
    : clamp(Math.round(els.yield.valueAsNumber), 8, 24);
  els.yield.value = state.yieldPerBox;
  updateLiquor();
});
els.addColor.addEventListener('click', () => els.colorInput.click());
// A native picker emits many input events as the user drags. Add only the final color.
els.colorInput.addEventListener('change', (e) => addColor(e.target.value));
els.exportPng.addEventListener('click', exportPng);

// Instructions modal
els.openInstructions.addEventListener('click', openModal);
document.getElementById('printRecipe').addEventListener('click', () => window.print());
// Browser print shortcuts should produce the same plan as the recipe button.
window.addEventListener('beforeprint', () => {
  if (els.modalOverlay.hidden && state.tallyRows.length) {
    renderRecipe();
    els.modalOverlay.hidden = false;
  }
});
window.addEventListener('afterprint', () => {
  if (currentDialog?.overlay !== els.modalOverlay) els.modalOverlay.hidden = true;
});
els.closeInstructions.addEventListener('click', closeModal);
els.modalOverlay.addEventListener('click', (e) => {
  if (e.target === els.modalOverlay) closeModal();
});
window.addEventListener('keydown', (e) => {
  if (!currentDialog) return;
  const { overlay } = currentDialog;
  if (e.key === 'Escape') {
    e.preventDefault();
    overlay.querySelector('.modal-close').click();
  } else if (e.key === 'Tab') {
    const focusable = [...overlay.querySelectorAll('button, input, textarea, a[href], [tabindex]')]
      .filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
    const first = focusable[0], last = focusable.at(-1);
    if (document.activeElement === (e.shiftKey ? first : last) || !overlay.contains(document.activeElement)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  }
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
imgEls.file.addEventListener('change', (e) => loadImageFile(e.target.files[0]));
imgEls.compare.addEventListener('click', () => {
  showOriginal = !showOriginal;
  if (imgResult) drawImagePreview(imgResult);
});
// Show the effect of changes immediately. Zoom and pan work in both views.
imgEls.editor.addEventListener('input', (event) => {
  if (event.target !== imgEls.zoom) showOriginal = false;
});
imgEls.budget.addEventListener('input', () => {
  if (!imgEls.budget.value || !imgEls.budget.validity.valid) return;
  imgFit = true;
  scheduleImagePreview();
});
imgEls.budget.addEventListener('change', () => {
  imgEls.budget.value = imgEls.budget.value === '' ? 150 : clamp(Math.floor(Number(imgEls.budget.value)), 1, 2400);
  imgFit = true;
  scheduleImagePreview();
});
imgEls.detail.addEventListener('input', () => {
  imgFit = false;
  scheduleImagePreview();
});
imgEls.colors.addEventListener('input', scheduleImagePreview);
imgEls.vibrance.addEventListener('input', scheduleImagePreview);
imgEls.dither.addEventListener('change', scheduleImagePreview);
imgEls.dropBg.addEventListener('change', scheduleImagePreview);
imgEls.gelatin.addEventListener('change', scheduleImagePreview);
imgEls.zoom.addEventListener('input', () => {
  if (Number(imgEls.zoom.value) === 100) imgPan = { x: 0.5, y: 0.5 };
  scheduleImagePreview();
});
imgEls.preview.addEventListener('pointerdown', e => {
  const travel = Number(imgEls.zoom.value) / 100 - 1;
  if (!travel || !e.isPrimary || e.button !== 0) return;
  const { width, height } = imgEls.preview.getBoundingClientRect();
  imgDrag = { id: e.pointerId, pan: imgPan, x: e.clientX, y: e.clientY,
    width: width * travel, height: height * travel };
  imgEls.preview.setPointerCapture(e.pointerId);
});
imgEls.preview.addEventListener('pointermove', e => {
  if (!imgDrag || e.pointerId !== imgDrag.id) return;
  imgPan = {
    x: clamp(imgDrag.pan.x + (imgDrag.x - e.clientX) / imgDrag.width, 0, 1),
    y: clamp(imgDrag.pan.y + (imgDrag.y - e.clientY) / imgDrag.height, 0, 1)
  };
  scheduleImagePreview();
});
imgEls.preview.addEventListener('lostpointercapture', () => { imgDrag = null; });
imgEls.preview.addEventListener('keydown', e => {
  const move = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
  if (!move || imgEls.panHint.hidden) return;
  e.preventDefault();
  imgPan.x = clamp(imgPan.x + move[0] * 0.1, 0, 1);
  imgPan.y = clamp(imgPan.y + move[1] * 0.1, 0, 1);
  scheduleImagePreview();
});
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
loadExample('cocktail');
