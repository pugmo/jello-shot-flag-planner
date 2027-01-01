// The form encodes a small JPEG on a canvas. Verify its container server-side
// too, and drop application metadata, embedded thumbnails and comments before
// sending the same bytes to the reviewer and the moderated gallery.
export function trayPhoto(bytes) {
  if (bytes.length < 128 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const output = new Uint8Array(bytes.length);
  const word = p => (bytes[p] << 8) | bytes[p + 1];
  let at = 2, size = 0, frame = false, scans = 0;
  function copy(start, end) {
    output.set(bytes.subarray(start, end), size);
    size += end - start;
  }
  copy(0, 2);
  while (at < bytes.length) {
    if (bytes[at++] !== 0xff) return null;
    while (bytes[at] === 0xff) at++;
    const marker = bytes[at++], start = at - 2;
    if (marker === 0xd9) {
      if (!scans || at !== bytes.length) return null;
      copy(start, at);
      return output.slice(0, size);
    }
    const length = word(at), end = at + length;
    if (length < 2 || end > bytes.length) return null;
    if (marker === 0xc0 || marker === 0xc2) {
      const height = word(at + 3), width = word(at + 5), components = bytes[at + 7];
      if (frame || !width || !height || Math.max(width, height) > 1440 ||
          bytes[at + 2] !== 8 || ![1, 3].includes(components) || length !== 8 + 3 * components) return null;
      frame = true;
    } else if (marker === 0xda) {
      if (!frame || length < 8 || ++scans > 32) return null;
    } else if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) {
      // Preserve the standard JFIF header if there is no embedded thumbnail.
      if (marker !== 0xe0 || length !== 16 || word(at + 2) !== 0x4a46 ||
          word(at + 4) !== 0x4946 || bytes[at + 6] || word(at + 14)) {
        at = end;
        continue;
      }
    } else if (![0xc4, 0xdb, 0xdd].includes(marker)) return null;
    at = end;
    if (marker === 0xda) {
      while (at < bytes.length) {
        if (bytes[at] !== 0xff) { at++; continue; }
        const next = bytes[at + 1];
        if (next !== 0 && !(next >= 0xd0 && next <= 0xd7)) break;
        at += 2;
      }
      if (at === end) return null;
    }
    copy(start, at);
  }
  return null;
}
