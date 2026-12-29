import { handPartitions } from './hand-cells.js';

// Compare local alternatives on a shared graph. Nodes are positions
// between ink fragments, so switching paths cannot double-read a stroke
// or leave a gap. Only score boxes on one of the proposed paths.
function select(line, paths, reader) {
  const edges = new Map();
  for (const path of paths) {
    for (const edge of path) edges.set(edge.from + ':' + edge.to, edge);
  }
  const end = paths[0].at(-1).to;
  const ordered = [...edges.values()].sort((a, b) => a.to - b.to);
  const boxes = ordered.map(({ box }) => box).filter(Boolean);
  if (ordered.length === paths[0].length) return boxes;

  // Recognition is cached per line and rectangle. Skip language scoring
  // until a single reading order has been chosen.
  const vision = reader(line, boxes, false);
  const best = new Float64Array(end + 1).fill(Infinity);
  const prev = [];
  best[0] = 0;
  let i = 0;
  for (const edge of ordered) {
    let cost = edge.cost * 0.29;
    if (edge.box) {
      const { confidence } = vision[i++];
      cost += 0.78 - confidence;
    }
    const score = best[edge.from] + cost;
    if (score < best[edge.to]) {
      best[edge.to] = score;
      prev[edge.to] = edge;
    }
  }
  const result = [];
  for (let node = end; node; node = prev[node].from) {
    if (prev[node].box) result.push(prev[node].box);
  }
  return result.reverse();
}

export function readHandLine(line, reader) {
  const paths = handPartitions(line, [1, 0.82, 1.25]);
  if (!paths[0].length) return [];
  const boxes = select(line, paths, reader);
  if (!boxes.length) return [];
  return reader(line, boxes).map((glyph, i) => ({ ...boxes[i], ...glyph }));
}
