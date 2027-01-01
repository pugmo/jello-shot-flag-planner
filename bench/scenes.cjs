const { readFileSync } = require('node:fs');
const { gunzipSync } = require('node:zlib');
const { join } = require('node:path');

// Small P6 thumbnails allow offline runs with only Node's standard library.
function photo(name) {
  const bytes = gunzipSync(readFileSync(join(__dirname, 'photos', name + '.ppm.gz')));
  const [header, w, h] = /^P6\n(\d+) (\d+)\n255\n/.exec(bytes.toString('ascii', 0, 32));
  const width = +w, height = +h;
  if (bytes.length !== header.length + width * height * 3) throw Error(name);
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let i = 0, j = header.length; i < rgba.length; i += 4, j += 3) {
    rgba[i] = bytes[j];
    rgba[i + 1] = bytes[j + 1];
    rgba[i + 2] = bytes[j + 2];
  }
  return { name, width, height, rgba };
}

function draw(name, paint) {
  const width = 180, height = 120;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const rgb = paint(x, y);
      if (rgb) rgba.set([...rgb, 255], (y * width + x) * 4);
    }
  }
  return { name, width, height, rgba };
}

function scenes(split) {
  if (split === 'train') return [
    ...['astronaut', 'coffee', 'macaw', 'camera', 'rocket'].map(photo),
    draw('badge', (x, y) => {
      if (Math.hypot(x - 90, y - 60) > 58) return null;
      if (Math.abs(x - 90) < 6 || (Math.abs(x - 90) < 35 && Math.abs(y - 34) < 5)) return [25, 26, 63];
      return y < 86 ? [255, 178, 70] : [221, 43, 44];
    }),
    draw('face', (x, y) => {
      const r = Math.hypot(x - 91, y - 59);
      if (r > 56) return [40 + y * 0.4, 87 + y * 0.5, 110 + x * 0.5];
      if (Math.hypot(Math.abs(x - 91) - 23, y - 46) < 5) return [21, 12, 29];
      if (y > 68 && Math.abs(Math.hypot(x - 91, y - 55) - 30) < 2.5) return [143, 21, 27];
      return [255 - r / 3, 201 - r, 142 - r * 1.3];
    }),
  ];
  if (split === 'test') return [
    ...['portrait', 'glacier', 'chelsea', 'hubble_deep_field', 'clock_motion'].map(photo),
    draw('mountains', (x, y) => {
      if (y > 46 + Math.abs(x - 124) * 0.8) return [26, 57 + y / 4, 77];
      if (y > 84 - 14 * Math.sin(x / 25)) return [38, 61, 60 + x / 4];
      if (Math.hypot(x - 49, y - 42) < 13) return [255, 249, 171];
      return [150 + y, 62 + x / 5 + y, 142 + y / 2];
    }),
    draw('rings', (x, y) => {
      const r = Math.hypot(Math.abs(x - 90) - 31, y - 60);
      if (r > 49) return null;
      return r < 12 ? [0, 42, 54] : r < 24 ? [236, 245, 252] : r < 31 ? [0, 137, 168] : [241, 90, 100];
    }),
  ];
  throw Error('Unknown split');
}

module.exports = { scenes };
