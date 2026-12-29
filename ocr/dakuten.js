import { normalize } from '../web/image.js';

// Work on the 64 px normalized crop, so the search and queue are bounded
// independently of the resolution of an A4 scan. Never mutate the source.
function components(mask) {
  const parts = [];
  for (let index = 0; index < mask.length; index++) {
    if (!mask[index]) continue;
    const pixels = [index];
    mask[index] = 0;
    let x = 64,
      y = 64,
      r = 0,
      b = 0;
    for (let i = 0; i < pixels.length; i++) {
      const v = pixels[i],
        col = v % 64,
        row = v >> 6;
      x = Math.min(x, col);
      y = Math.min(y, row);
      r = Math.max(r, col + 1);
      b = Math.max(b, row + 1);
      for (let j = Math.max(row - 1, 0); j <= Math.min(row + 1, 63); j++)
        for (let k = Math.max(col - 1, 0); k <= Math.min(col + 1, 63); k++) {
          const p = j * 64 + k;
          if (mask[p]) {
            pixels.push(p);
            mask[p] = 0;
          }
        }
    }
    if (pixels.length >= 3) parts.push({ x, y, r, b, pixels, w: r - x, h: b - y });
    if (parts.length > 12) return [];
  }
  return parts;
}

// In bold print, the first accent sometimes touches a horizontal
// crossbar. Look just above that bar for a second, similarly sized mark.
// Reject a ring and never cut within the main body of the letter.
function nearCrossbar(parts, dot) {
  if (dot.x < 40 || dot.b > 22) return;
  const mask = new Uint8Array(4096);
  for (const c of parts) if (c !== dot) for (const p of c.pixels) mask[p] = 255;
  for (let y = dot.b - 1; y <= dot.b + 5; y++) {
    let span = 0;
    for (let x = 4; x < dot.x; x++) if (mask[y * 64 + x]) span++;
    if (span < 26) continue;
    const strokes = components(mask.slice(0, y * 64));
    if (strokes.length !== 1) return;
    const a = strokes[0];
    if (
      a.x < 28 ||
      a.r > dot.r ||
      a.w > dot.w * 1.6 ||
      a.h < dot.h * 0.55 ||
      a.h > dot.h * 1.6 ||
      a.x >= dot.x - 3 ||
      dot.x - a.x > 18 ||
      a.b < y - 1
    )
      return;
    for (const p of a.pixels) mask[p] = 0;
    const base = normalize(mask, 64, 64);
    if (base) return { base, legs: false };
  }
}

// Look for two short, detached strokes at the upper right. A ring or a
// single dot is not dakuten. Both marks have to be above the main body.
export function voicedBase(big) {
  const mask = Uint8Array.from(big, (v) => (v >= 84 ? 255 : 0));
  const parts = components(mask);
  const pair = parts
    .filter(
      (c) => c.x >= 29 && c.y <= 23 && c.b <= 32 && c.w <= 17 && c.h <= 22 && c.h >= 3 && c.w >= 2,
    )
    .sort((a, b) => a.x - b.x);
  if (pair.length === 1) return nearCrossbar(parts, pair[0]);
  if (pair.length !== 2) return;
  const [a, b] = pair;
  if (
    b.x - a.x < 4 ||
    b.x - a.x > 18 ||
    Math.abs(a.y - b.y) > 12 ||
    a.y + 5 < b.y ||
    Math.min(a.h, b.h) < 0.4 * Math.max(a.h, b.h)
  )
    return;
  const body = parts.filter((c) => c !== a && c !== b).sort((a, b) => a.x - b.x);
  if (!body.length || body[0].x >= 24 || !body.some((c) => c.b >= 44)) return;
  for (const c of body) for (const p of c.pixels) mask[p] = 255;
  const base = normalize(mask, 64, 64);
  if (!base) return;
  // Two tall, separated legs of a base may have been cut at the gap.
  const [l, r] = body;
  const legs =
    body.length === 2 &&
    l.h >= 24 &&
    r.h >= 24 &&
    l.r + 4 < r.x &&
    Math.abs(l.y - r.y) <= 12 &&
    Math.abs(l.b - r.b) <= 13;
  return { base, legs };
}

// A detached handakuten above two legs can turn one kana into two boxes.
// Require a hole enclosed by ink on both axes, so dots and solid dashes
// cannot trigger a join. This is distinct from the two dakuten strokes.
export function splitRing(big) {
  const parts = components(Uint8Array.from(big, (v) => (v >= 84 ? 255 : 0)));
  if (parts.length !== 3) return false;
  const [left, right, ring] = parts.sort((a, b) => a.x - b.x);
  if (
    left.h < 24 ||
    right.h < 24 ||
    left.r + 4 >= right.x ||
    Math.abs(left.y - right.y) > 12 ||
    Math.abs(left.b - right.b) > 13 ||
    ring.x < 36 ||
    ring.b > 28 ||
    ring.y >= right.y ||
    ring.w < 6 ||
    ring.w > 18 ||
    ring.h < 6 ||
    ring.h > 18 ||
    Math.min(ring.w, ring.h) < 0.7 * Math.max(ring.w, ring.h)
  )
    return false;
  const x = (ring.x + ring.r) >> 1,
    y = (ring.y + ring.b) >> 1;
  if (big[64 * y + x] >= 84) return false;
  const ink = new Set(ring.pixels);
  const crosses = (dx, dy) => {
    for (let n = 1; n <= 9; n++) if (ink.has((y + n * dy) * 64 + x + n * dx)) return true;
    return false;
  };
  return crosses(-1, 0) && crosses(1, 0) && crosses(0, -1) && crosses(0, 1);
}
