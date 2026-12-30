import { deRule } from './hand-paper.js';
// Use a window larger than a stroke and smaller than a cast shadow.
const quant = (a, p) => a.sort((x, y) => x - y)[Math.floor(a.length * p)] || 0;
export function level(gray, w, h, dense = false) {
  const n = w * h,
    T = Math.max(20, Math.round(Math.max(w, h) / 20)),
    cols = Math.ceil(w / T);
  const a = new Int32Array(n),
    b = new Int32Array(n),
    r = Math.round(T * 0.33);
  for (let y = 0; y < h; y++) {
    const k = y * w;
    let sum = 0;
    for (let x = -r; x < w; x++) {
      if (x + r < w) sum += gray[k + x + r];
      if (x > r) sum -= gray[k + x - r - 1];
      if (x >= 0) a[k + x] = sum;
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    const l = Math.min(w - 1, x + r) - Math.max(0, x - r) + 1;
    for (let y = -r; y < h; y++) {
      if (y + r < h) sum += a[x + (y + r) * w];
      if (y > r) sum -= a[x + (y - r - 1) * w];
      if (y < 0) continue;
      const p = x + y * w;
      b[p] =
        Math.round((sum * 32) / (l * (Math.min(h - 1, y + r) - Math.max(0, y - r) + 1))) -
        gray[p] * 32;
    }
  }
  const regions = [];
  let vote = 0;
  for (let y = 0; y < h; y += T)
    for (let x = 0; x < w; x += T) {
      const z = [],
        xx = Math.min(w, x + T),
        yy = Math.min(h, y + T);
      for (let j = y; j < yy; j += 2) for (let k = x; k < xx; k += 2) z.push(b[j * w + k]);
      z.sort((a, b) => a - b);
      const m = Math.floor(0.022 * z.length),
        mid = z[z.length >> 1],
        hi = z[z.length - 1 - m] - mid,
        lo = mid - z[m];
      const factor = Math.max(
        0.01,
        1 - (((x + 0.5 * T) / w) * 2 - 1) ** 2 - (((y + 0.5 * T) / h) * 2 - 1) ** 2,
      );
      const sign = Math.sign(hi - lo),
        peak = Math.max(hi, lo),
        contrast = Math.abs(hi - lo) / Math.max(1, peak);
      if (contrast > 0.45) vote += sign * factor * contrast ** 2 * Math.sqrt(peak);
      regions.push({ x, y, xx, yy, peak, sign, contrast, factor, mid });
    }
  const s = Math.sign(vote);
  if (!s) return null;
  const ref = regions
    .filter((t) => t.factor > 0.16 && t.contrast > 0.43 && t.sign === s)
    .map((t) => t.peak);
  if (ref.length < 3) return null;
  const max = quant(ref, 0.65),
    mask = new Uint8Array(n);
  for (const [i, t] of regions.entries()) {
    const near = [];
    for (let j = -1; j <= 1; j++)
      for (let k = -1; k <= 1; k++) {
        const u = regions[i + j * cols + k];
        if (
          u &&
          Math.abs(u.x - t.x) <= T &&
          u.sign === s &&
          u.contrast > 0.32 &&
          u.peak > 0.17 * max &&
          u.peak < 3.8 * max
        )
          near.push(u.peak);
      }
    if (!dense && (near.length < 2 || t.peak > max * 3.1 || (t.sign !== s && t.peak > 0.65 * max)))
      continue;
    const cut = dense
      ? Math.max(0.49 * max, 0.46 * quant(near, 0.5), 0.39 * t.peak)
      : Math.max(
          0.155 * max,
          0.37 * quant(near, 0.5),
          0.29 * t.peak,
          (1 - t.contrast) * 0.62 * t.peak,
        );
    const mid = Math.min(cut * 0.35, Math.max(-0.39 * cut, s * t.mid));
    for (let y = t.y; y < t.yy; y++)
      for (let x = t.x; x < t.xx; x++) {
        const i = y * w + x;
        if (b[i] * s >= cut + mid) mask[i] = 255;
      }
  }
  const ink = deRule(mask, w, h, T * 0.63),
    out = new Uint8ClampedArray(4 * n).fill(255);
  let count = 0;
  for (let i = w + 1; i < n - w - 1; i++)
    if (ink[i] && (ink[i + 1] || ink[i - 1] || ink[i + w] || ink[i - w])) {
      const z = i * 4;
      out[z] = out[z + 1] = out[z + 2] = 0;
      count++;
    }
  if (count > 0.155 * n && !dense) return level(gray, w, h, true);
  return count < 0.0005 * n || count > 0.155 * n ? null : out;
}
