import { trust } from './columns.js';
import { columnRoute } from './parallel.js';
import { block, isolate } from './straight.js';
import { grid } from './grid-paper.js';
import { lift } from './lift.js';
const glyphs = (p) => p.lines.flatMap((l) => l.characters);
const confidence = (cs) => cs.reduce((x, c) => x + c.confidence, 0) / Math.max(1, cs.length);
// Retry only when the support for the initial interpretation is weak.
// A second rendering is processed with both levels of retry disabled.
export function propose(p, { gray, pixels, w, h }) {
  if (!gray || w * h > 5000000 || Math.min(w, h) < 200) return;
  const a = glyphs(p),
    n = a.length,
    v = p.vertical;
  if (!n) {
    const image = lift(gray, w, h);
    return image ? { type: 'faint', image } : undefined;
  }
  const avg = confidence(a);
  if (n > 81 || avg >= 0.92) return;
  const s = a.map((t) => (v ? t.box.width : t.box.height)).sort((u, z) => u - z)[n >> 1];
  if (!v && n < 60 && p.lines.length >= 3) {
    const plan = columnRoute(gray, pixels, w, h);
    if (
      plan &&
      plan.m > 1.45 * n &&
      plan.core.length > 1.25 * p.lines.length &&
      plan.quality > n * 0.95
    )
      return { type: 'columns', image: pixels, layout: { lines: plan.core, vertical: true } };
  }
  if (avg < 0.86) {
    const image = grid(gray, w, h);
    if (image) return { type: 'grid', image };
  }
  if (avg >= 0.8) return;
  if (p.lines.length <= 4 && s > 0.04 * Math.min(w, h)) {
    const route = block(isolate(gray, w, h, s, v), s);
    if (route && route.lines.length >= p.lines.length && route.lines.length < 10)
      return { type: 'relief', image: route.pix, layout: { lines: route.lines, vertical: v } };
  }
}
export function select(base, second, type) {
  if (!second?.text || !second.lines.length) return base;
  const alt = glyphs(second),
    a = trust(second),
    m = alt.length,
    n = glyphs(base).length;
  const significant = second.lines.filter((l) => l.characters.length >= 4).length;
  if (m > Math.max(210, 2.55 * n) || significant < Math.max(2, 0.54 * second.lines.length))
    return base;
  if (type === 'faint')
    return !n && second.lines.length >= 3 && confidence(alt) > 0.63
      ? { ...second, needsReview: true }
      : base;
  if (!n || a < 0.72 || m < 1.09 * n) return base;
  if (type === 'columns') {
    if (!second.vertical || m < 1.3 * n || a < trust(base) - 0.055) return base;
  } else if (second.vertical !== base.vertical || a < trust(base) - 0.04) return base;
  return second;
}
