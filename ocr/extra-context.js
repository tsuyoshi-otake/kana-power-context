import { powerBlocks } from './pen-weights.js';
import { detail } from './ink-detail.js';
function header(data, magic) {
  if (data.byteLength < 8) throw Error('Missing extra model');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const n = view.getUint16(4, true),
    banks = view.getUint16(6, true);
  if (view.getUint32(0) !== magic || n < 1000 || n > 1900 || banks !== (magic === 0x434c5a31 ? 9 : 6))
    throw Error('Invalid extra model');
  const names = [...new TextDecoder('utf-16le', { fatal: true }).decode(data.subarray(8, 8 + 2 * n))];
  if (names.length !== n || new Set(names).size !== n) throw Error('Invalid extra alphabet');
  const ids = new Map(names.map((c, i) => [c, i]));
  return { names, ids, n, banks };
}
function block(net, p, m, n, banks) {
  const layer = p.layer(m, n, banks),
    apply = net.projection(layer);
  return (rows) => {
    const x = apply(rows);
    for (let i = 0; i < x.length; i++) x[i] += layer.bias[i % m];
    return rows.map((_, i) => x.subarray(i * m, (i + 1) * m));
  };
}
const token = (c) => c.normalize('NFKC').replace(/[0-9]/g, '0');
export function cloze(net, data) {
  const { ids, n, banks } = header(data, 0x434c5a31);
  const freq = new Float32Array(Uint8Array.from(data.subarray(8 + 2 * n, 8 + 6 * n)).buffer);
  const p = powerBlocks(data.subarray(8 + 6 * n));
  const embedding = p.layer(n, 128, banks).w;
  const window = block(net, p, 176, 1280, banks),
    mix = block(net, p, 176, 176, banks),
    emit = block(net, p, n, 176, banks);
  p.end();
  function run(chars) {
    const source = chars.map((c) => ids.get(token(c)) ?? 1);
    // The center is excluded from both sides. No clean text is required at inference.
    const vectors = source.map((_, i) => {
      const a = new Float32Array(1280);
      let j = 0;
      for (let k = -5; k <= 5; k++)
        if (k) {
          const b = (source[i + k] ?? 0) * 128;
          a.set(embedding.subarray(b, b + 128), j);
          j += 128;
        }
      return a;
    });
    const z = window(vectors);
    for (const row of z)
      for (let i = 0; i < 176; i++) {
        const t = row[i];
        row[i] = 0.5 * t * (1 + Math.tanh(0.79788456 * (t + 0.044715 * t * t * t)));
      }
    const y = mix(z);
    for (const [i, row] of y.entries()) {
      let sum = 0,
        ss = 0;
      for (let j = 0; j < 176; j++) {
        const v = (row[j] += z[i][j]);
        sum += v;
        ss += v * v;
      }
      const mu = sum / 176,
        std = Math.sqrt(Math.max(0, ss / 176 - mu * mu) + 1e-5);
      for (let j = 0; j < 176; j++) row[j] = (row[j] - mu) / std;
    }
    return emit(y).map((row) => (c, discount) => {
      const id = ids.get(token(c));
      return !id || id < 2 ? null : row[id] - discount * freq[id];
    });
  }
  return (cells) => {
    if (!cells.length || cells.length > 4096) return [];
    return run(cells.map((a) => a.text));
  };
}
export function penDetail(net, data) {
  const { ids, n, banks, names } = header(data, 0x44544c31);
  const p = powerBlocks(data.subarray(8 + 2 * n));
  const classify = block(net, p, n, 729, banks);
  p.end();
  return (gray, w, h, cells) => {
    const result = [];
    for (let i = 0; i < cells.length; i += 256) {
      const inputs = cells.slice(i, i + 256).map((c) => detail(gray, w, h, c.box));
      for (const row of classify(inputs)) {
        const top = [];
        for (let j = 0; j < row.length; j++) {
          if (top.length === 8 && row[j] <= row[top[7]]) continue;
          let m = top.length;
          while (m > 0 && row[j] > row[top[m - 1]]) {
            top[m] = top[m - 1];
            m--;
          }
          top[m] = j;
          if (top.length > 8) top.pop();
        }
        result.push({
          labels: top.map((j) => names[j]),
          scores: top.map((j) => row[j]),
          get: (c) => row[ids.get(c)],
        });
      }
    }
    return result;
  };
}
export function pageGray(rgba, w, h) {
  const gray = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
    const a = rgba[j + 3] / 255;
    gray[i] = Math.round(
      255 * (1 - a) + a * (rgba[j] * 0.299 + rgba[j + 1] * 0.587 + rgba[j + 2] * 0.114),
    );
  }
  return gray;
}
