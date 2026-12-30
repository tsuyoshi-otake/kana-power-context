import { near, gather } from './focus-read.js';
import { maskOf, handInk } from './hand-lines-ink.js';
import { retile, top } from './revisit.js';
const japanese = (t) => /^[一-龯々ぁ-ゔァ-ヺー]$/.test(t);
const median = (a) => a.sort((a, b) => a - b)[a.length >> 1];
const X = (b) => b.x + 0.5 * b.width,
  Y = (b) => b.y + 0.5 * b.height;

// The new glyph has to improve a short word or receive contextual support.
// Score the same suffix with and without the hypothetical insertion.
function context(s, i, t, revise, lex) {
  const l = s.slice(Math.max(0, i - 5), i),
    r = s.slice(i, i + 5);
  let len = 0,
    count = 0;
  for (let j = 0; j <= l.length; j++)
    for (let k = j ? 0 : 1; k <= r.length && k + j <= 5; k++) {
      const u = l.slice(l.length - j) + t + r.slice(0, k),
        n = revise.counts.get(u);
      if (lex.words.has(u)) len = Math.max(len, u.length);
      if (n) count = Math.max(count, Math.log(n + 0.5) + 1.44 * (u.length - 2));
    }
  function score(seq) {
    let p = l,
      v = 0;
    for (const c of seq) {
      v += revise.value(p, c, { discount: 0.79 });
      p = (p + c).slice(-5);
    }
    return v;
  }
  return { lift: score(t + r) - score(r), len, count };
}

// Separate a bottom-right comma from voicing strokes above it. Combine
// geometric clearance with row evidence to avoid mistaking a radical for ink.
function comma(parts, points, w, left, right, lo, hi, y, s, vote, other, language, voiced) {
  for (const c of parts) {
    const off = (c.y - y) / s;
    if (
      c.area < 7 ||
      c.cw > 0.29 * s ||
      c.ch > 0.36 * s ||
      c.ch < 0.055 * s ||
      c.cw < 0.035 * s ||
      c.l < left - 0.23 * s ||
      c.r > right - 0.07 * s ||
      off < 0.14 ||
      off > 0.68 ||
      c.l < lo + 0.135 * s ||
      c.r > hi - 0.14 * s
    )
      continue;
    if (
      parts.some(
        (d) =>
          d !== c &&
          d.b >= c.t - s * 0.15 &&
          d.t <= c.b + s * 0.15 &&
          d.r >= c.l - 0.135 * s &&
          d.l <= c.r + 0.14 * s,
      )
    )
      continue;
    let xx = 0,
      yy = 0,
      xy = 0;
    for (let j = c.start; j < c.end; j++) {
      const dx = (points[j] % w) - c.x,
        dy = Math.floor(points[j] / w) - c.y;
      xx += dx * dx;
      yy += dy * dy;
      xy += dx * dy;
    }
    const corr = xy / Math.sqrt(xx * yy || 1),
      v = vote(c.x).find((o) => o.c === '、');
    const direct = other.some(
      (d) =>
        d.text === '、' &&
        d.confidence > 0.5 &&
        Math.abs(X(d.box) - c.x) < 0.34 * s &&
        Math.abs(Y(d.box) - c.y) < 0.6 * s,
    );
    const { lift } = language('、');
    if (
      (lift > 1.35 && lift > language('。').lift + 1 && corr > 0.2) ||
      (lift > -0.75 && ((v?.z > 1.2 && v.n >= 2) || direct)) ||
      (voiced && off > 0.25 && corr > 0.1 && lift > -0.55)
    ) {
      return {
        text: '、',
        plain: '、',
        candidates: ['、', '。'],
        confidence: 0.48,
        box: { x: c.l, y: c.t, width: c.cw, height: c.ch },
      };
    }
  }
}

