export const N = 12;
export function bounds(ink, w, x, y, right, bottom) {
  let a = right,
    b = x,
    t = bottom,
    d = y,
    area = 0;
  for (let j = y; j < bottom; j++)
    for (let i = x; i < right; i++) {
      if (!ink[j * w + i]) continue;
      area++;
      a = Math.min(a, i);
      b = Math.max(b, i + 1);
      t = Math.min(t, j);
      d = Math.max(d, j + 1);
    }
  if (!area) return null;
  return { x: a, y: t, width: b - a, height: d - t, area };
}

// Area resampling reduces sensitivity to aliasing, blur and font weight.
export function features(ink, w, box, nx = N) {
  const { x, y, width, height } = box;
  const data = new Float32Array(N * nx);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const v = ink[(y + j) * w + x + i];
      if (!v) continue;
      const l = (i * nx) / width,
        r = ((i + 1) * nx) / width,
        t = (j * N) / height,
        b = ((j + 1) * N) / height;
      for (let dy = Math.floor(t); dy < b; dy++)
        for (let dx = Math.floor(l); dx < r; dx++)
          data[dy * nx + dx] +=
            v * (Math.min(dx + 1, r) - Math.max(dx, l)) * (Math.min(dy + 1, b) - Math.max(dy, t));
    }
  // Normalize luminance and contrast.
  let mean = 0;
  for (const v of data) mean += v;
  let norm = 1;
  for (let i = 0; i < data.length; i++) {
    data[i] -= (mean / data.length) * 0.76;
    norm += data[i] ** 2;
  }
  for (let i = 0; i < data.length; i++) data[i] /= Math.sqrt(norm);
  return data;
}
