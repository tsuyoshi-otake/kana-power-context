import { pressure } from './emission.js';
import { decodeInk } from './stream-vote.js';
import { words, optical, joint } from './stream-words.js';
import { align, readSequence, streamCells } from './stream-consensus.js';
const han = (c) => /^[一-龯々]$/u.test(c);
const kana = (c) => /^[ァ-ヶぁ-ゖー]$/u.test(c);
const alpha = (c) => /^[0-9a-zA-Z]$/.test(c);
const mark = (c) => /^[。、.,・]$/.test(c);
const type = (c) => (han(c) ? 1 : kana(c) ? 2 : alpha(c) ? 3 : mark(c) ? 4 : 5);
const key = (c) => c.choices[0];
const clip = (x, l, r) => Math.max(l, Math.min(r, x));
function adjust(cells, pair, counts, left, right, a, b) {
  const near = (c, x) => (x ? pair(c, x) * 0.53 + Math.min(2.5, counts(c, x)) * 0.52 : 0);
  const score = (c) => near(left, c) + near(c, right);
  return clip(score(b) - score(a), -3, 3);
}
export function assignments(cells, seq, line, side) {
  const loc = (c) => (line.vertical ? c.y + c.height / 2 : c.x + c.width / 2);
  const pos = (c) => Math.max(c.width, c.height) / side;
  const direct = streamCells(seq, line, side);
  const base = cells.map((b, i) => ({ b, i, mid: loc(b), size: pos(b), c: key(b) }));
  return align(
    base,
    seq.map((p, i) => ({ ...p, cell: direct[i], i })),
    (a, p) => {
      const d = Math.abs(a.mid - p.mid) / side;
      if (d > 0.85) return -1;
      const similarity =
        a.c === p.c ? 1.6 : a.b.choices.includes(p.c) || p.ranks.some((r) => r[0] === a.c) ? 0.48 : 0;
      return 1.57 - 3.05 * d + similarity + (p.c === '□' && han(a.c) ? 0.54 : 0);
    },
  );
}
export function blend(cells, observation, line, pair, counts, options = {}) {
  if (!observation?.views?.length) return options.solo ? [] : cells;
  const { side } = observation;
  if (options.solo && options.context)
    return streamCells(
      decodeInk(observation, { lex: options.lex, counts, context: options.context }, options),
      line,
      side,
    );
  let seq = readSequence(observation, options);
  if (options.solo && options.word) seq = optical(seq, options.lex, options);
  if (options.solo) return streamCells(seq, line, side);
  if (!seq.length || !cells.length || seq.length > 400 || cells.length > 400) return cells;
  const { replace = 0, insert = 0, remove = 0, lang = 0.4, details } = options;
  const lengthBias = pressure(observation, cells.length);
  const trust = options.trust ?? 0;
  const path = assignments(cells, seq, line, side);
  const result = [];
  const hints = new Map();
  const v = line.vertical;
  const solid = ([a, p]) => (a && p && (a.c === p.c || (han(a.c) && p.c === '□')) ? 1 : 0);
  const matched = path.reduce((s, t) => s + solid(t), 0);
  const quality = matched / Math.max(seq.length, cells.length);
  const isHan = (c) => (han(c) ? 1 : 0);
  for (let t = 0; t < path.length; t++) {
    const [a, p] = path[t];
    const prev = path[t - 1],
      next = path[t + 1];
    const edges = (prev ? solid(prev) : 0.5) + (next ? solid(next) : 0.5);
    const left = prev?.[0]?.c ?? '',
      right = next?.[0]?.c ?? '';
    if (a && p) {
      const { c, b } = a;
      hints.set(b, p);
      if (c === p.c || p.c === '□') {
        result.push(b);
        continue;
      }
      const index = b.choices.indexOf(p.c);
      const old = p.ranks.find(([x]) => x === c)?.[1] ?? 0;
      const same = type(c) === type(p.c);
      const match = Math.abs(a.mid - p.mid) / side;
      const evidence = adjust(cells, pair, counts, left, right, c, p.c);
      const z =
        3.5 * p.prob +
        1.3 * p.agree +
        0.09 * Math.min(8, p.gap) +
        0.47 * quality +
        0.14 * edges +
        (index === 1 ? 1.15 : index > 1 ? 0.72 : 0) +
        (same ? 0.25 : 0) +
        lang * evidence -
        2.1 * b.confidence -
        1.25 * match -
        0.55 * isHan(c) -
        0.38 * isHan(p.c) -
        1.35 * old -
        (v ? 0.75 : 0);
      details?.('replace', z, a, p, { index, old, same, match, edges, quality, evidence, v });
      const separate = options.separate
        ? (index < 0 ? 1.83 : index === 1 ? -0.62 : 0) +
          (old < 0.02 ? 0.38 : -0.62) +
          (evidence < 0 ? -0.38 : 0.2) +
          (match > 0.19 ? 0.44 : 0) +
          (same ? 0 : 0.29)
        : 0;
      const boost =
        trust *
        (0.38 * (v ? 1 : 0) +
          0.44 * clip((p.prob - 0.27) * 2.5, -0.4, 1) +
          0.33 * (index > 0 ? 1 : 0) -
          0.38 * Number(b.confidence > 0.97));
      if (z + separate + boost >= 3.96 - replace) {
        result.push({
          ...b,
          choices: [p.c, ...b.choices.filter((c) => c !== p.c)].slice(0, 5),
          confidence: p.prob,
        });
      } else result.push(b);
    } else if (p) {
      if (p.c === '□') continue;
      const low = prev?.[0],
        high = next?.[0];
      const space = Math.min(low ? (p.mid - low.mid) / side : 1, high ? (high.mid - p.mid) / side : 1);
      const z =
        2.75 * p.prob +
        1.2 * p.agree +
        0.09 * Math.min(8, p.gap) +
        0.58 * quality +
        0.32 * edges +
        0.65 * clip(space, 0, 1) -
        (p.c === left || p.c === right ? 0.65 : 0) -
        (v ? 0.8 : 0);
      details?.('insert', z, a, p, { space, edges, quality, v });
      const narrow = alpha(p.c) || mark(p.c);
      const room = Math.max(0.2, (options.separate ? 0.63 : 0.23) - trust * (narrow ? 0.3 : 0.1));
      const consistent =
        (alpha(p.c) && (alpha(left) || alpha(right))) ||
        ((p.c === '、' || p.c === '。') && (kana(left) || han(left)));
      const extraCost =
        (options.guard || 0) *
        ((narrow && !consistent ? 0.51 : 0) +
          (space < 0.57 ? 0.58 : 0) +
          (p.agree < 0.62 ? 0.48 : 0) +
          (lengthBias < 0.05 ? 0.24 : 0));
      if (z + lengthBias + trust * (v ? 0.48 : 0) - extraCost >= 4.95 - insert && space > room)
        result.push(p.cell);
    } else {
      const { b, c, size } = a;
      const low = prev?.[1],
        high = next?.[1];
      const gap = Math.min(
        low ? Math.abs(a.mid - low.mid) / side : 1,
        high ? Math.abs(a.mid - high.mid) / side : 1,
      );
      const z =
        0.57 * edges +
        0.7 * quality +
        1.42 * (1 - b.confidence) +
        1.8 * clip(1 - size, 0, 0.7) +
        1.6 * clip(0.7 - gap, 0, 0.7) -
        (mark(c) ? 0.5 : 0) -
        (v ? 0.65 : 0);
      details?.('remove', z, a, p, { size, gap, edges, quality, v });
      const cost = options.separate
        ? (v ? -1.45 : 0) + (edges === 2 ? -0.28 : edges < 1 ? 0.41 : 0.18) + (gap < 0.235 ? 0.53 : 0)
        : 0;
      if (z + cost - lengthBias + (v ? trust * 0.9 : 0) < 3.53 - remove) result.push(b);
    }
  }
  if (!result.length) return cells;
  if (options.word) {
    const changed = words(
      result.map((b) => joint(b, hints.get(b))),
      options.lex,
      options,
    );
    return result.map((b, i) =>
      changed[i] === key(b)
        ? b
        : { ...b, choices: [changed[i], ...b.choices.filter((c) => c !== changed[i])].slice(0, 5) },
    );
  }
  return result;
}
