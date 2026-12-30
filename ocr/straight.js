import { relief } from './relief.js';
export function isolate(gray, w, h, s, v) {
  const pix = relief(gray, w, h, s);
  if (!pix) return;
  const length = v ? h : w,
    width = v ? w : h;
  const xx = [],
    yy = [];
  for (let i = 0; i < w * h; i += 3)
    if (!pix[4 * i]) {
      const x = i % w,
        y = Math.floor(i / w);
      xx.push(v ? y : x);
      yy.push(v ? x : y);
    }
  const pad = Math.ceil(length * 0.18) + 3,
    m = width + 2 * pad,
    n = xx.length,
    span = Math.max(1, Math.round(s * 0.045));
  let best = -1,
    f,
    slope;
  for (let k = -24; k <= 24; k++) {
    const hist = new Float32Array(m),
      a = k * 0.006;
    for (let t = 0; t < n; t++) hist[Math.round(yy[t] - a * xx[t]) + pad]++;
    let z = 0,
      score = 0;
    const sm = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      z += hist[i] - (hist[i - 2 * span - 1] || 0);
      if (i < span) continue;
      sm[i - span] = (3 * z) / (2 * span + 1);
      score += z * z;
    }
    if (score > best) {
      best = score;
      f = sm;
      slope = a;
    }
  }
  const peak = f.reduce((a, b) => Math.max(a, b), 0);
  const threshold = Math.max(0.135 * peak, 0.019 * length);
  const bands = [];
  for (let i = 0; i < m; i++)
    if (f[i] > threshold) {
      const last = bands.at(-1);
      if (last && i - last.r < Math.max(2, 0.09 * s)) last.r = i;
      else bands.push({ l: i, r: i });
    }
  const lines = [];
  for (const { l, r } of bands) {
    if (r - l < s * 0.43 || r - l > s * 1.68) continue;
    const cross = l - pad - Math.ceil(0.065 * s),
      sz = r - l + 1 + 2 * Math.ceil(0.065 * s);
    const mass = new Uint16Array(length);
    for (let i = 0; i < length; i++) {
      const t = cross + Math.round(slope * i);
      for (let j = 0; j < sz; j++) {
        const q = j + t;
        if (q >= 0 && q < width && !pix[4 * (v ? q + i * w : i + q * w)]) mass[i]++;
      }
    }
    const z = Math.ceil(0.09 * s);
    const lo = mass.findIndex((x) => x >= z),
      hi = mass.findLastIndex((x) => x >= z);
    if (hi - lo < 2.8 * s) continue;
    let amount = 0,
      inside = 0;
    for (let i = lo; i <= hi; i++) {
      amount += mass[i];
      inside += mass[i] >= z;
    }
    if (inside < 0.38 * (hi - lo + 1) || amount < 0.07 * (hi - lo + 1) * sz) continue;
    const origin = Math.max(0, lo - 2),
      size = Math.min(length, hi + 3) - origin,
      ink = new Uint8Array(size * sz);
    for (let i = 0; i < size; i++) {
      const x = origin + i,
        t = cross + Math.round(slope * x);
      for (let j = 0; j < sz; j++) {
        const q = t + j;
        if (q >= 0 && q < width && !pix[4 * (v ? q + x * w : x + q * w)])
          ink[v ? j + i * sz : i + j * size] = 255;
      }
    }
    lines.push({
      ink,
      origin,
      cross,
      w: v ? sz : size,
      h: v ? size : sz,
      vertical: v,
      scale: s,
      slope,
    });
  }
  if (v) lines.reverse();
  return { lines, vertical: v, pix };
}
// Only retain a coherent group. An outside page border or table grain
// is often visible as an isolated line far from any other writing.
export function block(layout, s) {
  if (!layout) return;
  const size = (l) => (layout.vertical ? l.w : l.h);
  const groups = [];
  let group;
  for (const l of layout.lines) {
    if (size(l) < 0.76 * s) continue;
    if (!group || Math.abs(group.at(-1).cross - l.cross) > (layout.vertical ? 4.5 : 2.65) * s) {
      group = [];
      groups.push(group);
    }
    group.push(l);
  }
  const lines = groups.sort((a, b) => b.length - a.length)[0];
  if (!lines || lines.length < 3 || lines.length > 18) return;
  return { ...layout, lines };
}
