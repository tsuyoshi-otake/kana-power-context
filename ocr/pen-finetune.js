// Decode a further update to both networks without modifying their original
// weights. Early cuts and their alternative readings remain available.
import { powerBlocks } from './pen-weights.js';
import { positionMap, unpack } from './hand-position.js';
import { project } from './hand-cells.js';
import { lineInput, emissions } from './hand-ctc.js';
import { config } from './hand-ctc-config.js';
import { upright } from './pen-adapt.js';
import { peaks } from './hand-consensus.js';
import { openCTC } from './hand-ctc-net.js';

function update(raw, block) {
  const delta = block.layer(raw.rows, raw.cols, block.passes);
  for (let i = 0; i < raw.w.length; i++) raw.w[i] += delta.w[i];
  raw.bias = delta.bias;
}
export async function openFine(read, base, bytes, lineOnly = false) {
  if (
    bytes.length !== 364692 ||
    new DataView(bytes.buffer, bytes.byteOffset).getUint32(0) !== 0x54554e31
  )
    throw Error('Invalid tuned model');
  const alpha =
    config.alphabet + new TextDecoder('utf-16le', { fatal: true }).decode(bytes.subarray(4, 1084));
  const labels = [...alpha];
  if (labels.length !== 922 || new Set(labels).size !== 922) throw Error('Invalid line alphabet');
  const prior = powerBlocks(base),
    copy = powerBlocks(base);
  const packed = powerBlocks(bytes.subarray(1084));
  packed.passes = 5;
  const net = await openCTC(
    read,
    lineOnly ? null : prior.update,
    (raw) => {
      copy.update(raw);
      update(raw, packed);
    },
    lineOnly,
  );
  if (lineOnly) {
    // SEQ2 supplies its own head. The cell detector is unused on this path.
    copy.end();
    return { net, labels };
  }
  prior.end();
  copy.end();
  packed.passes = 6;
  const detector = unpack().map((parent) => {
    const raw = { ...parent, w: parent.w.slice() };
    update(raw, packed);
    return raw;
  });
  const extra = packed.layer(922, 180, 6);
  packed.end();
  const infer = net.projection(extra);
  return {
    net,
    infer,
    labels,
    visit: (line, cells, g) => measure(line, cells, g, { net, detector, infer, labels }),
  };
}
const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
const views = [
  [21.75, 1.25, 0],
  [19.5, 1.5, 2],
  [24, 1.11, 1],
];
// Map an upright vertical cell into the line reader's horizontal strip.
function remap(box, tiles, cells) {
  if (!tiles) return [box.x, box.width];
  let best = 0,
    span;
  for (let i = 0; i < cells.length; i++) {
    const b = cells[i],
      t = tiles[i];
    const shared = Math.min(b.y + b.height, box.x + box.width) - Math.max(b.y, box.x);
    const q = shared / Math.max(1, b.height + box.width - shared);
    if (q > best) {
      best = q;
      span = [t.x, t.width];
    }
  }
  return best > 0.58 ? span : null;
}
function vector(frames, x) {
  const avg = new Float32Array(180);
  for (const { hidden, step, pad } of frames) {
    const u = clamp((x / step + pad) * 0.25 - 0.5, 0, hidden.length / 180 - 1);
    const left = Math.floor(u),
      r = u - left,
      a = 180 * left,
      b = Math.min(a + 180, hidden.length - 180);
    let sum = 0,
      ss = 0;
    for (let j = 0; j < 180; j++) {
      const y = hidden[a + j] * (1 - r) + hidden[b + j] * r;
      sum += y;
      ss += y * y;
    }
    const norm = frames.length * Math.sqrt(Math.max(1e-8, ss - (sum * sum) / 180));
    for (let j = 0; j < 180; j++)
      avg[j] += (hidden[a + j] * (1 - r) + hidden[b + j] * r - sum / 180) / norm;
  }
  return avg;
}
function nearest(span, ps, side) {
  const [x, width] = span;
  let peak,
    quality = 0;
  for (const p of ps) {
    const d = Math.abs(p.mid - x - width / 2) / side;
    const rel = Math.min(width, p.width) / Math.max(width, p.width);
    const q = (1 - 2.55 * d) * (0.48 + 0.52 * rel);
    if (q > quality) {
      quality = q;
      peak = p;
    }
  }
  if (!peak) return null;
  return { quality, c: peak.c, strength: peak.strength, scores: [...peak.scores] };
}
function location(e, g, grid) {
  const { x, width } = e.box;
  const step = grid.step;
  function peak(u, c, range) {
    let out = grid.at(u, c);
    for (let i = 1; i <= range; i++)
      out = Math.max(out, grid.at(u - step * i, c), grid.at(u + step * i, c));
    return out;
  }
  const middle = x + width / 2;
  let valley = 0,
    other = 0,
    common = 0;
  for (let t = x + 0.18 * width; t < x + 0.83 * width; t += step) {
    valley = Math.max(valley, grid.at(t, 0));
    if (Math.abs(t - middle) > 0.19 * g.side) other = Math.max(other, grid.at(t, 1));
    common = Math.max(common, grid.at(t, 1));
  }
  const left = e.from === 0 ? 0.85 : peak(x, 0, 2);
  const right = e.to === g.nodes - 1 ? 0.85 : peak(x + width, 0, 2);
  const cls = Array.from({ length: 5 }, (_, j) => peak(middle, 3 + j, 1));
  return { left, right, center: peak(middle, 1, 1), valley, other, common, cls };
}
function measure(line, cells, g, { net, detector, infer, labels }) {
  const geometry = project(line);
  const grid = geometry && positionMap(line, geometry, false, detector);
  const up = line.vertical ? upright(line, cells) : null;
  const frames = [];
  if (!line.vertical || up)
    for (const args of views) {
      const frame = lineInput(up?.sheet ?? line, up?.tiles ?? cells, ...args);
      if (!frame) continue;
      const { hidden, out } = net.fine(frame.x, frame.width);
      frames.push({ hidden, step: frame.step, pad: frame.pad, sequence: emissions(out, frame) });
    }
  const ps = peaks(frames.map((t) => t.sequence));
  const vectors = [];
  const row = g.edges.map((e) => {
    const pos = grid ? location(e, g, grid) : null;
    const span = frames.length && remap(e.box, up?.tiles, cells);
    if (!span) return { pos };
    const [x, width] = span;
    const p = nearest(span, ps, g.side);
    const index = vectors.push(vector(frames, x + width / 2)) - 1;
    return { pos, p, index };
  });
  const score = infer(vectors);
  for (const r of row)
    if (r.index !== undefined) {
      const base = 922 * r.index;
      let best = -Infinity;
      for (let j = 2; j < 922; j++) if (score[base + j] > best) best = score[base + j];
      const keep = [];
      let sum = 0;
      for (let j = 2; j < 922; j++) {
        const v = score[base + j];
        sum += Math.exp(v - best);
        if (v > best - 9) keep.push([labels[j], v]);
      }
      keep.sort((a, b) => b[1] - a[1]);
      r.extra = keep.slice(0, 18);
      r.prob = 1 / sum;
    }
  return row;
}
