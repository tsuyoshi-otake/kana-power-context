// Look for ordinary printed field headings that fall below the stroke-size
// threshold used to group the handwritten body. The vocabulary is only a
// filter: every output character must own a separate observed component.
import { maskOf, handInk } from './hand-lines-ink.js';
import { classify, letters } from './hand-script.js';
import { paperResiduals } from './contrast.js';

const median = (a) => a.sort((a, b) => a - b)[a.length >> 1];
const toBox = ({ l, t, cw, ch }) => ({ x: l, y: t, width: cw, height: ch });

function glyph(c, src, parts, base) {
  const { ch, cw } = c;
  const p = classify(src, toBox(c));
  const top = [...p.keys()]
    .sort((a, b) => p[b] - p[a])
    .slice(0, 4)
    .map((i) => letters[i]);
  const has = (s) => top.some((t) => s.includes(t));
  let text,
    box = toBox(c);
  if (cw < base * 0.38 && ch < base * 0.44) text = '.';
  else if (cw < base * 0.4 && has('ilIt1')) {
    // Resolve narrow print using the dot and the ascender.
    const dot = parts.find(
      (a) =>
        a.b < c.t &&
        a.t >= c.b - 1.3 * base &&
        Math.abs(a.x - c.x) < 0.22 * base &&
        a.ch < 0.36 * base &&
        a.cw < 0.36 * base,
    );
    if (dot) {
      text = 'i';
      box.y = dot.t;
      box.height = c.b + 1 - dot.t;
    } else if (ch < base * 0.9 && top.slice(0, 2).includes('i')) text = 'i';
    else if (ch > base * 0.9) text = 'l';
    else if (has('tT') || ch > base * 0.67) text = 't';
  } else {
    const tall = ch > base * 0.75;
    let best = top.find((t) => /[A-Za-z0]/.test(t));
    if (best === '0') best = 'O';
    if (best) text = tall ? best.toUpperCase() : best.toLowerCase();
  }
  if (!text) return;
  return {
    text,
    plain: text,
    box,
    confidence: 0.5,
    candidates: [text, ...top.filter((t) => t !== text && t !== '?')].slice(0, 5),
  };
}
function scan(parts, w, h, ink, top, scale) {
  const L = Math.max(w, h),
    level = Math.min(scale * 0.84, L * 0.022);
  const items = parts
    .filter(
      (a) =>
        a.t > 1 &&
        a.b < top &&
        a.ch >= 1 &&
        a.ch <= level &&
        a.cw < level * 1.25 &&
        a.area >= 3 &&
        a.area <= 0.9 * a.cw * a.ch,
    )
    .sort((a, b) => a.l - b.l);
  if (items.length < 5 || items.length > 1500) return [];
  const src = { ink, w };
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    if (
      a.ch < Math.max(6, 0.004 * L) ||
      a.area < 10 ||
      a.ch < 0.7 * a.cw ||
      a.cw < 0.38 * a.ch ||
      a.cw > 1.22 * a.ch
    )
      continue;
    const set = [a];
    for (let j = i + 1; j < items.length; j++) {
      const q = items[j],
        prev = set.at(-1);
      if (q.l - prev.r > 1 + 0.75 * a.ch || set.length === 6) break;
      if (
        q.l < prev.r - 0.24 * a.ch ||
        q.ch < 0.43 * a.ch ||
        q.ch > 1.35 * a.ch ||
        Math.abs(q.b - a.b) > 0.33 * a.ch
      )
        continue;
      set.push(q);
    }
    if (set.length < 2 || set.length > 5) continue;
    const last = set.at(-1);
    const dot = parts.find(
      (q) =>
        q.l >= last.r &&
        q.l - last.r < a.ch * 0.55 &&
        Math.abs(q.b - last.b) < 0.29 * a.ch &&
        q.cw < 0.38 * a.ch &&
        q.ch < 0.44 * a.ch,
    );
    if (dot) set.push(dot);
    const chars = set.map((q) => glyph(q, src, parts, a.ch));
    if (chars.some((c) => !c)) continue;
    const text = chars.map((c) => c.text).join('');
    if (!/^(?:NO\.?|TITLE|DATE|NAME|TIME|PAGE)$/i.test(text)) continue;
    out.push({ tag: { text, characters: chars }, x: a.l, y: a.t, H: a.ch });
  }
  return out;
}
function findPair(tags) {
  for (const date of tags.filter((t) => t.tag.text.toUpperCase() === 'DATE')) {
    const a = date.H;
    for (const t of tags) {
      if (t.tag.text.toUpperCase() === 'DATE' || t.H < a * 0.63 || t.H > a * 1.45) continue;
      const dx = (date.x - t.x) / a,
        dy = (date.y - t.y) / a;
      if (
        t.tag.text.length > 3
          ? dx >= 4 && dx < 55 && Math.abs(dy) < Math.max(1, dx * 0.08)
          : Math.abs(dx) <= 4 && dy >= 1.35 && dy <= 5.8
      )
        return [t, date];
    }
  }
}
export function recoverHeadings(page, pix, w, h) {
  if (!page.lines.length || Math.max(w, h) < 570 || w < 70 || h < 64) return page;
  const chars = page.lines.flatMap((l) => l.characters);
  if (chars.length < 12 || chars.length > 2400) return page;
  const top = Math.min(...chars.map((c) => c.box.y)),
    scale = median(chars.map((c) => c.box.height));
  if (top < 0.023 * Math.max(w, h) || scale < 14) return page;
  const H = Math.min(h, Math.ceil(top + 8), Math.ceil(0.42 * h));
  pix = pix.subarray(0, 4 * w * H);
  const res = paperResiduals(pix, w, H);
  const tags = [];
  for (const lv of [13, 21, 30, 46]) {
    const ink = maskOf(pix, w, H, lv, res),
      parts = handInk(pix, w, H, ink.slice()).items;
    tags.push(...scan(parts, w, h, ink, top, scale));
    const p = findPair(tags);
    if (p && (p[0].tag.text !== 'NO' || lv === 46)) {
      const lines = page.lines.slice();
      if (!page.vertical) lines.unshift(...p.map((t) => t.tag));
      else
        for (const { tag, x } of p.reverse()) {
          const i = lines.findIndex(
            (l) => l.characters.length && median(l.characters.map((c) => c.box.x)) < x,
          );
          lines.splice(i < 0 ? lines.length : i, 0, tag);
        }
      return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
    }
  }
  return page;
}
