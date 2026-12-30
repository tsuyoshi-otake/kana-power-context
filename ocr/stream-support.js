import { assignments } from './stream-blend.js';
import { readSequence } from './stream-consensus.js';
// Match whole-line evidence to the final hypotheses, including inserted peaks.
export function supportFor(cells, obs, line) {
  if (!obs || !cells.length || cells.length > 400) return [];
  const seq = readSequence(obs, { cut: -1.8, threshold: 0 });
  if (!seq.length || seq.length > 450) return [];
  const ranks = cells.map(() => []);
  for (const [a, p] of assignments(cells, seq, line, obs.side)) {
    if (a && p && Math.abs(a.mid - p.mid) < obs.side * 0.45) ranks[a.i] = p.ranks;
  }
  return ranks;
}
