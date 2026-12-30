// The CTC path has already fixed the number and order of emissions.
// Take a fixed-width view at a time step, with no segmentation or search
// for character boundaries. One peak can only suggest one label.
import { crop } from './layout.js';
const han = (c) => /^\p{Script=Han}$/u.test(c);

function sample(line, mid, side) {
  const { w, h, axis, vertical } = line;
  const n = vertical ? h : w,
    m = vertical ? w : h;
  const center = axis ? axis.center + axis.slope * (mid - n * 0.5) : 0.5 * m;
  const start = Math.max(0, Math.round(mid - side * 0.493)),
    end = Math.min(n, Math.round(mid + side * 0.493));
  const top = Math.max(0, Math.round(center - side * 0.57)),
    bottom = Math.min(m, Math.round(center + side * 0.57));
  if (end - start < 5 || bottom - top < 5) return null;
  return crop(
    line,
    vertical
      ? { x: top, y: start, width: bottom - top, height: end - start }
      : { x: start, y: top, width: end - start, height: bottom - top },
  );
}
function ordered(logits, labels) {
  const best = [];
  for (let i = 0; i < 6540; i++) {
    if (best.length === 10 && logits[i] <= logits[best[9]]) continue;
    let j = best.length;
    while (j && logits[i] > logits[best[j - 1]]) j--;
    best.splice(j, 0, i);
    if (best.length > 10) best.pop();
  }
  return best.map((i) => [labels[i], logits[i]]);
}
export function peakEvidence(line, p, side, net) {
  if (!net || p.prob > 0.84 || side < 6 || !p.ranks.slice(0, 4).some(([c]) => c === '□' || han(c)))
    return;
  const view = sample(line, p.mid, side);
  if (view) return ordered(net.scan(view.big), net.labels);
}
export function refinePeak(p, extra, { gain = 1, open = 1 } = {}) {
  if (!extra || !gain) return p;
  const [[key, peak], [, second]] = extra;
  if (!han(key) || peak < 5.5) return p;
  const margin = Math.min(5, peak - second);
  const strength =
    Math.min(1, Math.max(0, (peak - 4) / 7)) * (0.51 + 0.49 * Math.min(1, margin / 3));
  const votes = new Map(p.ranks);
  const lead = p.prob;
  for (const [c, s] of extra) {
    if (!han(c) || s < peak - 4) continue;
    const seen = votes.get(c) || 0;
    const weight = seen ? 1 : open * (p.c === '□' ? 0.91 : 0.51);
    const score = gain * strength * weight * Math.exp(0.7 * (s - peak));
    votes.set(c, seen + score * (0.56 + 0.44 * lead));
  }
  const ranks = [...votes].sort((a, b) => b[1] - a[1]).slice(0, 10);
  const [c, q] = ranks[0];
  return {
    ...p,
    c,
    prob: Math.min(0.999, q),
    ranks: ranks.map(([x, v]) => [x, Math.min(0.999, v)]),
  };
}
