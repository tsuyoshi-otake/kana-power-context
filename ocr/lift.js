// Recover strokes on a low-contrast, textured background with a bank of
// matched line filters. The local mean absolute deviation normalises noise.
export function lift(gray, w, h) {
  const n = w * h;
  if (Math.min(w, h) < 400 || n > 3200000 || gray.length !== n) return null;
  const edge = Math.ceil(Math.min(w, h) * 0.052);
  function box(a, r, even = 0) {
    const temp = new Float32Array(n),
      out = new Float32Array(n);
    for (let y = 0; y < h; y++) {
      let m = 0;
      const p = y * w;
      for (let x = -r; x < w; x++) {
        if (x + r < w) m += a[p + x + r];
        if (x > r - even) m -= a[p + x - r - 1 + even];
        if (x >= 0) temp[p + x] = m / (Math.min(w - 1, x + r) - Math.max(0, x - r + even) + 1);
      }
    }
    for (let x = 0; x < w; x++) {
      let m = 0;
      for (let y = -r; y < h; y++) {
        if (y + r < h) m += temp[(y + r) * w + x];
        if (y > r - even) m -= temp[(y - r - 1 + even) * w + x];
        if (y >= 0) out[y * w + x] = m / (Math.min(h - 1, y + r) - Math.max(0, y - r + even) + 1);
      }
    }
    return out;
  }
  const bg = box(gray, 10),
    b = box(gray, 1, 1),
    abs = new Float32Array(n);
  for (let i = 0; i < n; i++) abs[i] = Math.abs((b[i] -= bg[i]));
  const sn = box(abs, 25);
  let power = 0,
    skew = 0;
  for (let y = edge; y < h - edge; y++)
    for (let x = edge; x < w - edge; x++) {
      const i = y * w + x,
        q = b[i] / Math.max(1, sn[i]),
        v = Math.max(-5, Math.min(5, q));
      power += v * v;
      skew += v * v * v;
    }
  const sign = Math.sign(skew);
  if (power < 0.12 * n || Math.abs(skew) < 0.12 * power) return null;
  for (let i = 0; i < n; i++)
    b[i] = Math.max(-3, Math.min(4, (b[i] * sign) / (Math.max(1, sn[i]) ** 0.86 * 1.16)));
  const s = new Float32Array(n),
    m = new Float32Array(n);
  for (let k = 0; k < 16; k++) {
    const t = (k * Math.PI) / 16,
      c = Math.cos(t),
      u = Math.sin(t),
      d = Math.round(4 * u) - Math.round(4 * c) * w;
    const offsets = [];
    for (let j = -10; j <= 10; j++) offsets.push(Math.round(j * c) + Math.round(j * u) * w);
    for (let i = edge * w; i < n - edge * w; i++) {
      let score = 0;
      for (let j = 0; j < offsets.length; j++) score += b[i + offsets[j]];
      m[i] = score / offsets.length;
    }
    for (let i = (edge + 4) * w; i < n - (edge + 4) * w; i++)
      s[i] = Math.max(s[i], m[i] - 0.23 * (m[i - d] + m[i + d]));
  }
  const score = box(s, 1, 1);
  const strength = new Float32Array(h);
  let maximum = 0;
  for (let y = edge; y < h - edge; y++) {
    for (let x = edge; x < w - edge; x++) {
      const i = y * w + x;
      strength[y] += Math.max(score[i] - 1.68, 0);
    }
  }
  const nonzero = [];
  for (let y = edge; y < h - edge; y++) {
    let sum = 0;
    for (let j = -12; j <= 12; j++) sum += strength[y + j];
    nonzero.push(sum / 25);
    maximum = Math.max(maximum, sum / 25);
  }
  const sorted = nonzero.slice().sort((a, b) => a - b);
  const base = sorted[Math.floor(sorted.length * 0.28)];
  if (maximum < Math.max(3 * base, 0.009 * w)) return null;
  const mask = new Uint8Array(n),
    rows = new Float32Array(h);
  for (let y = edge; y < h - edge; y++) {
    rows[y] = Math.max(0, Math.min(1, (nonzero[y - edge] - base * 1.2) / (0.012 * w)));
  }
  for (let y = edge; y < h - edge; y++) {
    const v = Math.max(rows[y - 15] || 0, rows[y + 15] || 0, rows[y]);
    if (v < 0.4) continue;
    for (let x = edge; x < w - edge; x++) {
      const i = y * w + x;
      if (b[i] > -0.1 && score[i] > 1.3 - 0.21 * v) mask[i] = 1;
    }
  }
  const pixels = new Uint8ClampedArray(n * 4).fill(255),
    q = new Int32Array(n);
  let count = 0,
    objects = 0;
  for (let k = 0; k < n; k++)
    if (mask[k]) {
      q[0] = k;
      mask[k] = 0;
      let end = 1,
        seeds = 0;
      for (let j = 0; j < end; j++) {
        const i = q[j];
        if (score[i] > 1.86) seeds++;
        for (let y = -w; y <= w; y += w)
          for (let p = i + y - 1; p <= i + y + 1; p++) {
            if (mask[p]) {
              mask[p] = 0;
              q[end++] = p;
            }
          }
      }
      if (end < 48 || seeds < 13 || end > n * 0.01) continue;
      objects++;
      for (let j = 0; j < end; j++) {
        const p = q[j] * 4;
        pixels[p] = pixels[p + 1] = pixels[p + 2] = 0;
        count++;
      }
    }
  return objects >= 12 && count < 0.1 * n ? pixels : null;
}
