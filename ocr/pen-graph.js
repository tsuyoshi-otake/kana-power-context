// Every node is a cut between occupied columns (rows for vertical writing).
// This identifies all cuts inside one white gap with the same node. A path
// covers the whole line, so a radical cannot be consumed by two neighbours.
import { handLattice } from './hand-cells.js';

import { unionCuts } from './hand-links.js';

export function alternatives(line, reader) {
  const old = handLattice(line).filter(e => e.box);
  const list = unionCuts(old, handLattice(line, true).filter(e => e.box));
  const optics = reader(
    line,
    list.map((e) => e.box),
    false,
  );
  // Use the existing shortlist for original alternative cuts. Keep the
  // extended list for newly proposed boxes, which have no cached context.
  return list.map((e,i) => ({ ...e, vision: i < old.length
    ? {...optics[i], scores: optics[i].scores.slice(0,10)} : optics[i] }));
}

export const head = (b) => b?.choices?.[0] ?? '';
export const horizontal = (b, v) => (v ? { x: b.y, y: b.x, width: b.height, height: b.width } : b);
const right = (b) => b.x + b.width;
const center = (b) => b.x + 0.5 * b.width;
export function alignment(box, ps, side) {
  let best,
    score = 0;
  for (const p of ps) {
    const delta = Math.abs(p.mid - center(box)) / side;
    if (delta > 0.46) continue;
    const width = Math.min(p.width, box.width) / Math.max(p.width, box.width);
    const value = (0.18 + 0.82 * width) * (0.5 + 0.5 * p.strength) * (1 - 2 * delta);
    if (value > score) {
      score = value;
      best = p;
    }
  }
  return best;
}

function region(line, a, b) {
  let x = line.w,
    y = line.h,
    r = 0,
    d = 0;
  for (let j = 0; j < line.h; j++)
    for (let i = a; i < b; i++)
      if (line.ink[j * line.w + i]) {
        x = Math.min(x, i);
        y = Math.min(y, j);
        r = Math.max(r, i + 1);
        d = Math.max(d, j + 1);
      }
  return x < r ? { x, y, width: r - x, height: d - y } : null;
}

// Both internal cuts and the unsplit span survive until the final path search.
export function propose(line, base, cells, initial, oldPeaks, real, extra) {
  if (!base.length) return;
  const v = line.vertical;
  const spans = base.map((b) => horizontal(b, v));
  const side = spans.map((b) => b.height).sort((a, b) => a - b)[Math.floor(0.7 * spans.length)];
  const w = v ? line.h : line.w,
    h = v ? line.w : line.h;
  const prefix = new Int32Array(w + 1);
  for (let u = 0; u < w; u++) {
    let count = 0;
    for (let y = 0; y < h; y++) if (line.ink[v ? u * h + y : y * w + u]) count++;
    prefix[u + 1] = prefix[u] + (count > 0);
  }
  const start = prefix[spans[0].x],
    end = prefix[right(spans.at(-1))];
  if (side < 3 || !(end > start)) return;
  const map = new Map();
  function put(original, source, info, forcedStart) {
    if (!original) return;
    const b = horizontal(original, v);
    const a = forcedStart ?? prefix[b.x],
      z = prefix[right(b)];
    if (!(a >= start && z <= end && z > a)) return;
    const key = a * (w + 1) + z;
    if (!map.has(key))
      map.set(key, { a, z, box: { x: b.x, y: b.y, width: b.width, height: b.height } });
    const edge = map.get(key);
    edge[source] = info;
    return edge;
  }
  let cursor = start;
  for (const [i, b] of base.entries()) {
    const q = put(b, 'base', b, cursor);
    if (!q) return;
    q.index = i;
    cursor = q.z;
  }
  for (const b of cells) put(b, 'raw', b);
  for (const b of initial) put(b, 'initial', b);
  for (const e of extra) put(e.box, 'opt', e);
  if (!v) {
    for (const b of spans) {
      const set = real.filter((p) => p.strength > 0.36 && p.mid >= b.x && p.mid < right(b));
      if (set.length < 2 || set.length > 5) continue;
      let l = b.x;
      for (const [i, p] of set.entries()) {
        const q = set[i + 1];
        let r = right(b);
        if (q) {
          const mid = (p.mid + p.width * 0.5 + q.mid - q.width * 0.5) / 2;
          let cost = Infinity;
          for (
            let cut = Math.max(l + 1, Math.round(p.mid), Math.floor(mid - side * 0.13));
            cut <= Math.min(right(b) - 1, Math.floor(q.mid), Math.ceil(mid + side * 0.13));
            cut++
          ) {
            let bridge = 0;
            for (let y = 0; y < h; y++) {
              const t = y * w + cut;
              if (line.ink[t] && line.ink[t - 1]) bridge++;
            }
            const loss = bridge + Math.abs(cut - mid) * 0.34;
            if (loss < cost) {
              cost = loss;
              r = cut;
            }
          }
        }
        if (r <= l) break;
        put(region(line, l, r), 'detected', p);
        l = r;
      }
    }
    for (const p of real) {
      if (p.strength < 0.45) continue;
      const covered = spans.filter((b) => Math.abs(center(b) - p.mid) < p.width * 0.56);
      if (covered.length < 2 || covered.length > 3) continue;
      const a = covered[0].x,
        b = right(covered.at(-1));
      if (b - a < 1.65 * p.width) put(region(line, a, b), 'detected', p);
    }
  }
  const paths = [...map.values()].sort((a, b) => a.z - b.z || a.a - b.a);
  const incoming = new Set([start]),
    outgoing = new Set([end]);
  for (const e of paths) if (incoming.has(e.a)) incoming.add(e.z);
  for (let i = paths.length - 1; i >= 0; i--)
    if (outgoing.has(paths[i].z)) outgoing.add(paths[i].a);
  const edges = paths.filter((e) => incoming.has(e.a) && outgoing.has(e.z));
  const nodes = [...new Set([start, ...edges.map((e) => e.z)])];
  const index = new Map(nodes.map((x, i) => [x, i]));
  for (const e of edges) {
    const b = e.box;
    e.from = index.get(e.a);
    e.to = index.get(e.z);
    e.first = e.index ?? spans.findIndex((q) => right(q) > b.x);
    e.last = e.index ?? spans.findLastIndex((q) => q.x < right(b));
    if (e.first < 0 || e.last < e.first) return;
    e.ink = alignment(b, oldPeaks, side);
    e.pen = e.detected ?? alignment(b, real, side);
  }
  return { edges, base, spans, side, vertical: v, nodes: nodes.length, real };
}

// A novel cut can expose a kanji that the line alphabet maps to the
// catch-all symbol. Read these upright crops with the large alphabet too.
export function verifyCuts(line, graph, reader) {
  const uncertain = graph.edges.filter(
    (e) =>
      !e.raw &&
      !e.opt &&
      e.pen &&
      e.pen.strength > 0.18 &&
      e.box.width > 0.33 * graph.side &&
      e.box.height > 0.34 * graph.side &&
      (e.pen.c === '□' || (e.detected && !/^[A-Za-z0-9]$/.test(e.pen.c))),
  );
  if (!uncertain.length) return;
  const batch = uncertain.slice(0, Math.ceil(graph.base.length * 0.6));
  const vision = reader(
    line,
    batch.map((e) => horizontal(e.box, graph.vertical)),
    false,
  );
  for (let j = 0; j < batch.length; j++) batch[j].checked = vision[j];
}
