// Contrast against both sides of a pen stroke rejects step edges, such as
// the outline of a loose sheet lying on a textured desk.
export function relief(gray, w, h, scale) {
  const n = w * h,
    r = Math.max(2, Math.round(scale * 0.095)),
    R = 3 * r;
  if (n > 5000000 || scale < 14 || scale > 180 || Math.min(w, h) < R * 4) return;
  const tmp = new Uint8Array(n),
    z = new Float32Array(n),
    hist = new Int32Array(256);
  for (let i = w + 1; i < n - w - 1; i++)
    tmp[i] =
      (gray[i - w - 1] +
        gray[i - w] +
        gray[i - w + 1] +
        gray[i - 1] +
        gray[i] * 2 +
        gray[i + 1] +
        gray[i + w - 1] +
        gray[i + w] +
        gray[i + w + 1] +
        5) /
      10;
  const axis = [1, w, w - 1, w + 1];
  for (let y = R; y < h - R; y++) {
    for (let i = w * y + R; i < w * y + w - R; i++) {
      const a = tmp[i];
      let peak = 0,
        second = 0;
      for (const step of axis) {
        const t = step * r;
        const high = Math.min(
          Math.max(tmp[i - t], tmp[i - t - t], tmp[i - 3 * t]),
          Math.max(tmp[i + t], tmp[i + t + t], tmp[i + 3 * t]),
        );
        const d = ((high - a) * 255) / (high + 57);
        if (d > peak) {
          second = peak;
          peak = d;
        } else if (d > second) second = d;
      }
      const v = 0.63 * peak + 0.37 * second;
      z[i] = v;
      hist[v | 0]++;
    }
  }
  let m = 255,
    left = 0.022 * n;
  while (m && (left -= hist[m]) > 0) m--;
  const th = Math.max(m * 0.55, 8),
    out = new Uint8ClampedArray(n * 4).fill(255);
  let count = 0;
  for (let i = w + 1; i < n - w - 1; i++) {
    if (z[i] < th) continue;
    let f = 0;
    for (let j = i - w; j <= i + w; j += w) f += (z[j - 1] > th) + (z[j] > th) + (z[j + 1] > th);
    if (f < 5) continue;
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = 0;
    count++;
  }
  if (count < n * 0.001 || count > n * 0.28) return;
  return out;
}