export function infill(page, { direct, scans, gray, w, h, lex, revise, peaks, pixels }) {
  if (
    page.vertical ||
    !page.text ||
    page.text.length > 1800 ||
    Math.min(w, h) < 160 ||
    !pixels ||
    !peaks ||
    !scans
  )
    return page;
  const { points, items } = handInk(pixels, w, h, maskOf(pixels, w, h, 34));
  if (!items.length || items.length > 12000) return page;
  items.sort((a, b) => a.x - b.x);
  const alternatives = direct?.lines.flatMap((l) => l.characters) ?? [];
  let calls = 0,
    added = 0;
  const lines = page.lines.map((line) => {
    const cs = line.characters,
      st = line.text.normalize('NFKC').replace(/\d/g, '0');
    if (cs.length < 3 || cs.length !== st.length) return line;
    const s = median(cs.map((c) => c.box.height));
    if (s < 11) return line;
    const region = near(line, scans, false),
      vote = (x) => (region ? gather(region.views, x - region.box.x, region.side) : []);
    const out = [];
    for (let i = 1; i <= cs.length; i++) {
      const a = cs[i - 1],
        b = cs[i];
      out.push(a);
      if (!b || (!japanese(a.text) && !japanese(b.text)) || /[0-9０-９]/.test(a.text + b.text))
        continue;
      const L = a.box,
        R = b.box,
        left = L.x + L.width,
        right = R.x,
        lo = X(L),
        hi = X(R),
        mid = 0.5 * (lo + hi),
        sep = (hi - lo) / s,
        gap = (right - left) / s;
      if (sep < 0.75 || sep > 3.5 || gap < 0.08 || gap > 2.25) continue;
      const y = median(cs.slice(Math.max(0, i - 2), i + 2).map((c) => Y(c.box))),
        parts = [];
      let l = 0,
        r = items.length;
      while (l < r) {
        const j = (l + r) >> 1;
        if (items[j].x <= lo) l = j + 1;
        else r = j;
      }
      for (let j = l; j < items.length && items[j].x < hi; j++)
        if (Math.abs(items[j].y - y) < 0.78 * s) parts.push(items[j]);
      if (!parts.length || parts.length > 48) continue;
      const language = (t) => context(st, i, t, revise, lex);
      if (/^[ぁ-ゔ]$/.test(a.text) && japanese(b.text)) {
        const mark = comma(
          parts,
          points,
          w,
          left,
          right,
          lo,
          hi,
          y,
          s,
          vote,
          alternatives,
          language,
          /[でが]/.test(a.text),
        );
        if (mark) {
          out.push(mark);
          added++;
          continue;
        }
      }
      if (sep < 1.23 && gap < 0.29) continue;
      const votes = vote(mid);
      const other = alternatives.filter(
        (c) =>
          Math.abs(X(c.box) - mid) < Math.min(0.38 * s, (hi - lo) * 0.265) &&
          Math.abs(Y(c.box) - y) < 0.45 * s,
      );
      // Reclassify the ink between the neighboring boxes, excluding strokes
      // that extend across the center of either adjacent character.
      const inside = parts.filter(
        (c) => c.l > lo && c.r < hi && c.x > left - 0.06 * s && c.x < right + 0.06 * s,
      );
      let box,
        scores,
        labels = [];
      if (inside.length) {
        const x = Math.min(...inside.map((c) => c.l)),
          x2 = Math.max(...inside.map((c) => c.r));
        const y0 = Math.min(...inside.map((c) => c.t)),
          y1 = Math.max(...inside.map((c) => c.b));
        box = { x, y: y0, width: x2 - x + 1, height: y1 - y0 + 1 };
        if (
          box.height > 0.32 * s &&
          box.width > 0.17 * s &&
          box.width <= 1.48 * s &&
          box.height <= 1.55 * s &&
          calls < 25
        ) {
          const tile = retile({ box }, gray, w, h, false);
          if (tile) {
            calls++;
            scores = peaks.scan(tile.big);
            labels = top(scores, peaks.labels).slice(0, 3);
          }
        }
      }
      const choices = new Set([...votes.filter((v) => v.z > 0.55).map((v) => v.c), ...labels]);
      const pool = [];
      for (const t of choices) {
        if (!japanese(t) || a.text === t || b.text === t) continue;
        const d = other.find((c) => c.text === t),
          v = votes.find((v) => v.c === t),
          z = v?.z ?? 0;
        const { lift, len, count } = language(t),
          rank = labels.indexOf(t),
          cnn = rank < 0 ? 0 : scores[peaks.labels.indexOf(t)];
        const accept =
          (rank === 0 && cnn >= 5.6 && lift > 0.8 && count > 2.7 && box.height > 0.55 * s) ||
          (rank >= 0 && len >= 2 && cnn > 5 && lift > -1.8 && gap > 0.8 && box.width > 0.4 * s) ||
          (len >= 4 && v?.n >= 2 && z > 1.65 && box?.width > 0.25 * s && lift > -3.5) ||
          (z > 1.4 && lift > 0.7 && box?.width > 0.35 * s && sep > 1.3 && count > 2) ||
          (d?.confidence > 0.35 && z > 0.55 && lift > 0 && count > 2.3 && gap > 0.42);
        if (!accept) continue;
        const pos = box ?? d?.box;
        if (!pos || X(pos) <= lo || X(pos) >= hi) continue;
        pool.push({ t, box: pos, score: z + 0.3 * cnn + lift + 0.45 * len + 0.2 * count });
      }
      pool.sort((a, b) => b.score - a.score);
      if (!pool.length || (pool.length > 1 && pool[0].score - pool[1].score < 1)) continue;
      const { t, box: pos } = pool[0],
        candidates = [...new Set([...pool.map((p) => p.t), ...labels, ...choices])]
          .filter(japanese)
          .slice(0, 5);
      out.push({ text: t, plain: t, candidates, box: pos, confidence: 0.45 });
      added++;
    }
    return out.length === cs.length
      ? line
      : { ...line, text: out.map((c) => c.text).join(''), characters: out };
  });
  return added && added <= Math.max(2, 0.045 * page.text.length)
    ? { ...page, lines, text: lines.map((l) => l.text).join('\n') }
    : page;
}
