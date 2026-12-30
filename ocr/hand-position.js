import { decode } from '../web/models.js?v=4';
import { encoded } from './hand-position-data.js';
import { positionHead } from './hand-review-data.js';
let layers;
export function unpack() {
  if (layers) return layers;
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  let offset = 0;
  const read = (n) => bytes.slice(offset, (offset += n));
  const f32 = (n) => new Float32Array(read(4 * n).buffer);
  layers = [
    [26, 40, 5, 1],
    [40, 50, 5, 1],
    [50, 60, 3, 2],
    [60, 60, 3, 4],
    [60, 60, 3, 6],
    [60, 50, 3, 2],
    [50, 40, 3, 1],
    [40, 8, 1, 1],
  ].map(([n, m, k, d]) => {
    const banks = 18;
    const layer = decode(
      { q: read(banks * Math.ceil(m / 10) * n * k), g: f32(banks), s: f32(m), b: f32(m) },
      '',
    );
    return { ...layer, n, m, k, d };
  });
  if (offset !== bytes.length) throw Error('Invalid position model');
  const patch = Uint8Array.from(atob(positionHead), (c) => c.charCodeAt(0));
  if (patch.length !== 64) throw Error('Position head length');
  const q = bytes.slice(-64 - 18 * 40 - 18 * 4, -64 - 18 * 4);
  const g = new Float32Array(bytes.slice(-64 - 18 * 4, -64).buffer);
  review = decode(
    {
      q,
      g,
      s: new Float32Array(patch.slice(0, 32).buffer),
      b: new Float32Array(patch.slice(32).buffer),
    },
    '',
  );
  return layers;
}
let review;
// Each kernel concatenates temporal taps before applying the power-decoded linear layer.
export function predictPositions(x, second = false, tuned) {
  const size = x.length / 26;
  for (const layer of tuned ?? unpack()) {
    const { n, m, k, d, cols } = layer;
    const { w, bias } = second && m === 8 ? review : layer;
    const next = new Float32Array(size * m);
    const patch = new Float32Array(cols);
    for (let t = 0; t < size; t++) {
      let a = 0;
      for (let j = 0; j < k; j++) {
        let u = (t + (j - (k >> 1)) * d) * n;
        if (u < 0 || u >= x.length) {
          patch.fill(0, a, a + n);
          a += n;
        } else for (let i = 0; i < n; i++) patch[a++] = x[u++];
      }
      for (let r = 0, idx = 0; r < m; r++) {
        let value = bias[r];
        for (let p = 0; p < cols; p++) value += w[idx++] * patch[p];
        next[t * m + r] = m === 8 ? value : Math.max(0, value);
      }
    }
    x = next;
  }
  return x;
}

// Rectify the cross-line height without tying the prediction to any
// candidate boxes. The last two channels measure occupied columns and axis.
export function pixels({ ink, w, h, vertical }, middle, step, n) {
  const out = new Float32Array(n * 26);
  const wide = vertical ? h : w,
    high = vertical ? w : h;
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * step),
      b = Math.max(a + 1, Math.floor((i + 1) * step));
    const ymin = Math.floor(middle - 12 * step);
    for (let u = a; u < b && u < wide; u++) {
      let any = false;
      let lo = ymin;
      for (let j = 0; j < 24; j++) {
        const hi = Math.floor(middle + (j - 11) * step);
        let black = 0;
        for (let v = Math.max(0, lo); v < Math.min(high, Math.max(hi, lo + 1)); v++)
          if (ink[vertical ? u * w + v : v * w + u]) black++;
        if (black) any = true;
        out[26 * i + j] += black / (Math.max(1, hi - lo) * (b - a));
        lo = hi;
      }
      if (any) out[26 * i + 24] += 1 / (b - a);
    }
    out[26 * i + 25] = +!!vertical;
  }
  return out;
}

export function positionMap(line, p, second = false, tuned) {
  const wide = line.vertical ? line.h : line.w;
  const step = Math.max(0.75, p.side / 16);
  const n = Math.ceil(wide / step);
  if (n < 5 || n > 2048) return null;
  // Bound per-line work on extreme crops. Geometric segmentation still runs.
  const out = predictPositions(pixels(line, p.middle, step, n), second, tuned);
  for (let i = 0; i < out.length; i++) out[i] = 1 / (1 + Math.exp(-out[i]));
  const at = (x, c) => {
    const u = Math.max(0, Math.min(n - 1, x / step - 0.5)),
      j = Math.floor(u);
    const a = out[8 * j + c],
      b = out[8 * Math.min(n - 1, j + 1) + c];
    return a + (b - a) * (u - j);
  };
  return { at, step };
}
