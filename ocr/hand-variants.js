import { handLattice } from './hand-cells.js';
const han = (c) => /^\p{Script=Han}$/u.test(c);
const kata = (c) => /^[ァ-ヺー]$/u.test(c);
const voiced = /[\u3099\u309a]/u;

// A sharp score alone can reward a detached radical or an isolated
// voicing mark. Keep the original aspect and baseline alongside the
// visual alternatives. The width here advances along the writing axis.
function candidates(e, vertical, v, trustPosition = true) {
  let value = -0.25 * e.cost - (e.extra ? 0.06 : 0);
  // Compare cuts at the predicted boundary and centre. Narrow Latin
  // runs are split in a later pass, so avoid rewarding each stroke here.
  if (trustPosition && e.center !== undefined) {
    // A strongly recognized kanji can have the same profile as a narrow
    // Latin character. Let the optical evidence override the script prior.
    const latin = v?.confidence > 0.8 && han(v.plain) ? 0.19 : 0.55;
    value += 0.62 * (e.bound - 0.8) + 0.26 * (e.center - 0.78) - latin * e.latin + 0.13 * e.stop;
  }
  if (!v) return [{ ch: '', value }];
  const { box, side } = e;
  const w = (vertical ? box.height : box.width) / side;
  const h = (vertical ? box.width : box.height) / side;
  const gap = (e.gap ?? 0) / side;
  const bar = h < 0.4 && w > Math.max(0.36, 2.4 * h) && Math.abs(e.low ?? 0) < 0.28;
  if (e.mark)
    return [
      {
        ch: e.mark,
        value: value + 0.12 - (gap < 0.05 ? 0.1 : 0) - ((e.low ?? 0) < 0.23 ? 0.08 : 0),
      },
    ];
  const raw = v.scores?.[0]?.score ?? 8.5;
  value += 0.03 * Math.max(-3, Math.min(4, raw - 8.5));
  if (e.from) value -= 0.7 * Math.max(0, 0.1 - gap);
  if (voiced.test(v.plain?.normalize('NFD') ?? '')) value += 0.13;
  if (bar) return [{ ch: 'ー', value: value + 0.05 }];
  value += v.confidence - 0.79 - 0.5 * Math.max(0, 0.54 - w / h);
  if (Math.max(w, h) < 0.4) value -= 0.23;
  const list = [];
  const choices = v.choices?.length ? v.choices : [v.plain ?? ''];
  for (let k = 0; k < Math.min(5, choices.length); k++) {
    const ch = choices[k];
    const diff = raw - (v.scores?.[k]?.score ?? raw);
    if (diff > 3.6) break;
    const isHan = han(ch);
    if (k && !isHan && !kata(ch)) continue;
    const shape = isHan ? 0.05 - Math.max(0, 0.67 - w / h, w / h - 1.42) * 0.325 : 0;
    list.push({ ch, value: value - 0.105 * diff + shape });
  }
  return list;
}

// The centre of a single glyph may be entirely white. If a full-size
// optical match spans that valley with very high confidence, compare the
// competing sub-boxes using the same geometric and optical terms alone.
function ambiguousCenters(edges, vision, vertical) {
  const intervals = [];
  let i = 0;
  for (const e of edges) {
    if (!e.box) continue;
    const v = vision[i++];
    if (e.to - e.from < 2 || !(e.center < 0.32) || v.confidence < 0.95 || e.mark) continue;
    const w = (vertical ? e.box.height : e.box.width) / e.side;
    const h = (vertical ? e.box.width : e.box.height) / e.side;
    if (w >= 0.7 && w <= 1.4 && h >= 0.55 && h <= 1.4) intervals.push(e);
  }
  return intervals;
}

// The best suffix only depends on the latest character. Merge equivalent
// states at every fragment boundary. No glyph is emitted here; the full
// line decoder receives the selected boxes and all their original scores.
function select(edges, vertical, vision, pair) {
  const ambiguous = ambiguousCenters(edges, vision, vertical);
  const states = [new Map([['', { ch: '', score: 0 }]])];
  let index = 0;
  for (const edge of edges) {
    const glyph = edge.box ? vision[index++] : null;
    if (!states[edge.from]) continue;
    const out = (states[edge.to] ??= new Map());
    const trustPosition = !ambiguous.some((full) => full.from <= edge.from && full.to >= edge.to);
    for (const { ch, value } of candidates(edge, vertical, glyph, trustPosition)) {
      for (const prev of states[edge.from].values()) {
        const link =
          pair && han(ch) && han(prev.ch)
            ? 0.18 * pair(prev.ch, ch)
            : kata(ch) && kata(prev.ch)
              ? 0.15
              : 0;
        const score = prev.score + value + link;
        if (score > (out.get(ch)?.score ?? -Infinity)) out.set(ch, { ch, score, prev, edge });
      }
    }
  }
  let state;
  for (const item of states.at(-1).values()) if (!state || item.score > state.score) state = item;
  const boxes = [];
  while (state.prev) {
    if (state.edge.box) boxes.push(state.edge.box);
    state = state.prev;
  }
  return boxes.reverse();
}

export function readHandLine(line, reader) {
  const edges = handLattice(line);
  const boxes = edges.map((e) => e.box).filter(Boolean);
  if (!boxes.length) return [];
  const chosen = edges.every((e, i) => !i || edges[i - 1].to !== e.to)
    ? boxes
    : select(edges, line.vertical, reader(line, boxes, false), reader.pair);
  if (!chosen.length) return [];
  return reader(line, chosen).map((glyph, i) => ({ ...chosen[i], ...glyph }));
}
