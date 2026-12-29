import { decode } from '../web/models.js?v=4';
import { encoded } from './hand-strip-data.js';

// Each column is labelled independently of the OCR engine's Japanese boxes.
// The last output estimates a centre, including for adjacent identical digits.

let layers;
function unpack() {
  if (layers) return layers;
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  let offset = 0;
  const read = (n) => bytes.slice(offset, (offset += n));
  const floats = (n) => new Float32Array(read(4 * n).buffer);
  const shape = [
    [24, 50, 5, 1],
    [50, 60, 5, 1],
    [60, 80, 3, 1],
    [80, 90, 3, 2],
    [90, 90, 3, 4],
    [90, 80, 3, 2],
    [80, 80, 3, 1],
    [80, 81, 1, 1],
  ];
  layers = shape.map(([n, m, k, d]) => {
    const data = decode(
      { q: read(14 * Math.ceil(m / 10) * n * k), g: floats(14), s: floats(m), b: floats(m) },
      '',
    );
    return { ...data, n, m, k, d };
  });
  if (offset !== bytes.length) throw new Error('Bad strip model');
  return layers;
}
export function encodeStrip(x) {
  const size = x.length / 24;
  if (!Number.isInteger(size)) throw new RangeError('Expected 24 channels per column');
  for (const { n, m, k, d, w, bias, cols } of unpack()) {
    const y = new Float32Array(size * m),
      temp = new Float32Array(cols);
    for (let t = 0; t < size; t++) {
      let a = 0;
      for (let j = 0; j < k; j++) {
        let q = (t + d * (j - (k >> 1))) * n;
        if (q < 0 || q >= x.length) {
          temp.fill(0, a, a + n);
          a += n;
        } else for (let i = 0; i < n; i++) temp[a++] = x[q++];
      }
      for (let r = 0, idx = 0; r < m; r++) {
        let val = bias[r];
        for (let i = 0; i < cols; i++) val += temp[i] * w[idx++];
        y[t * m + r] = m === 81 ? val : Math.max(0, val);
      }
    }
    x = y;
  }
  return x;
}

function quantile(v, f) {
  return v.sort((a, b) => a - b)[Math.floor(v.length * f)];
}
export function stripEvidence(line, cells) {
  const { ink, w, h } = line;
  if (line.vertical || !cells.length || w < 5 || h < 5) return null;
  const side = quantile(
    cells.map((c) => c.height),
    0.7,
  );
  if (side < 6) return null;
  const step = Math.max(0.7, side / 18.5),
    n = Math.ceil(w / step);
  if (n < 5 || n > 1700) return null;
  const x = new Float32Array(n * 24);
  // Follow the local baseline, keeping narrow Latin runs and wide Japanese glyphs at
  // their natural aspect ratio. No blank column is required at a character boundary.
  const usable = cells.filter((c) => c.height > side * 0.52 && c.height < side * 1.45);
  if (!usable.length) return null;
  const center = quantile(
    usable.map((c) => c.y + c.height * 0.5),
    0.5,
  );
  const mid = new Float32Array(n);
  for (let t = 0; t < n; t++) {
    let weight = 0.25,
      sum = center * 0.25;
    for (const c of usable) {
      const dx = Math.abs((t + 0.5) * step - c.x - c.width / 2) / side;
      if (dx > 3) continue;
      const norm = Math.max(0, 1 - dx / 3);
      sum += norm * (c.y + c.height * 0.5);
      weight += norm;
    }
    mid[t] = sum / weight;
  }
  for (let t = 0; t < n; t++) {
    const lo = Math.floor(t * step),
      hi = Math.min(w, Math.max(lo + 1, Math.floor((t + 1) * step)));
    for (let j = 0; j < 24; j++) {
      const a = Math.floor(mid[t] + (j - 12) * step),
        b = Math.max(a + 1, Math.floor(mid[t] + (j - 11) * step));
      let count = 0;
      for (let v = Math.max(a, 0); v < Math.min(b, h); v++)
        for (let u = lo; u < hi; u++) count += ink[v * w + u] ? 1 : 0;
      x[24 * t + j] = Math.min(1, (1.25 * count) / ((hi - lo) * (b - a)));
    }
  }
  const logits = encodeStrip(x);
  return { logits, n, step, side };
}

// Average three samples near a proposed span's centre. The first 76 classes
// follow hand-script.js. The remaining channels are reject, point, comma,
// blank and a separate centre logit.
export function spanGuide({ step, logits, n }, box) {
  const center = (box.x + 0.5 * box.width) / step - 0.5;
  const radius = Math.min((box.width * 0.2) / step, 1.75);
  const z = new Float32Array(81);
  for (const sign of [-1, 0, 1]) {
    const t = Math.max(0, Math.min(n - 1, Math.round(center + sign * radius)));
    for (let i = 0; i < 81; i++) z[i] += logits[t * 81 + i] / 3;
  }
  const max = Math.max(...z.subarray(0, 76));
  return { z, max, margin: max - Math.max(z[76], z[78], z[79]), center: z[80] };
}
