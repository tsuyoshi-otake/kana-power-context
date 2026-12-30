// Ten cells across the rectified writing line. Keep a continuous feature
// map to evaluate overlapping windows without repeating the derivative.
export function focusGrid({ x, width, vertical }) {
  if (!Number.isInteger(width) || width < 4 || width > 2400 || x.length !== width * 32)
    throw Error('Invalid focus frame');
  const n = Math.ceil(width / 3),
    a = new Float32Array(n * 90);
  for (let j = 1; j < 31; j++) {
    const v = (j - 2) / 3,
      r = Math.floor(v);
    for (let i = 1; i < width - 1; i++) {
      const k = j * width + i,
        ink = x[k],
        dx = x[k + 1] - x[k - 1],
        dy = x[k + width] - x[k - width];
      if (!(dx || dy || ink)) continue;
      const p = vertical ? dy : dx,
        q = vertical ? dx : dy;
      const ax = Math.abs(p),
        ay = Math.abs(q);
      const dir = ax > ay ? (p > 0 ? 0 : 4) : q > 0 ? 2 : 6;
      const diag = p > 0 ? (q > 0 ? 1 : 7) : q > 0 ? 3 : 5;
      const side = Math.abs(ax - ay),
        corn = Math.min(ax, ay) * 1.4142;
      const u = (i - 1) / 3,
        c = Math.floor(u);
      for (let y = Math.max(0, r); y <= Math.min(9, r + 1); y++)
        for (let t = Math.max(0, c); t <= Math.min(n - 1, c + 1); t++) {
          const o = 90 * t + 9 * y,
            weight = (1 - Math.abs(y - v)) * (1 - Math.abs(t - u));
          a[o + dir] += side * weight;
          a[o + diag] += corn * weight;
          a[o + 8] += ink * weight * 0.31;
        }
    }
  }
  for (let j = 0; j < a.length; j++) a[j] = Math.min(255, Math.round(6 * Math.sqrt(a[j])));
  return new Uint8Array(a);
}
export function focusTile(g, t, vertical) {
  const x = new Float32Array(900);
  let ss = 0;
  for (let i = 0; i < 10; i++) {
    const start = (t + i - 5) * 90;
    if (start < 0 || start >= g.length) continue;
    for (let j = 0; j < 10; j++) {
      const p = 9 * (vertical ? 10 * i + j : 10 * j + i);
      for (let d = 0; d < 9; d++) {
        const v = g[start + 9 * j + d];
        x[p + d] = v;
        ss += v * v;
      }
    }
  }
  const scale = 30 / Math.sqrt(ss + 16000);
  for (let k = 0; k < 900; k++) x[k] *= scale;
  return x;
}
