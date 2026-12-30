import { powerBlocks } from './pen-weights.js';
const key = (c) => c.normalize('NFKC').replace(/[0-9]/g, '0');
function dense(p, rows, columns, banks) {
  const { w, bias } = p.layer(rows, columns, banks);
  return (x) => {
    const y = new Float32Array(rows);
    let i = 0;
    for (let r = 0; r < rows; r++) {
      let s = bias[r];
      for (let j = 0; j < columns; j++) s += x[j] * w[i++];
      y[r] = s;
    }
    return y;
  };
}
// The missing center is never an input. The first label represents an empty gap.
export function openGaps(bytes) {
  if (bytes.byteLength < 8) throw Error('Missing context model');
  const head = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = head.getUint16(4, true),
    count = head.getUint16(6, true);
  if (head.getUint32(0) !== 0x47415031 || n < 1000 || n > 1900 || count !== 13)
    throw Error('Invalid gap model');
  const names = [
    ...new TextDecoder('utf-16le', { fatal: true }).decode(bytes.subarray(8, 8 + 2 * n)),
  ];
  if (names.length !== n || new Set(names).size !== n) throw Error('Invalid gap alphabet');
  const prior = new Float32Array(Uint8Array.from(bytes.subarray(8 + 2 * n, 8 + 6 * n)).buffer);
  const numbers = new Map(names.map((c, i) => [c, i]));
  const p = powerBlocks(bytes.subarray(8 + 6 * n));
  const { w, bias } = p.layer(n, 64, count);
  const middle = dense(p, 144, 512, count),
    mix = dense(p, 144, 144, count),
    out = dense(p, 64, 144, count);
  p.end();
  function potential(ids) {
    const xx = new Float32Array(512);
    for (let j = 0; j < 8; j++) xx.set(w.subarray(64 * ids[j], 64 * (ids[j] + 1)), 64 * j);
    const x = middle(xx);
    for (let j = 0; j < 144; j++) {
      const a = x[j];
      x[j] = 0.5 * a * (1 + Math.tanh(0.7978845608 * (a + 0.044715 * a * a * a)));
    }
    const y = mix(x);
    let total = 0,
      ss = 0;
    for (let j = 0; j < 144; j++) {
      const a = (y[j] += x[j]);
      total += a;
      ss += a * a;
    }
    const mu = total / 144,
      sd = Math.sqrt(Math.max(0, ss / 144 - mu * mu) + 1e-5);
    for (let j = 0; j < 144; j++) y[j] = (y[j] - mu) / sd;
    const h = out(y);
    function score(i) {
      let z = bias[i];
      for (let j = 0; j < 64; j++) z += h[j] * w[i * 64 + j];
      return z;
    }
    const base = score(0);
    return (c) => {
      const i = numbers.get(key(c)) ?? 1;
      if (i < 2) return null;
      return [score(i) - base, prior[i] - prior[0]];
    };
  }
  return (cells) => {
    const seq = [],
      starts = [];
    for (const cell of cells) {
      const start = seq.length;
      if (cell && cell.text !== '\n') seq.push(numbers.get(key(cell.text)) ?? 1);
      starts.push([start, seq.length]);
    }
    return starts.map(([a, b]) => {
      let q;
      return (c) => {
        if (!q)
          q = potential(
            [a - 4, a - 3, a - 2, a - 1, b, b + 1, b + 2, b + 3].map((i) => seq[i] ?? 0),
          );
        return q(c);
      };
    });
  };
}
