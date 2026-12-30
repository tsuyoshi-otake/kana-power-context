// Inspect components outside the recognised rows. Deskew coordinates by
// the median slope and project them back using the original page transform.
// The original polarity/contrast mask is also used here.
import { maskOf, handInk } from './hand-lines-ink.js';
const med = (a) => a.sort((a, b) => a - b)[a.length >> 1];

const span = (l, v) => (v ? l.w : l.h);
const at = (l, t, v) => l.cross + span(l, v) / 2 + l.slope * t;
export function gaps(rgba, w, h, lines, v) {
  if (lines.length < 2 || lines.length > 35) return [];
  const s = med(lines.map((l) => l.scale));
  const m = med(lines.map((l) => l.slope));
  if (s < 11 || s > Math.min(w, h) / 6 || Math.abs(m) > 0.32) return [];
  const orig = med(lines.map((l) => l.origin));
  const bound = v ? w : h;
  const width = v ? h : w;
  const t0 = width / 2;
  const mids = lines.map((l) => at(l, t0, v));
  const low = Math.min(...mids),
    high = Math.max(...mids);
  if ((high - low) / lines.length < 0.62 * s) return [];
  const { items, points } = handInk(rgba, w, h, maskOf(rgba, w, h, 38));
  let all = [];
  for (const c of items) {
    if (c.size > 1.7 * s || c.area < 0.002 * s * s) continue;
    const t = v ? c.y : c.x,
      u = v ? c.x : c.y;
    const mid = u + (t0 - t) * m;
    if (mid < low - 5 * s || mid > high + 5 * s || u < 0.26 * s || u > bound - 0.26 * s) continue;
    if (lines.some((l) => Math.abs(u - at(l, t, v)) < Math.max(0.69 * s, 0.45 * span(l, v))))
      continue;
    const main =
      c.size > 0.27 * s &&
      c.area > 0.017 * s * s &&
      c.area < 0.56 * s * s &&
      c.area < c.cw * c.ch * 0.76 &&
      Math.min(c.cw, c.ch) > 0.12 * s;
    all.push({ c, t, u, mid, main });
  }
  if (all.length > 540) return [];
  const result = [];
  for (let i = 0; i < 6; i++) {
    const core = all.filter((e) => e.main);
    if (core.length < 2) break;
    let winner,
      weight = 0;
    for (const p of core) {
      let w = 0;
      for (const q of core) if (Math.abs(p.mid - q.mid) < s * 0.48) w += Math.sqrt(q.c.area);
      if (w > weight) {
        weight = w;
        winner = p;
      }
    }
    if (weight < 0.54 * s) break;
    const group = all.filter((e) => Math.abs(e.mid - winner.mid) < 0.68 * s);
    all = all.filter((e) => Math.abs(e.mid - winner.mid) >= 0.68 * s);
    const main = group.filter((e) => e.main);
    if (main.length < 2) continue;
    const pivot = med(main.map((e) => e.mid));
    const columns = main.map((e) => e.t);
    const left = Math.min(...columns),
      right = Math.max(...columns);
    if (right - left < 0.75 * s || left < orig - 4 * s || left > orig + 5 * s) continue;
    const gap = Math.min(...mids.map((y) => Math.abs(y - pivot)));
    if (gap < 0.91 * s || gap > 5 * s) continue;
    const xs = columns.sort((a, b) => a - b);
    if (xs.some((a, i) => i > 0 && a - xs[i - 1] > 2.65 * s)) continue;
    const kept = group.filter(
      (e) =>
        e.t >= left - 0.85 * s && e.t <= right + 0.85 * s && Math.abs(e.mid - pivot) < 0.69 * s,
    );
    const coords = [];
    let start = Infinity,
      stop = 0,
      upper = Infinity,
      lower = -Infinity;
    for (const { c } of kept)
      for (let k = c.start; k < c.end; k++) {
        const xx = points[k] % w,
          yy = Math.floor(points[k] / w);
        const a = v ? yy : xx,
          b = (v ? xx : yy) - Math.round(m * a);
        start = Math.min(start, a);
        stop = Math.max(stop, a);
        upper = Math.min(upper, b);
        lower = Math.max(lower, b);
        coords.push([a, b]);
      }
    const across = lower - upper + 1,
      along = stop - start + 1;
    const density = coords.length / (along * across);
    if (
      along < 1.48 * s ||
      along > width ||
      across < 0.55 * s ||
      across > 1.94 * s ||
      density < 0.047 ||
      density > 0.35
    )
      continue;
    const W = v ? across : along,
      H = v ? along : across;
    const ink = new Uint8Array(W * H);
    for (const [a, b] of coords)
      ink[v ? (a - start) * W + b - upper : (b - upper) * W + a - start] = 255;
    result.push({
      line: { w: W, h: H, scale: s, ink, slope: m, cross: upper, origin: start, vertical: v },
      gap: gap / s,
      start: (start - orig) / s,
      density,
      extent: along / s,
      where: lines.filter((l) => (at(l, t0, v) - pivot) * (v ? -1 : 1) < 0).length,
    });
  }
  return result;
}

// A new line needs its own visual evidence. Proposals never displace an
// already recognized line or change the orientation of the page.
export function includeGap({ extent, start, gap }, strength, n) {
  if (n < 2 || n > Math.max(6, extent * 2.35) || !Number.isFinite(strength)) return false;
  if (n <= 3 && (Math.abs(start) > 1.65 || gap > 3 || strength < 1.07)) return false;
  return strength >= (n >= 9 ? 0.67 : 0.81);
}
export function interleave(rows, extra, v) {
  if (!extra.length) return rows;
  const all = rows.slice();
  extra.sort((a, b) => b.where - a.where || (a.row.line.cross - b.row.line.cross) * (v ? 1 : -1));
  for (const e of extra) all.splice(e.where, 0, e.row);
  return all;
}
