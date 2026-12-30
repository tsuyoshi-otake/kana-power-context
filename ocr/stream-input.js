// The reader gets one ink image and its writing direction, with no character proposals.
const clamp = (z, l, r) => Math.max(l, Math.min(z, r));
function percentile(a, q) {
  a.sort((a, b) => a - b);
  return a[Math.floor((a.length - 1) * q)];
}
export function baseline({ ink, w, h, vertical, scale }) {
  const n = vertical ? h : w,
    m = vertical ? w : h;
  if (!Number.isFinite(scale) || scale < 4 || n < 5 || m < 5 || w * h > 6500000 || ink.length !== w * h)
    return null;
  const stride = Math.max(3, Math.round(scale * 0.44)),
    radius = Math.round(0.78 * scale);
  const points = [],
    span = [];
  for (let i = 0; i < n + stride; i += stride) {
    const dist = new Int32Array(m);
    let total = 0;
    for (let u = Math.max(0, i - radius); u < Math.min(n, i + radius); u++)
      for (let v = 0; v < m; v++)
        if (ink[vertical ? u * w + v : v * w + u]) {
          total++;
          dist[v]++;
        }
    if (total < scale * scale * 0.032) continue;
    let low = 0,
      high = m - 1,
      s = 0;
    while (low < m - 1 && s + dist[low] < total * 0.028) s += dist[low++];
    s = 0;
    while (high > 0 && s + dist[high] < total * 0.028) s += dist[high--];
    const length = high + 1 - low;
    if (length < 0.45 * scale || length > 1.88 * scale) continue;
    points.push([i, (low + high + 1) * 0.5]);
    span.push(length);
  }
  const side = clamp(span.length ? percentile(span, 0.56) * 1.107 : scale, 0.76 * scale, 1.4 * scale);
  const center = points.length
    ? percentile(
        points.map((x) => x[1]),
        0.5,
      )
    : m * 0.5;
  const curve = new Float32Array(n);
  let at = 0;
  for (let i = 0; i < n; i++) {
    while (at < points.length && points[at][0] < i - side * 2.4) at++;
    let sum = 0.58 * center,
      den = 0.58;
    for (let j = at; j < points.length && points[j][0] < i + side * 2.4; j++) {
      const weight = 1 - Math.abs(points[j][0] - i) / (side * 2.4);
      sum += weight * points[j][1];
      den += weight;
    }
    curve[i] = sum / den;
  }
  return { side, curve, n, m, vertical: !!vertical };
}
export const passes = [
  [21.8, 1.27, 0],
  [19.6, 1.5, 2],
  [24, 1.13, 1],
];
export function strip(line, b, pass = 0) {
  if (!b) return null;
  const [scale, gain, shift] = passes[pass],
    { ink, w } = line;
  const { side, curve, n, m, vertical } = b;
  const step = Math.max(0.6, side / scale),
    pad = 4 + shift;
  const width = 4 * Math.ceil((n / step + pad + 4) / 4);
  if (width > 2400) return null;
  const x = new Uint8Array(width * 32);
  for (let t = 0; t < width; t++) {
    const l = (t - pad) * step,
      r = l + step;
    if (l >= n || r <= 0) continue;
    const mid = curve[clamp(Math.floor((l + r) * 0.5), 0, n - 1)];
    for (let j = 0; j < 32; j++) {
      const a = mid + (j - 16) * step,
        end = a + step;
      let sum = 0;
      for (let v = Math.max(0, Math.floor(a)); v < Math.min(end, m); v++) {
        const sy = Math.min(v + 1, end) - Math.max(v, a);
        for (let u = Math.max(0, Math.floor(l)); u < Math.min(r, n); u++)
          if (ink[vertical ? u * w + v : v * w + u]) sum += sy * (Math.min(u + 1, r) - Math.max(u, l));
      }
      x[j * width + t] = Math.round(255 * Math.min(1, (gain * sum) / (step * step)));
    }
  }
  return { x, width, pad, step, side, vertical };
}
