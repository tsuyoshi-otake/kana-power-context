// Signed gradient histograms at 81 positions on an area-resampled grey image.
export function detail(gray, w, h, box) {
  const dim = 9,
    n = 32,
    stride = 34;
  const { x, y, width: a, height: b } = box;
  const hist = new Float32Array(729);
  if (a < 3 || b < 3 || a * b > 180000 || x < 0 || y < 0 || x + a > w || y + b > h) return hist;
  const m = Math.max(a, b),
    rx = 30 / (0.84 * a + 0.16 * m),
    ry = 30 / (0.84 * b + 0.16 * m);
  const dx = 1 + (n - a * rx) * 0.5,
    dy = 1 + (n - b * ry) * 0.5;
  let min = 255,
    max = 0,
    total = 0;
  for (let j = 0; j < b; j++) {
    const t = w * (j + y) + x;
    for (let i = t; i < t + a; i++) {
      const z = gray[i];
      min = Math.min(min, z);
      max = Math.max(max, z);
      total += z;
    }
  }
  if (max - min < 5) return hist;
  const dark = total * 2 >= (max + min) * a * b;
  const level = dark ? max : min,
    sign = (dark ? -1 : 1) / (max - min);
  const tile = new Float32Array(stride * stride);
  for (let j = 0; j < b; j++) {
    const t = w * (j + y) + x,
      v = dy + j * ry;
    for (let i = 0; i < a; i++) {
      const ink = Math.max(0, (gray[t + i] - level) * sign - 0.065);
      if (!ink) continue;
      const u = dx + i * rx;
      for (let l = v | 0; l < v + ry; l++) {
        const amount = ink * (Math.min(l + 1, v + ry) - Math.max(l, v));
        for (let k = u | 0; k < u + rx; k++)
          tile[l * stride + k] += amount * (Math.min(k + 1, u + rx) - Math.max(k, u));
      }
    }
  }
  for (let j = 1; j <= n; j++) {
    const v = ((j - 0.5) * dim) / n - 0.5,
      J = Math.floor(v);
    for (let i = 1; i <= n; i++) {
      const p = j * stride + i;
      const gx =
        2 * (tile[p + 1] - tile[p - 1]) + tile[p + 35] + tile[p - 33] - tile[p + 33] - tile[p - 35];
      const gy =
        2 * (tile[p + 34] - tile[p - 34]) + tile[p + 35] + tile[p + 33] - tile[p - 33] - tile[p - 35];
      const xx = Math.abs(gx),
        yy = Math.abs(gy),
        d = Math.min(xx, yy) * Math.SQRT2,
        main = Math.abs(xx - yy),
        z = tile[p] * 2.9;
      if (d + main + z < 0.08) continue;
      const mid = xx > yy ? (gx >= 0 ? 0 : 4) : gy >= 0 ? 2 : 6;
      const diag = gx >= 0 ? (gy >= 0 ? 1 : 7) : gy >= 0 ? 3 : 5;
      const u = ((i - 0.5) * dim) / n - 0.5,
        I = Math.floor(u);
      for (let jj = Math.max(0, J); jj <= Math.min(dim - 1, J + 1); jj++) {
        for (let ii = Math.max(0, I); ii <= Math.min(dim - 1, I + 1); ii++) {
          const t = 9 * (jj * dim + ii),
            s = (1 - Math.abs(ii - u)) * (1 - Math.abs(jj - v));
          hist[t + mid] += s * main;
          hist[t + diag] += s * d;
          hist[t + 8] += s * z;
        }
      }
    }
  }
  let sum = 1e-8;
  for (let j = 0; j < hist.length; j++) sum += hist[j];
  for (let j = 0; j < hist.length; j++) hist[j] = Math.sqrt(hist[j] / sum);
  return hist;
}
