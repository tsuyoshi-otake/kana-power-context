// Reads whole lines. Vertical strokes stay upright in a moving receptive field.
export function feature(net, frame) {
  const { x, width, vertical } = frame;
  const n = width / 4;
  const result = new Float32Array(n * 187);
  function take(hidden, out, i, t) {
    const a = 180 * i,
      k = 384 * i,
      b = t * 187;
    let mean = 0,
      ss = 0,
      peak = -Infinity;
    for (let j = 0; j < 180; j++) {
      const v = hidden[a + j];
      mean += v;
      ss += v * v;
    }
    mean /= 180;
    const inv = 1 / Math.sqrt(Math.max(0, ss / 180 - mean * mean) + 1e-8);
    for (let j = 0; j < 180; j++) result[b + j] = (hidden[a + j] - mean) * inv;
    for (let j = 2; j < 382; j++) peak = Math.max(peak, out[k + j]);
    const m = Math.max(peak, out[k + 1]);
    const stats = [
      out[k] - m,
      out[k + 1] - m,
      peak - m,
      m,
      10 * out[k + 382],
      10 * out[k + 383],
      vertical ? 10 : 0,
    ];
    for (let j = 0; j < 7; j++) result[b + 180 + j] = Math.max(-36, Math.min(36, stats[j])) * 0.2;
  }
  if (!vertical) {
    const { hidden, out } = net.fine(
      Float32Array.from(x, (a) => a / 255),
      width,
    );
    for (let t = 0; t < n; t++) take(hidden, out, t, t);
  } else {
    for (let s = 0; s < n; s += 80) {
      const count = Math.min(80, n - s),
        w = 28 * count;
      const block = new Float32Array(w * 32);
      for (let t = 0; t < count; t++)
        for (let v = 0; v < 32; v++) {
          const u = 4 * (s + t) + v - 14;
          if (u < 0 || u >= width) continue;
          for (let j = 0; j < 28; j++) block[v * w + t * 28 + j] = x[(j + 2) * width + u] / 255;
        }
      const { hidden, out } = net.fine(block, w);
      for (let t = 0; t < count; t++) take(hidden, out, t * 7 + 3, s + t);
    }
  }
  return result;
}
