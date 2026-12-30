// The count is evidence, not a forced output length. A low-density line
// may contain disconnected punctuation or a shorter, narrower alphabet.
const clamp = (x, l, h) => Math.min(h, Math.max(l, x));
function combine(p, options) {
  const { strength = 0.56, density = 0.72, bias = 0.15, fill = 1, miss = 5.4 } = options;
  const { mid, t, top, other, mass, local } = p;
  const quality = clamp(0.44 + 0.083 * (top - 10), 0.23, 1);
  const logit = clamp(
    0.63 * local + 0.37 * Math.log((mass + 0.026) / Math.max(0.026, 1.026 - mass)),
    -6,
    6,
  );
  const gap = p.fresh
    ? -2.6 + fill * (0.92 * logit + clamp((top - 12) * 0.23, -0.8, 1))
    : (1 - 0.34 * density) * p.gap + density * logit + bias;
  if (p.fresh && (!strength || !density || !fill)) return null;
  if (gap < -3) return null;
  if (!strength) return { ...p, gap };
  const a = new Map(p.ranks);
  const scale = strength * quality;
  const list = [];
  for (const [c, z] of other) {
    let base = a.get(c) ?? -miss;
    if (p.fresh) base = 0;
    list.push([c, (1 - 0.59 * scale) * base + (p.fresh ? 0.91 : scale) * Math.max(z, -10)]);
  }
  if (a.has('□')) list.push(['□', a.get('□') - scale * 4.6]);
  list.sort((a, b) => b[1] - a[1]);
  const best = list[0][1];
  let sum = 0;
  for (const item of list) {
    item[1] -= best;
    sum += Math.exp(0.8 * item[1]);
  }
  const coverage = p.fresh
    ? 1
    : Math.min(1, p.prob * p.ranks.reduce((z, r) => z + Math.exp(0.8 * r[1]), 0));
  const prob = (1 - (1 - coverage) * 0.48) / sum;
  return { t, mid, c: list[0][0], prob, gap, ranks: list.slice(0, 10) };
}
export function combineScales(obs, options = {}) {
  if (!obs || !obs.views.length) return obs;
  const lengths = obs.views.map((a) => a.count);
  const avg = lengths.reduce((s, a) => s + a, 0) / lengths.length;
  const spread = Math.max(...lengths) - Math.min(...lengths);
  const views = obs.views.map((a) => a.events.map((p) => combine(p, options)).filter(Boolean));
  const weight = (options.balance ?? 0.6) / (1 + spread / Math.sqrt(1 + avg));
  return { views, side: obs.side, expected: avg, weight };
}
export function pressure(observation, n) {
  if (!observation?.weight) return 0;
  return (
    observation.weight * clamp((observation.expected - n) / Math.max(1, Math.sqrt(n) * 0.42), -1, 1)
  );
}
