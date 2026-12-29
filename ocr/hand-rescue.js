import { paperResiduals } from './contrast.js';
import { handInk } from './hand-lines-ink.js';
import { groupHandLines } from './hand-lines.js';

// Estimate contrast from areas with one-sided ink. Woven fabric and wood
// grain have both bright and dark tails around the local mean.
export function rescueLines(rgba, w, h) {
  const { residuals: r, pivot } = paperResiduals(rgba, w, h);
  const size = Math.max(16, Math.round(Math.max(w, h) / 30));
  const cols = Math.ceil(w / size);
  const tiles = [];
  let balance = 0;
  // Weight the middle of the page more strongly to discount desk edges.
  for (let y = 0; y < h; y += size)
    for (let x = 0; x < w; x += size) {
      const end = Math.min(x + size, w),
        bot = Math.min(y + size, h);
      const a = new Int32Array(Math.ceil((end - x) / 2) * Math.ceil((bot - y) / 2));
      let n = 0;
      for (let j = y; j < bot; j += 2) for (let i = x; i < end; i += 2) a[n++] = r[j * w + i];
      a.sort();
      const k = Math.floor(n * 0.018);
      const d = -a[k],
        l = a[n - 1 - k],
        peak = Math.max(d, l),
        other = Math.max(0, Math.min(d, l));
      const sign = d > l ? -1 : l > d ? 1 : 0;
      const confidence = peak > 0 ? 1 - other / peak : 0;
      const cx = (x + end) / w - 1,
        cy = (y + bot) / h - 1;
      const weight = Math.max(0.025, 1 - cx * cx - cy * cy);
      if (confidence > 0.4) balance += sign * weight * confidence ** 3 * (peak / Math.abs(pivot));
      tiles.push({ x, y, end, bot, sign, confidence, peak, weight });
    }
  const sign = Math.sign(balance || pivot);
  const anchors = tiles
    .filter((t) => t.sign === sign && t.confidence > 0.42 && t.weight > 0.29)
    .map((t) => t.peak)
    .sort((a, b) => a - b);
  if (!anchors.length) return { vertical: false, lines: [], foreground: 0 };
  const reference = anchors[Math.floor(anchors.length * 0.75)];
  const mask = new Uint8Array(w * h);
  for (let k = 0; k < tiles.length; k++) {
    const { x, y, end, bot, weight, confidence, peak, sign: s } = tiles[k];
    if (s !== sign || confidence < 0.23) continue;
    // Require corroborating evidence from the adjacent tiles.
    let support = 0;
    for (let j = k - cols; j <= k + cols; j += cols) {
      for (let v = j - 1; v <= j + 1; v++) {
        const t = tiles[v];
        if (
          t &&
          Math.abs(t.x - x) <= size &&
          t.sign === sign &&
          t.confidence > 0.47 &&
          t.peak * 10 > reference * 4 &&
          t.peak * 10 < reference * 24
        )
          support++;
      }
    }
    if (support < 2 || (weight < 0.1 && support < 4)) continue;
    const cut = Math.max(reference * 39, peak * 40);
    for (let j = y; j < bot; j++)
      for (let i = x; i < end; i++) {
        const p = j * w + i;
        if (r[p] * sign * 100 > cut) mask[p] = 255;
      }
  }
  // Suppress long straight rules while leaving crossing strokes intact.
  const step = Math.max(4, Math.round(size * 0.3));
  const clean = mask.slice();
  for (const [length, stride, cross] of [
    [w, 1, w],
    [h, w, 1],
  ]) {
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue;
      const u = stride === 1 ? i % w : (i / w) | 0;
      const v = stride === 1 ? (i / w) | 0 : i % w;
      if (v < 7 || v >= (stride === 1 ? h : w) - 7) continue;
      if (u < 3 * step || u >= length - 3 * step || (mask[i + 3 * cross] && mask[i - 3 * cross]))
        continue;
      for (let k = -2; k <= 2; k++) {
        const d = stride * step + k * cross;
        let n = 0;
        for (let t = -3; t <= 3; t++) {
          const j = i + t * d;
          if (mask[j] || mask[j + cross] || mask[j - cross]) n++;
          else break;
        }
        if (n !== 7) continue;
        for (let t = -5; t <= 5; t += 2) {
          const j = i + Math.round((t * step) / 2) * stride + Math.round((t * k) / 2) * cross;
          if (mask[j] || mask[j + cross] || mask[j - cross]) n++;
        }
        if (n >= 12) {
          clean[i] = 0;
          break;
        }
      }
    }
  }
  const page = handInk(rgba, w, h, clean);
  const { vertical, lines } = groupHandLines(page);
  // A short mark far outside any paragraph can be a fold or a staple.
  const center = (l) =>
    l.cross + (vertical ? l.w : l.h) / 2 + l.slope * (l.origin + (vertical ? l.h : l.w) / 2);
  const nearby = lines.filter(
    (l) =>
      lines.length < 4 ||
      (vertical ? l.h : l.w) > 7 * page.scale ||
      lines.some((t) => t !== l && Math.abs(center(l) - center(t)) < 5 * page.scale),
  );
  return { vertical, lines: nearby, foreground: page.points.length };
}
