import { readFrames } from './hand-ctc.js';
import { peaks } from './hand-consensus.js';
const views = [
  [21.75, 1.25, 0],
  [19.5, 1.5, 2],
  [24, 1.11, 1],
];

// Keep the glyphs upright. Lay them out horizontally in the same reading
// order and project each predicted centre back onto the vertical axis.
export function upright(line, cells) {
  const side = cells.map((b) => Math.max(b.width, b.height)).sort((a, b) => a - b)[
    Math.floor(cells.length * 0.7)
  ];
  if (!side || side < 6 || line.w * line.h > 6500000) return null;
  const tiles = [];
  let w = 0,
    h = Math.ceil(side * 1.5);
  for (const b of cells) {
    const length = Math.max(b.width, Math.ceil(side * 0.62));
    const x = w + Math.floor((length - b.width) / 2);
    tiles.push({ x, width: b.width, height: b.height, start: w, mid: x + b.width / 2 });
    h = Math.max(h, b.height);
    w += length + Math.max(1, Math.round(0.15 * side));
  }
  if (w * h > 6500000) return null;
  const ink = new Uint8Array(w * h);
  for (const [i, t] of tiles.entries()) {
    const b = cells[i];
    t.y = Math.floor((h - b.height) / 2);
    for (let y = 0; y < b.height; y++) {
      const a = (b.y + y) * line.w + b.x;
      ink.set(line.ink.subarray(a, a + b.width), (t.y + y) * w + t.x);
    }
  }
  return { sheet: { ink, w, h, vertical: false }, tiles, side };
}
export function evidence(line, cells, net) {
  const cnn = { sequence: net.adapted };
  if (!line.vertical) return peaks(readFrames(line, cells, cnn, views));
  const v = upright(line, cells);
  if (!v) return [];
  const { sheet, tiles, side } = v;
  const ps = peaks(readFrames(sheet, tiles, cnn, views));
  let i = 0;
  for (const p of ps) {
    while (i + 1 < tiles.length && p.mid > (tiles[i].mid + tiles[i + 1].mid) / 2) i++;
    const b = cells[i],
      t = tiles[i];
    const stretch = b.height / Math.max(1, t.width);
    p.mid = b.y + b.height * 0.5 + (p.mid - t.mid) * stretch;
    p.width = Math.max(0.1 * side, Math.min(b.height * 1.5, p.width * stretch));
    p.side = side;
  }
  return ps;
}
