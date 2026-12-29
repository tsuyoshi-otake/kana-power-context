import { normalize } from '../web/image.js';

// A second look at uncertain cells. Move the stroke thickness towards the
// training range and gently undo stretching along the writing axis. The
// page coordinates and segmentation never depend on the resampled image.
export function strokeView(big, width) {
  let left = 64,
    right = 0,
    top = 64,
    bot = 0;
  const src = big.slice();
  const op = width > 3.5 ? Math.min : Math.max;
  const pct =
    width > 3.5 ? Math.min(0.97, (width - 3.5) * 0.6) : Math.min(0.9, (3.5 - width) * 0.58);
  for (let y = 1; y < 63; y++)
    for (let x = 1; x < 63; x++) {
      const i = y * 64 + x,
        v = big[i];
      if (v > 118) {
        left = Math.min(left, x);
        right = Math.max(x, right);
        top = Math.min(top, y);
        bot = Math.max(bot, y);
      }
      src[i] = Math.round(v + pct * (op(v, big[i - 1], big[i + 1], big[i - 64], big[i + 64]) - v));
    }
  if (right < left) return null;
  const mask = new Uint8Array(80 * 80);
  const r = Math.max(0.83, Math.min(1.2, Math.sqrt((right - left + 1) / (bot - top + 1))));
  for (let i = 8; i < 71; i++) {
    for (let j = 1; j < 79; j++) {
      const u = (j - 39.5) * r + 31.5;
      if (u < 0 || u >= 63) continue;
      const k = (i - 8) * 64 + Math.floor(u),
        dx = u % 1;
      const f = src[k] * (1 - dx) + src[k + 1] * dx;
      if (f >= 64) mask[i * 80 + j] = Math.round(f);
    }
  }
  return normalize(mask, 80, 80);
}
