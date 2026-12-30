// Second readout of the same 768 visual activations. The 6,359 rows
// retain the signed power weights. A constant per row centers the kernel,
// and a scale equalizes its L2 norm. No transcript is used at runtime.
import { opticalHead } from './hand-review-data.js';
import { crop } from './layout.js';
let parameters;
function readout() {
  if (parameters) return parameters;
  const params = new Float32Array(
    Uint8Array.from(atob(opticalHead), (c) => c.charCodeAt(0)).buffer,
  );
  if (params.length !== 6359 * 3) throw Error('Invalid handwritten readout');
  parameters = params;
  return parameters;
}
export function weakInk(line, b) {
  if (!b.scores || b.scores.length <= 4) return false;
  const id = b.scores[0].id;
  return (
    id < 6359 &&
    (id >= 2965 || b.confidence < 0.55) &&
    Math.min(b.width, b.height) > line.scale * 0.38
  );
}
export function adjust(b, raw, total, names) {
  const params = readout();
  const floor = b.scores.at(-1).score;
  const old = new Map(b.scores.map(({ id, score }) => [id, score]));
  const pool = [];
  let peak = -Infinity;
  for (let id = 0; id < 6359; id++) {
    const value = raw[id] * params[3 * id] + total * params[3 * id + 1];
    const base = old.get(id) ?? floor;
    const score = 0.5 * base + 0.5 * value + params[3 * id + 2];
    if (score > peak) peak = score;
    if (old.has(id) || score >= peak - 3.5) pool.push({ id, score });
  }
  for (const q of b.scores) if (q.id >= 6359) pool.push(q);
  const scores = pool.sort((a, b) => b.score - a.score || a.id - b.id).slice(0, 48);
  const confidence =
    1 / scores.slice(0, 16).reduce((s, x) => s + Math.exp(x.score - scores[0].score), 0);
  const choices = scores.slice(0, 5).map((q) => names[q.id]);
  return { ...b, plain: choices[0], choices, scores, confidence };
}
export function reviewed(line, cells, reader) {
  return cells.map((b) => {
    if (!weakInk(line, b)) return b;
    const p = crop(line, b);
    if (!p) return b;
    const { raw, total } = reader.kanji(p.big);
    return adjust(b, raw, total, reader.language.symbols);
  });
}
