import { powerBlocks } from './pen-weights.js';
import { ribbon, tile } from './ribbon.js';

function layer(net, block, out, input, banks, relu = true) {
  const p = block.layer(out, input, banks),
    run = net.projection(p);
  return (rows) => {
    const a = run(rows);
    for (let i = 0; i < a.length; i++) {
      const z = a[i] + p.bias[i % out];
      a[i] = relu ? Math.max(0, z) : z;
    }
    return a;
  };
}
function views(data, dim) {
  const out = [];
  for (let i = 0; i < data.length; i += dim) out.push(data.subarray(i, i + dim));
  return out;
}
function near(data, dim, d) {
  const zero = new Float32Array(data.length + dim * d * 2);
  zero.set(data, d * dim);
  const out = [],
    n = data.length / dim;
  for (let i = 0; i < n; i++) {
    const v = new Float32Array(dim * 3);
    for (let j = 0; j < 3; j++) {
      const s = (i + j * d) * dim;
      v.set(zero.subarray(s, s + dim), j * dim);
    }
    out.push(v);
  }
  return out;
}
// Apply valid 3x3 convolutions through the same SIMD kernel as CTC.
function patches(inputs, side, c) {
  const result = [],
    L = side - 2;
  const scratch = new Float32Array(inputs.length * L * L * 9 * c);
  let p = 0;
  for (const x of inputs) {
    for (let i = 0; i < L; i++)
      for (let j = 0; j < L; j++) {
        const start = p;
        for (let k = 0; k < 3; k++) {
          let a = ((i + k) * side + j) * c;
          for (let q = 0; q < 3 * c; q++) scratch[p++] = x[a++];
        }
        result.push(scratch.subarray(start, p));
      }
  }
  return result;
}
const sigmoid = (v) => 1 / (1 + Math.exp(-v));
export function openVision(net, labels, raw) {
  if (!raw || raw.length < 8) throw Error('Missing optical weights');
  const h = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const n = h.getUint16(4, true),
    banks = h.getUint16(6, true);
  if (h.getUint32(0) !== 0x56495331 || n !== labels.length || n > 2048 || n < 922 || banks !== 10)
    throw Error('Invalid optical weights');
  const block = powerBlocks(raw.subarray(8));
  const stem = layer(net, block, 96, 250, banks),
    local = layer(net, block, 80, 288, banks),
    wide = layer(net, block, 48, 240, banks),
    emit = layer(net, block, 1, 144, banks, false);
  const edges = layer(net, block, 40, 81, banks),
    strokes = layer(net, block, 64, 360, banks),
    combine = layer(net, block, 208, 576, banks, false),
    project = layer(net, block, n, 208, banks, false);
  block.end();
  const ids = new Map(labels.map((c, i) => [c, i]));
  function lengths(grid, features) {
    const inputs = [];
    for (let j = 0; j < features.length; j += 187) {
      const row = new Float32Array(250);
      row.set(features.subarray(j, j + 187));
      const x = inputs.length * 63;
      for (let k = 0; k < 63; k++) row[187 + k] = grid[x + k] / 64;
      inputs.push(row);
    }
    return emit(near(wide(near(local(near(stem(inputs), 96, 1)), 80, 2)), 48, 1));
  }
  function classify(tiles) {
    const a = views(edges(patches(tiles, 7, 9)), 1000);
    const b = views(strokes(patches(a, 5, 40)), 576);
    const vectors = views(combine(b), 208);
    for (const row of vectors) {
      let sum = 0;
      for (const v of row) sum += v * v;
      const scale = 1 / Math.sqrt(Math.max(1e-10, sum));
      for (let i = 0; i < 208; i++) row[i] *= scale;
    }
    return views(project(vectors), n);
  }
  function assess(frame, x, events, prepared) {
    const { vertical, width, pad, step } = frame;
    if (x.length !== (width / 4) * 187) throw Error('Bad optical feature shape');
    const grid = prepared ?? ribbon(frame);
    const weights = lengths(grid, x);
    const density = Array.from(weights, sigmoid);
    const count = density.reduce((a, b) => a + b, 0);
    const extra = new Map(events.map((p) => [p.t, p]));
    for (let t = 0; t < density.length; t++) {
      if (
        density[t] < 0.15 ||
        density[t] < (density[t - 1] || 0) ||
        density[t] <= (density[t + 1] || 0)
      )
        continue;
      if (!extra.has(t))
        extra.set(t, {
          mid: (4 * t + 2 - pad) * step,
          t,
          gap: -4,
          prob: 0,
          c: '□',
          ranks: [],
          fresh: true,
        });
    }
    const row = [...extra.values()].sort((a, b) => a.t - b.t);
    const result = [];
    for (let i = 0; i < row.length; i += 64) {
      const part = row.slice(i, i + 64);
      const scores = classify(part.map((p) => tile(grid, p.t, vertical)));
      for (const [j, p] of part.entries()) {
        const z = scores[j],
          t = p.t;
        const hot = [];
        for (let k = 2; k < n; k++) {
          if (hot.length === 8 && z[k] <= z[hot[7]]) continue;
          let a = hot.length;
          while (a && z[k] > z[hot[a - 1]]) a--;
          hot.splice(a, 0, k);
          if (hot.length > 8) hot.pop();
        }
        const used = new Set(hot);
        for (const [c] of p.ranks) if (c !== '□') used.add(ids.get(c));
        const top = z[hot[0]];
        const other = [...used].map((k) => [labels[k], z[k] - top]);
        const mass = density[t] + 0.45 * ((density[t - 1] || 0) + (density[t + 1] || 0));
        result.push({ ...p, other, top, local: weights[t], mass });
      }
    }
    return { events: result, count };
  }
  return { assess, classify, lengths };
}
