// Training-only representation. Each candidate is one labelled arc in the graph.
import { features } from '../ocr/pen-features.js';
import { head, propose, verifyCuts } from '../ocr/pen-graph.js';

export function samples(line, base, cells, initial, peaks, adapted, extra, reader, counts) {
  const graph = propose(line, base, cells, initial, peaks, adapted, extra);
  if (!graph) return null;
  verifyCuts(line, graph, reader);
  const arcs = [];
  for (const e of graph.edges) {
    const list = features(line, graph, e, reader, counts);
    for (const { c, vector } of list) arcs.push({ c, vector, e });
  }
  if (!arcs.length) return null;
  const n = arcs[0].vector.length;
  const out = Buffer.allocUnsafe(12 + (8 + n) * arcs.length);
  out.writeUInt32LE(n, 0);
  out.writeUInt32LE(arcs.length, 4);
  out.writeUInt32LE(graph.nodes, 8);
  let pos = 12;
  for (const { c, vector, e } of arcs) {
    out.writeUInt16LE(e.from, pos);
    out.writeUInt16LE(e.to, pos + 2);
    out.writeUInt16LE(c ? c.charCodeAt(0) : 0, pos + 4);
    const def = e.base ? (head(e.base) === c ? 2 : 1) : 0;
    out.writeUInt16LE(def, pos + 6);
    pos += 8;
    for (let t = 0; t < n; t++) {
      const value = vector[t];
      if (!Number.isFinite(value)) throw new Error('Invalid feature ' + t);
      out[pos++] = Math.round(Math.min(127, Math.max(-127, value * 48)));
    }
  }
  return out;
}
