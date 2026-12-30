// Compare peaks at approximately the same position across image scales.
// Combine local evidence, then solve for the best ordered subsequence.
// All coordinates are relative to stroke height. There are no character cuts.
import { pressure } from './emission.js';
import { readSequence } from './stream-consensus.js';
const isJ = (c) => /^[ぁ-ヺ一-龯ー々□]$/.test(c);
const mark = (c) => /^[、。.,・!?]$/.test(c);
export function vote(input, opts) {
  const { side } = input;
  const { tolerance = 0, bonus = 0, prune = 0 } = opts;
  const raw = readSequence(input, { cut: tolerance, threshold: 0 });
  if (!raw.length || raw.length > 1600) return raw;
  const adjust = pressure(input, raw.filter((p) => p.support >= 0.5).length);
  const trace = [];
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i],
      compact = mark(a.c);
    const quality =
      1.5 * a.support +
      0.75 * a.agree +
      0.7 * a.prob +
      0.1 * Math.min(4, a.gap) -
      0.95 +
      bonus +
      0.47 * adjust -
      (opts.guard || 0) * (a.support < 0.53 ? 0.34 : 0) -
      (opts.guard || 0) * (a.prob < 0.13 ? 0.19 : 0);
    let score = quality,
      prev = -1;
    for (let j = i - 1; j >= 0; j--) {
      const b = raw[j],
        gap = (a.mid - b.mid) / side;
      const span = compact || mark(b.c) ? 0.54 : isJ(a.c) && isJ(b.c) ? 0.84 : 0.55;
      const cost = Math.max(0, 1 - gap / span) * (2.45 + prune + (a.c === b.c ? 1.6 : 0));
      const t = quality + trace[j].score - cost;
      if (t > score) {
        score = t;
        prev = j;
      }
      if (gap > 2.3) break;
    }
    trace.push({ prev, score });
  }
  let i = trace.reduce((best, t, i) => (t.score > (trace[best]?.score ?? 0) ? i : best), -1);
  const result = [];
  for (; i >= 0; i = trace[i].prev) result.push(raw[i]);
  return result.reverse();
}
export function rerankSequence(seq, counts, context, lm = 0) {
  if (!lm || !seq.length) return seq;
  const choices = seq.map((a) => ({
    list: a.ranks.map(([c, q]) => ({ c, score: Math.log((q + 0.001) / (a.prob + 0.001)) })),
  }));
  context(choices, counts, lm);
  return seq.map((p, i) => {
    const c = choices[i].list[0].c;
    return c === p.c
      ? p
      : {
          ...p,
          c,
          ranks: [...p.ranks.filter((q) => q[0] === c), ...p.ranks.filter((q) => q[0] !== c)],
        };
  });
}

import { optical } from './stream-words.js';
import { soloPreset } from './stream-preset.js';
export function decodeInk(result, { lex, counts, context }, settings = soloPreset) {
  if (!result?.views.length) return [];
  const seq = vote(result, settings);
  const selected = rerankSequence(seq, counts, context, settings.lm);
  return optical(selected, lex, settings);
}
