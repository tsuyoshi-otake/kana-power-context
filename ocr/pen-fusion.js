// The geometry and line networks give independent scores to competing
// character spans. Keep explicit missing-label and unknown-script cases.
const script = (c) =>
  /^[\u3400-\u9fff]$/u.test(c)
    ? 0
    : /^[ぁ-ゖ]$/u.test(c)
      ? 1
      : /^[ァ-ヺー]$/u.test(c)
        ? 2
        : /^[A-Za-z0-9]$/.test(c)
          ? 3
          : 4;
const clip = (v, a, b) => Math.max(a, Math.min(b, v));
const known = (c) => script(c) < 4;
function transform(edge, info, options) {
  const { pos, p, extra, prob } = info;
  const orig = edge.list[0],
    initial = orig.c,
    z = orig.score,
    cls = script(initial);
  const {
    physical = 0,
    accept = 0,
    geo = 1,
    scripts = 0.52,
    line = 1,
    head = 1,
    margin = 4.35,
    shape = 1,
    spread = 1,
  } = options;
  if (!initial) return;
  let scale = 0;
  if (pos && geo) {
    const { center, left, right, other, valley } = pos;
    scale =
      geo *
      (1.1 * (left + right - 1.28) +
        1.4 * (center - 0.62) -
        1.95 * Math.max(0, valley - 0.38) -
        0.88 * Math.max(0, other - center));
  }
  // For a weak internal cut, require a valley in the boundary map and
  // an independently supported centre before rewarding a second glyph.
  if (pos && physical) {
    const { center, left, right, valley, common } = pos;
    const low = Math.min(left, right);
    const transition = clip((low - 0.67) / 0.33, -1, 1);
    const confidence = clip((center - 0.68) / 0.32, -1, 1);
    const split = Math.max(0, valley - 0.52);
    const short = cls === 4 || cls === 3;
    scale +=
      physical *
      ((0.36 * transition + 0.45 * confidence - 0.64) * (short ? 0.34 : 1) -
        2.1 * split -
        0.55 * Math.max(0, common - center));
  }
  const best = extra?.[0],
    winner = best?.[0];
  const ctr = p && line ? p.quality * clip((p.strength - 0.38) / 1.9, 0, 1) : 0;
  const ext =
    best && head ? clip((best[1] - 6.5) / 5.9, 0.04, 1) * (0.38 + 0.62 * Math.min(1, prob * 2.3)) : 0;
  const a = new Map(extra ?? []),
    candidates = new Map(edge.list.map((q) => [q.c, z - q.score]));
  const prior = new Map(p?.scores ?? []);
  const agree = ctr && ext && (winner === p.c || (p.c === '□' && script(winner) === 0));
  const support = (c) => (pos ? pos.cls[script(c)] : 0);
  const append = (c, cost) => {
    if (!known(c)) return;
    const d = script(c) === cls ? 0 : pos && support(c) > 0.65 ? 0.4 : 1.85;
    if (!candidates.has(c) || candidates.get(c) > cost + d) candidates.set(c, cost + d);
  };
  if (ext > 0.23) {
    for (const [c, y] of extra.slice(0, 5)) {
      if (script(c) > 2 && ext < 0.77) continue;
      const loss = best[1] - y;
      if (loss < 3.4) append(c, margin + 1.4 * (1 - ext) + loss * 0.8 - (agree ? 0.48 : 0));
    }
  }
  if (ctr > 0.43 && p.c !== '□') append(p.c, margin + 0.6 + 1.25 * (1 - ctr));
  const list = [];
  for (const [c, gap] of candidates) {
    const t = script(c);
    let d = 0;
    if (scripts && pos) {
      const trust = Math.min(1, pos.center + 0.3) * Math.max(...pos.cls);
      d += scripts * trust * Math.log(0.074 + pos.cls[t]);
    }
    if (ext) {
      const w = a.get(c);
      const limit = cls === 0 ? 4.85 : 3.7;
      const factor = t === 0 ? 1 : t <= 2 ? 0.79 : 0.65;
      const matched = w === undefined ? 0 : Math.max(0, limit - (best[1] - w));
      const trust = accept ? (cls === t ? 1 : pos && support(c) > 0.75 ? 0.8 : 0.52) : 1;
      d += head * ext * factor * matched * trust;
    }
    if (ctr) {
      const w = prior.get(c) ?? 0;
      const credit =
        p.c === '□' && t === 0 ? 1.25 : Math.min(2.75, (2.85 * w) / Math.max(0.001, p.strength));
      d += line * ctr * credit * (accept ? (agree || winner === c ? 1.25 : 0.54) : 1);
    }
    list.push({ c, score: z - gap * spread + d });
  }
  list.sort((a, b) => b.score - a.score);
  let geometry = scale;
  if (shape) {
    if (ext) geometry += shape * 0.56 * (ext - 0.49);
    if (ctr) geometry += shape * 0.59 * (ctr - 0.33);
  }
  const shift = z + geometry - list[0].score;
  for (const q of list) q.score += shift;
  edge.list = list;
}
export function combine(graph, observations, options = {}) {
  for (const [i, e] of graph.edges.entries()) transform(e, observations[i], options);
}
