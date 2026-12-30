import { preset } from './pen-preset.js';
import { enhance } from './pen-lines.js';
import { linear } from '../web/models.js?v=4';
import { supportFor, extendHan } from './hand-links.js';
import { revisit } from './hand-choose.js';
import { features } from './pen-features.js';
import { powerBlocks } from './pen-weights.js';
import { propose, horizontal, verifyCuts } from './pen-graph.js';

const relu = (x) => Math.max(0, x);
export function pathScore(bytes) {
  const blocks = powerBlocks(bytes);
  const layers = [
    blocks.layer(90, 152, 15),
    blocks.layer(50, 90, 15),
    blocks.layer(20, 50, 15),
    blocks.layer(1, 20, 15),
  ];
  blocks.end();
  return (vector) => {
    let x = Float32Array.from(vector, (x) => Math.round(Math.max(-127, Math.min(127, x * 48))) / 48);
    for (const layer of layers) x = linear(x, layer, layer.rows === 1 ? undefined : relu);
    return x[0];
  };
}

// Keep one complete covering of the ink. Unlike a greedy per-cell edit,
// two connected fragments can displace a single box and vice versa.
export function path(graph) {
  const scores = new Float64Array(graph.nodes).fill(-Infinity);
  scores[0] = 0;
  const back = [];
  for (const e of graph.edges) {
    const z = scores[e.from] + e.list[0].score;
    if (z > scores[e.to]) {
      scores[e.to] = z;
      back[e.to] = e;
    }
  }
  const selected = [];
  for (let i = graph.nodes - 1; i > 0; ) {
    const edge = back[i];
    if (!edge) return null;
    selected.push(edge);
    i = edge.from;
  }
  return selected.reverse();
}

export function rerank(
  line,
  base,
  cells,
  initial,
  ps,
  adapted,
  extra,
  reader,
  counts,
  score,
  lex,
  classifier,
  visit,
  context,
) {
  const graph = propose(line, base, cells, initial, ps, adapted, extra);
  if (!graph) return base;
  verifyCuts(line, graph, reader);
  for (const e of graph.edges) {
    e.links = supportFor(graph, e, reader, counts);
    extendHan(e, reader.language.symbols);
    const values = features(line, graph, e, reader, counts);
    if (!values.length) return base;
    e.list = values
      .map(({ c, vector }) => ({ c, score: score(vector) - (e.links?.get(c)?.cost ?? 0) }))
      .sort((a, b) => b.score - a.score);
  }
  return finish(graph, base, reader, counts, lex, line, {
    classifier,
    context,
    settings: preset,
    tuned: preset.disabled ? undefined : visit?.(line, cells, graph),
  });
}

export function finish(graph, base, reader, counts, lex, line, options) {
  const selected = enhance(graph, line, reader, counts, lex, path, revisit, options);
  if (!selected) return base;

  const out = [];
  for (const e of selected) {
    const b = e.base ?? e.raw ?? e.initial ?? e.opt?.vision;
    if (!e.list[0].c) continue;
    const choices = e.list
      .map((q) => q.c)
      .filter(Boolean)
      .slice(0, 5);
    const confidence = 1 / e.list.reduce((p, q) => p + Math.exp(q.score - e.list[0].score), 0);
    const { x, y, width, height } = horizontal(e.box, graph.vertical);
    out.push({ x, y, width, height, plain: b?.plain ?? choices[0], confidence, choices });
  }
  return out.length ? out : base;
}
