import { paperResiduals } from './contrast.js';

// On a desk, the sharpest edge may be the page border instead of a stroke.
// Estimate both contrast and polarity from the 0.7% tails. A fixed sample
// bounds work. Negating the image swaps the tails and the pivot breaks ties
// symmetrically. For opaque inputs, all comparisons here are exact under
// representable unclipped affine changes to brightness.
export function maskOf(rgba, w, h, level = 33, { residuals, pivot } = paperResiduals(rgba, w, h)) {
  const n = residuals.length,
    ink = new Uint8Array(n);
  if (!pivot) return ink;
  const step = Math.ceil(n / 100000);
  const sample = new Int32Array(Math.floor(n / step));
  for (let i = 0; i < sample.length; i++) sample[i] = residuals[i * step + (i % step)];
  sample.sort();
  const at = Math.floor(sample.length * 0.007);
  const dark = -sample[at],
    light = sample[sample.length - 1 - at];
  const reference = dark === light ? pivot : dark > light ? -dark : light;
  const cut = level * Math.abs(reference),
    sign = reference > 0 ? 100 : -100;
  for (let i = 0; i < n; i++) if (residuals[i] * sign >= cut) ink[i] = 255;
  return ink;
}

// Label components once. Points belonging to a component occupy a contiguous
// slice of the queue so that no further pixel-level connectivity pass is needed.
export function handInk(rgba, w, h, mask = maskOf(rgba, w, h)) {
  const n = mask.length;
  let count = 0;
  for (let i = 0; i < n; i++) if (mask[i]) count++;
  const points = new Int32Array(count),
    items = [];
  const minSize = Math.max(3, Math.round(n / 380000)),
    limit = Math.max(w, h) * 0.19;
  let end = 0;
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    const start = end;
    points[end++] = i;
    mask[i] = 0;
    let l = w,
      r = 0,
      b = 0;
    for (let p = start; p < end; p++) {
      const q = points[p],
        x = q % w;
      if (x < l) l = x;
      if (x > r) r = x;
      if (q > b) b = q;
      for (let j = q - w; j <= q + w; j += w) {
        const last = j + (x + 1 < w ? 1 : 0);
        for (let m = j - (x > 0 ? 1 : 0); m <= last; m++)
          if (mask[m]) {
            mask[m] = 0;
            points[end++] = m;
          }
      }
    }
    const area = end - start,
      t = Math.floor(i / w);
    b = Math.floor(b / w);
    const cw = r - l + 1,
      ch = b - t + 1,
      size = Math.max(cw, ch);
    if (area < minSize || size > limit || area > n * 0.006) continue;
    if (items.length >= 32000) return { points, items: [], scale: 4, w, h };
    items.push({ l, t, r, b, start, end, area, cw, ch, size, x: (l + r) / 2, y: (b + t) / 2 });
  }
  const hist = new Float64Array(Math.max(w, h) + 1);
  let total = 0;
  for (const item of items) {
    if (
      item.size > Math.max(w, h) * 0.105 ||
      item.area > n * 0.003 ||
      Math.min(item.cw, item.ch) < item.size * 0.11
    )
      continue;
    const weight = Math.pow(item.area, 0.86);
    hist[item.size] += weight;
    total += weight;
  }
  let scale = 0,
    remaining = total * 0.72;
  while (scale < hist.length - 1 && (remaining -= hist[scale]) > 0) scale++;
  return { points, items, scale: Math.max(4, scale), w, h };
}
