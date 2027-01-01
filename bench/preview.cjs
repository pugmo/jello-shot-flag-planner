// Build a portable, offline viewer of the exact evaluation cases.
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { cases, measure, render, sizes } = require('./grade.cjs');
const { scenes } = require('./scenes.cjs');

const photos = scenes('test').map(({name, width, height, rgba}) =>
  ({name, width, height, pixels: Buffer.from(rgba).toString('base64'), grids: []}));

for (const band of Object.keys(sizes)) {
  for (const input of cases(band, 'test')) {
    const {name, cols, rows, nColors, gelatin, dither, amount} = input;
    function result(method) {
      const cells = render(input, method);
      const palette = [...new Set(cells)];
      const dots = cells.map(c => palette.indexOf(c).toString(16)).join('');
      return {palette, dots, loss: measure([input], method).mean.loss};
    }
    photos.find(p => p.name === name).grids.push({
      cols, rows, nColors, gelatin, dither, amount,
      before: result('classic'), after: result('auto'),
    });
  }
}

const worst = photos.flatMap((p, photo) => p.grids.map((g, grid) => ({
  photo, grid, ratio: g.after.loss / g.before.loss,
}))).reduce((a, b) => a.ratio > b.ratio ? a : b);

const viewer = `<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Photo to tray · Comparison</title>
<style>
*{box-sizing:border-box}
body{margin:0 auto;padding:4vw;max-width:1380px;color:#301f29;background:#fbf8f3;font:16px/1.5 system-ui,sans-serif}
h1{font-size:clamp(28px,4vw,48px);line-height:1.1;margin:.3em 0;letter-spacing:-.04em}
strong{color:#a2194e}p{color:#705f68;margin:0 0 1.5em}
nav,figure,footer{display:flex;align-items:center;gap:1em;flex-wrap:wrap}
nav{padding:1em 0;border-block:1px solid #e1d6d1;margin:1.6em 0}
select{font:inherit;padding:.45em;border-radius:.45em;border:1px solid #b7aaa5;color:inherit;background:white}
input{accent-color:#a2194e;width:18px;height:18px;vertical-align:middle}
main{display:grid;gap:1.4vw;grid-template-columns:repeat(3,minmax(0,1fr))}
figure{margin:0;display:block}figcaption{font-weight:650;margin-bottom:.7em}
section{display:grid;place-items:center;aspect-ratio:1.12;background:white;border:1px solid #e8dfda;border-radius:12px;padding:4%}
canvas{width:100%;height:100%;object-fit:contain;min-width:0;min-height:0}
output{display:block;margin:.6em 0;font-variant-numeric:tabular-nums}footer{margin:1.4em 0 .5em;justify-content:space-between}
button{background:#a2194e;color:white;font:inherit;border:none;padding:.5em .9em;border-radius:9px;cursor:pointer}
@media(max-width:760px){main{grid-template-columns:1fr 1fr}figure:first-child{grid-column:span 2;width:50%;justify-self:center}
nav{gap:.7em}body{font-size:14px}section{padding:2%}}
</style>
<strong>JELLO SHOT PLANNER &nbsp; / &nbsp; PHOTO TESTS</strong>
<h1>How the dots changed</h1>
<p>Compare the original converter and the tuned version at the same size, color limit and vibrance.</p>
<nav>
<label>Scene <select id="scene"></select></label>
<label>Grid <select id="size"></select></label>
<label>Settings <select id="mode"></select></label>
<label><input id="pixels" type="checkbox"> Square pixels</label>
</nav>
<main>
<figure><figcaption>Source</figcaption><section><canvas id="photo"></canvas></section><output id="info"></output></figure>
<figure><figcaption>Previous</figcaption><section><canvas id="before"></canvas></section><output id="old"></output></figure>
<figure><figcaption><strong>New</strong></figcaption><section><canvas id="after"></canvas></section><output id="current"></output></figure>
</main>
<footer><strong id="delta" aria-live="polite"></strong><button id="exception">${worst.ratio > 1 ? 'Show largest error increase' : 'Show smallest gain'}</button></footer>
<p>Lower error means a closer match in color, local averages, structure and edges. This is a software score. Try stepping back to see which tray you recognize more easily.</p>
<script>
const photos = ${JSON.stringify(photos)};
const get = id => document.getElementById(id);
const scene = get('scene'), size = get('size'), mode = get('mode');
const labels = ['Portrait', 'Glacier', 'Chelsea the cat', 'Deep field', 'Clock', 'Mountains', 'Rings'];
photos.forEach((p,i) => scene.add(new Option(labels[i], i)));
function setScene() {
  const p = photos[scene.value], old = size.selectedIndex;
  size.replaceChildren();
  p.grids.forEach(({cols,rows},i) => { if (!(i%2)) size.add(new Option(cols+' × '+rows,i)); });
  size.selectedIndex = old < 0 ? 5 : Math.min(old, size.length - 1);
  const canvas = get('photo');
  canvas.width = p.width;
  canvas.height = p.height;
  const bytes = Uint8ClampedArray.from(atob(p.pixels), c => c.charCodeAt(0));
  canvas.getContext('2d').putImageData(new ImageData(bytes,p.width,p.height),0,0);
  canvas.ariaLabel = labels[scene.value];
  setSize();
}
function setSize() {
  const old = mode.selectedIndex;
  mode.replaceChildren();
  photos[scene.value].grids.slice(+size.value,+size.value+2).forEach((g,i) => {
    const style = g.gelatin ? 'gelatin colors' : g.dither ? 'colors, dithered' : 'colors';
    mode.add(new Option(g.nColors+' '+style+' · '+g.amount*100+'%',i));
  });
  mode.selectedIndex = Math.max(0,old);
  draw();
}
function draw() {
  const g = photos[scene.value].grids[+size.value + +mode.value];
  const {cols,rows,before,after} = g;
  function dots(id, result, label) {
    const canvas = get(id), ctx = canvas.getContext('2d');
    canvas.width = cols * 24;
    canvas.height = rows * 24;
    let count = 0;
    for(let i=0; i<result.dots.length; i++) {
      const color = result.palette[parseInt(result.dots[i],16)];
      if (!color) continue;
      count++;
      const x = i%cols*24, y = Math.floor(i/cols)*24;
      ctx.fillStyle = color;
      if (get('pixels').checked) ctx.fillRect(x,y,24,24);
      else { ctx.beginPath(); ctx.arc(x+12,y+12,11,0,2*Math.PI); ctx.fill(); }
    }
    canvas.ariaLabel = labels[scene.value]+' '+id+', '+cols+' by '+rows;
    get('info').textContent = count+' shots · '+g.amount*100+'% vibrance';
    get(label).textContent = result.palette.filter(Boolean).length+' colors · '+result.loss.toFixed(4)+' error';
  }
  dots('before',before,'old');
  dots('after',after,'current');
  const change = 100*(after.loss/before.loss-1);
  get('delta').textContent = Math.abs(change).toFixed(1)+'% '+(change>0?'higher':'lower')+' error on this grid';
}
scene.onchange = setScene;
size.onchange = setSize;
mode.onchange = get('pixels').onchange = draw;
get('exception').onclick = () => {
  scene.value = ${worst.photo};
  setScene();
  size.selectedIndex = ${Math.floor(worst.grid / 2)};
  setSize();
  mode.selectedIndex = ${worst.grid % 2};
  draw();
};
scene.value = 2;
setScene();
</script></html>`;
const dir = join(__dirname, '..', '.qa');
mkdirSync(dir, {recursive: true});
const file = join(dir, 'photo-comparison.html');
writeFileSync(file, viewer);
console.log(file);
