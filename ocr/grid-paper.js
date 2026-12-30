// Check for a repeated, nearly square pitch on both axes before suppressing any lines.
export function gridPaper(gray, w, h) {
  if (!gray || Math.min(w, h) < 310 || w * h > 5000000) return false;
  const side = Math.min(w, h),
    r = Math.max(5, Math.round(side / 115));
  const scores = [];
  for (const [a, c, n, m] of [
    [1, w, w, h],
    [w, 1, h, w],
  ]) {
    const hist = new Uint32Array(side),
      rows = [];
    for (let line = 1; line <= 24; line++) {
      const j = Math.floor((m * line) / 25),
        peaks = [];
      const start = c * j;
      let last = 0,
        peak = 0;
      for (let i = r; i < n - r; i++) {
        const p = start + a * i;
        const v = Math.max(
          Math.min(gray[p - r * a], gray[p + r * a]) - gray[p],
          gray[p] - Math.max(gray[p - r * a], gray[p + r * a]),
        );
        if (v < 9) continue;
        if (i - last > r || !last) {
          last = i;
          peak = v;
          peaks.push(i);
        } else if (v > peak) {
          last = i;
          peak = v;
          peaks[peaks.length - 1] = i;
        }
      }
      const intervals = peaks.slice(1).map((p, i) => p - peaks[i]);
      for (let g of intervals)
        if (g > 2 * r && g < side * 0.15) for (let a = -2; a <= 2; a++) hist[g + a]++;
      rows.push(intervals);
    }
    const d = hist.indexOf(Math.max(...hist));
    const b = rows.filter(
      (u) => u.filter((g) => Math.abs(g - d) <= 0.08 * d).length >= Math.max(5, (n / d) * 0.25),
    ).length;
    if (b < 9) return false;
    scores.push(d);
  }
  return Math.abs(scores[0] - scores[1]) < 0.15 * Math.max(...scores);
}

export function grid(gray, w, h) {
  const n = w * h,
    s = Math.min(w, h),
    r = Math.max(4, Math.round(s / 115));
  if (!gridPaper(gray, w, h)) return;
  const dark = new Int16Array(n),
    b = new Int16Array(n);
  let pp = 0,
    nn = 0;
  for (let y = r; y < h - r; y++)
    for (let x = r; x < w - r; x++) {
      let i = x + y * w,
        v = gray[i],
        z = r * w;
      let hi = Math.max(
        gray[i - r],
        gray[i + r],
        gray[i - z],
        gray[i + z],
        gray[i - r - z],
        gray[i + r - z],
        gray[i + r + z],
        gray[i - r + z],
      );
      let lo = Math.min(
        gray[i - r],
        gray[i + r],
        gray[i - z],
        gray[i + z],
        gray[i - r - z],
        gray[i + r - z],
        gray[i + r + z],
        gray[i - r + z],
      );
      dark[i] = hi - v;
      b[i] = v - lo;
      if (i % 11 === 0 && y > 0.1 * h && y < 0.9 * h && x > 0.1 * w && x < 0.9 * w) {
        if (v - lo < 0.24 * (hi - lo)) pp++;
        if (hi - v < 0.24 * (hi - lo)) nn++;
      }
    }
  const ink = pp < nn ? dark : b;
  const hist = new Uint32Array(257);
  for (let i = 0; i < n; i += 7) hist[ink[i]]++;
  let d = 256,
    m = (0.024 * n) / 7;
  while (d > 0 && (m -= hist[d]) > 0) d--;
  if (!d) return;
  // Protect broad, dense pen strokes from the directional suppression.
  const broad = hist.slice(Math.ceil(0.85 * d)).reduce((x, y) => x + y, 0) * 7 > 0.055 * n;
  const t = (broad ? 0.4 : 0.27) * d;
  const ruled = new Uint8Array(n);
  for (const [a, c, len, lines] of [
    [1, w, w, h],
    [w, 1, h, w],
  ]) {
    const z = Math.max(4, Math.round(s / 91)),
      dist = 4 * z;
    let count = 0;
    for (let j = 6; j < lines - 6; j++)
      for (let k = 0; k < len; k++) {
        const p = j * c + k * a;
        if (ink[p] < t || (broad && ink[p] > 1.6 * d)) continue;
        let best = 0;
        const lo = k < dist ? 0 : -4,
          hi = k >= len - dist ? 0 : 4;
        for (let slope = -3; slope <= 3; slope++) {
          let q = 0,
            min = 256,
            sum = 0;
          for (let i = lo; i <= hi; i++)
            if (i) {
              const u = p + i * z * a + Math.round((i * slope) / 4) * c;
              const v = Math.max(ink[u], ink[u - c], ink[u + c]);
              if (v > t * 0.72) {
                q++;
                min = Math.min(min, v);
                sum += v;
              }
            }
          if (q >= hi - lo - (hi - lo > 5 ? 1 : 0))
            best = Math.max(best, 0.56 * min + (0.44 * sum) / q);
        }
        if (
          best &&
          ink[p] < best * 1.7 &&
          !(broad && ink[p] > 0.72 * d && (ink[p - 2 * c] > 0.58 * d || ink[p + 2 * c] > 0.58 * d))
        ) {
          ruled[p] = 1;
          count++;
        }
      }
    if (count < 0.009 * n) return;
  }
  const signed = pp < nn ? 1 : -1;
  const val = [];
  for (let y = h >> 2; y < h * 0.75; y += 8)
    for (let x = w >> 2; x < w * 0.75; x += 8) val.push(gray[y * w + x]);
  const middle = val.sort((a, b) => a - b)[val.length >> 1];
  const out = new Uint8ClampedArray(n * 4).fill(255);
  for (let y = r; y < h - r; y++)
    for (let x = r; x < w - r; x++) {
      const p = y * w + x;
      if (!ruled[p] && ink[p] > t) {
        if (
          broad &&
          signed * (middle - gray[p]) > 1.8 * d &&
          signed * (middle - gray[p + r]) > 1.45 * d &&
          signed * (middle - gray[p - r]) > 1.45 * d
        )
          continue;
        let m = 0;
        for (let i = p - w; i <= p + w; i += w)
          for (let j = i - 1; j <= i + 1; j++) if (!ruled[j] && ink[j] > t) m++;
        if (m >= 4) out[4 * p] = out[4 * p + 1] = out[4 * p + 2] = 0;
      }
    }
  return out;
}
