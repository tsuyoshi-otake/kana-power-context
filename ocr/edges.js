import { maskOf, handInk } from './hand-lines-ink.js';
import { retile, top } from './revisit.js';
// Recover only ink outside the first or last recognized character.
// Several slightly shifted crops must agree on an initial Han glyph. A
// crop that runs off the paper is excluded from the vote denominator.
const med = (a) => a.sort((a, b) => a - b)[a.length >> 1];
const han = (c) => /^[一-龯]$/.test(c);
function prefix(box, gray, w, h, peaks, revise, start, S) {
  const votes = new Map();
  let views = 0;
  for (const m of [0, 0.07, 0.16])
    for (const wide of [false, true]) {
      const z = Math.round(S * m);
      const p = retile(
        {
          box: { x: box.x - z, y: box.y - z, width: box.width + 2 * z, height: box.height + 2 * z },
        },
        gray,
        w,
        h,
        wide,
      );
      if (!p) continue;
      views++;
      const f = peaks.scan(p.big);
      for (const [i, c] of top(f, peaks.labels).slice(0, 5).entries()) {
        if (!han(c)) continue;
        const v = votes.get(c) ?? { c, n: 0, score: 0 };
        v.n += 1 / (1 + i);
        v.score = Math.max(v.score, f[peaks.labels.indexOf(c)]);
        votes.set(c, v);
      }
    }
  const ranked = [...votes.values()].sort((a, b) => b.n - a.n),
    a = ranked[0];
  if (
    a &&
    views >= 4 &&
    a.n >= views * 0.6 &&
    a.score > 7 &&
    a.n > (ranked[1]?.n ?? 0) + 1.1 &&
    revise.counts.has(a.c) &&
    (!han(start) || revise.counts.has(a.c + start))
  )
    return ranked.slice(0, 5).map((t) => t.c);
}
export function edges(page, { gray, pixels, w, h, peaks, revise }) {
  if (
    !page.text ||
    page.vertical ||
    page.text.length > 1500 ||
    !gray ||
    !pixels ||
    !peaks ||
    !revise?.counts ||
    Math.min(w, h) < 140 ||
    w * h > 5000000
  )
    return page;
  const { items, points } = handInk(pixels, w, h, maskOf(pixels, w, h, 35));
  if (!items.length || items.length > 8000) return page;
  const all = page.lines.flatMap((l) => l.characters);
  let added = 0,
    calls = 0;
  const lines = page.lines.map((l, j) => {
    const row = l.characters;
    if (row.length < 3) return l;
    const S = med(row.map((c) => c.box.height));
    if (S < 12) return l;
    let chars = row;
    for (const side of [-1, 1]) {
      const left = side < 0,
        part = left ? row.slice(0, 3) : row.slice(-3);
      const last = left ? part[0] : part[2],
        t = last.text;
      if (!/^[一-龯ぁ-ゔァ-ヺー]$/.test(t)) continue;
      const X = last.box.x + (left ? 0 : last.box.width),
        Y = med(part.map((c) => c.box.y + 0.5 * c.box.height));
      const u = items.filter(
        (c) =>
          (c.x - X) * side > S * 0.008 &&
          (c.x - X) * side < S * 1.25 &&
          Math.abs(c.y - Y) < S * 0.77 &&
          c.size < S * 1.6 &&
          c.area > S * S * 0.0015 &&
          (left || Math.min(c.cw, c.ch) > S * 0.035),
      );
      if (!u.length || u.length > 16) continue;
      const x = Math.min(...u.map((c) => c.l)),
        y = Math.min(...u.map((c) => c.t)),
        r = Math.max(...u.map((c) => c.r)),
        d = Math.max(...u.map((c) => c.b));
      let box = { x, y, width: r - x + 1, height: d - y + 1 };
      const a = box.width / S,
        b = box.height / S,
        g = (left ? X - r : x - X) / S,
        v = (y + d - 2 * Y) / (2 * S),
        m = u.reduce((z, c) => z + c.area, 0) / (S * S);
      if (
        g < -0.065 ||
        all.some(
          ({ box: q }) =>
            q.x <= (x + r) / 2 &&
            q.x + q.width > (x + r) / 2 &&
            q.y <= (y + d) / 2 &&
            q.y + q.height > (y + d) / 2,
        )
      )
        continue;
      let choices;
      if (left) {
        if (
          u.length >= 3 &&
          m > 0.15 &&
          Math.abs(v) < 0.3 &&
          a > 0.7 &&
          a < 1.5 &&
          b > 0.7 &&
          b < 1.95 &&
          g < 0.45 &&
          calls++ < 4
        )
          choices = prefix(box, gray, w, h, peaks, revise, t, S);
      } else if (
        u.length === 1 &&
        g > 0.12 &&
        a > 0.055 &&
        a < 0.345 &&
        b > 0.1 &&
        b < 0.38 &&
        v > 0.115 &&
        v < 0.57 &&
        m > 0.005
      ) {
        const c = u[0];
        let core = 0;
        for (let k = c.start; k < c.end; k++) {
          const p = points[k];
          if (
            Math.abs((p % w) - c.x) < c.cw * 0.17 &&
            Math.abs(Math.floor(p / w) - c.y) < c.ch * 0.17
          )
            core++;
        }
        const round = core < c.area * 0.09 && a > 0.12 && b > 0.12 && a > 0.52 * b && a < 1.55 * b;
        if (round || j + 1 < page.lines.length) choices = round ? ['。', '、'] : ['、', '。'];
      } else if (
        u.length === 2 &&
        g > 0.12 &&
        a > 0.45 &&
        a < 1 &&
        b > 0.3 &&
        b < 0.9 &&
        Math.abs(v) < 0.35 &&
        u.every((c) => c.ch > 1.4 * c.cw) &&
        revise.counts.has(t + 'い') &&
        /^[ぁ-ん]$/.test(t)
      )
        choices = ['い', 'り'];
      if (
        !left &&
        /[ァ-ヶ]$/.test(t) &&
        /^[ァ-ヶ]/.test(page.lines[j + 1]?.text || '') &&
        m < 0.1
      ) {
        const c = u.find(
          (c) => c.cw > 0.46 * S && c.cw < S && c.cw > 4 * c.ch && Math.abs(c.y - Y) < 0.2 * S,
        );
        if (c) {
          box = { x: c.l, y: c.t, width: c.cw, height: c.ch };
          choices = ['ー', '一'];
        }
      }
      if (!choices) continue;
      const text = choices[0],
        c = { text, plain: text, candidates: choices, confidence: 0.43, box };
      chars = left ? [c, ...chars] : [...chars, c];
      added++;
    }
    return chars === row ? l : { ...l, text: chars.map((c) => c.text).join(''), characters: chars };
  });
  return added && added <= Math.max(2, page.text.length * 0.04)
    ? { ...page, lines, text: lines.map((l) => l.text).join('\n') }
    : page;
}
