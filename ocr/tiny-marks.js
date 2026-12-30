import { maskOf, handInk } from './hand-lines-ink.js';

const median = (a) => a.sort((a, b) => a - b)[a.length >> 1];
const digit = (c) => /^[0-9０-９]$/.test(c);
const body = (c) => /^[ぁ-ゖァ-ヺ一-龯々ー]$/.test(c);

// The language model can only veto ink-supported proposals. Normalized
// digits are used here for scoring, never as replacements in the page.
function lift(chars, i, mark, revise) {
  const token = (list) =>
    list
      .map((c) => c.text)
      .join('')
      .normalize('NFKC')
      .replace(/[0-9]/g, '0');
  const left = token(chars.slice(Math.max(0, i - 5), i)),
    right = token(chars.slice(i, i + 5));
  function score(seq) {
    let p = left,
      total = 0;
    for (const c of seq) {
      total += revise.value(p, c, { discount: 0.86 });
      p = (p + c).slice(-5);
    }
    return total;
  }
  return score(mark + right) - score(right);
}
export function tinyMarks(page, pix, w, h, revise, numbers = false) {
  if (page.vertical || !page.text || page.text.length > 1800 || Math.min(w, h) < 160) return page;
  const { items, points } = handInk(pix, w, h, maskOf(pix, w, h, 38));
  if (!items.length || items.length > 12000) return page;
  items.sort((a, b) => a.x - b.x);
  // Search only the narrow strip between the two visual boxes. Requiring
  // a single component also rules out most parts of adjacent glyphs.
  function isolated(left, right, center, s) {
    let lo = 0,
      hi = items.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (items[mid].x <= left - s * 0.07) lo = mid + 1;
      else hi = mid;
    }
    let found;
    for (let j = lo; j < items.length && items[j].x < right + s * 0.07; j++) {
      const c = items[j];
      if (Math.abs(c.y - center) >= s * 0.75) continue;
      if (found) return;
      found = c;
    }
    return found;
  }
  let added = 0;
  const lines = page.lines.map((line) => {
    const chars = line.characters;
    if (chars.length < 3 || chars.map((c) => c.text).join('') !== line.text) return line;
    const boxes = chars.map((c) => c.box),
      s = median(boxes.map((b) => b.height)),
      out = [];
    if (s < 12) return line;
    for (let i = 1; i <= chars.length; i++) {
      out.push(chars[i - 1]);
      const prev = chars[i - 1].text,
        next = chars[i]?.text,
        end = i === chars.length;
      const numeric = numbers && digit(prev) && digit(next);
      if (!numeric && (!body(prev) || (!end && !body(next)))) continue;
      const a = boxes[i - 1],
        left = a.x + a.width,
        right = end ? left + s : boxes[i].x;
      const gap = (right - left) / s;
      if (gap < 0.04 || gap > 1.9) continue;
      const center = median(boxes.slice(Math.max(0, i - 2), i + 2).map((b) => b.y + b.height / 2));
      const c = isolated(left, right, center, s);
      if (!c) continue;
      const dx = c.cw / s,
        dy = c.ch / s,
        Y = (c.y - center) / s,
        l = (c.l - left) / s,
        r = (right - 1 - c.r) / s;
      if (
        c.area < 8 ||
        dx < 0.04 ||
        dy < 0.08 ||
        dx > 0.38 ||
        dy > 0.45 ||
        Y < 0.16 ||
        l < -0.15 ||
        r < 0
      )
        continue;
      let xx = 0,
        yy = 0,
        xy = 0,
        core = 0;
      for (let j = c.start; j < c.end; j++) {
        const x = (points[j] % w) - c.x,
          y = Math.floor(points[j] / w) - c.y;
        xx += x * x;
        yy += y * y;
        xy += x * y;
        if (Math.abs(x) < 0.19 * c.cw && Math.abs(y) < 0.19 * c.ch) core++;
      }
      const corr = xy / Math.sqrt(xx * yy || 1),
        fill = c.area / (c.cw * c.ch);
      const d1 = lift(chars, i, numeric ? '.' : '、', revise),
        d2 = lift(chars, i, numeric ? ',' : '。', revise);
      let mark;
      if (numeric) {
        // Thousands separators preserve all digits and require exactly three
        // following digits in an explicitly labelled yen amount. Decimal points
        // require a compact, separate dot and a scientific or unit suffix.
        const prefix = chars
          .slice(0, i)
          .map((b) => b.text)
          .join('')
          .normalize('NFKC');
        const suffix = chars
          .slice(i)
          .map((b) => b.text)
          .join('')
          .normalize('NFKC');
        if (
          /番号|型番|品番|口座|認証|コード|ID|No[.]/i.test(prefix) ||
          !/(?:^|[^0-9.,-])[0-9]{1,3}$/.test(prefix)
        )
          continue;
        if (dx < 0.2 && dy < 0.41 && Y < 0.58 && d2 > 7 && d2 > d1 + 3 && /^\d{3}円/.test(suffix))
          mark = ',';
        if (
          dx < 0.21 &&
          dy < 0.26 &&
          Y < 0.55 &&
          l > 0.015 &&
          r > 0.005 &&
          fill > 0.45 &&
          d1 >= 4 &&
          d1 > d2 + 2.5 &&
          /^\d{1,3}(?:×10|[mkμn]?(?:m|s|Hz|g|W|J|V|Pa|A|K|N|L|F|C|T|eV)(?![A-Za-z]))/.test(suffix)
        )
          mark = '.';
      } else if (end) {
        if (
          l > -0.05 &&
          dx > 0.15 &&
          dy > 0.13 &&
          dx > 0.55 * dy &&
          dx < 1.6 * dy &&
          ((core < 0.11 * c.area && fill < 0.69) ||
            (d2 > 1 && d2 > d1 + 1 && dy > 0.21 && fill < 0.8))
        )
          mark = '。';
        if (
          l > 0.02 &&
          l < 0.56 &&
          dx < 0.13 &&
          dy > 0.11 &&
          dy > 1.3 * dx &&
          fill > 0.5 &&
          corr < 0.5 &&
          Y > 0.25
        )
          mark = '、';
      } else if (
        0.4 < gap &&
        gap < 1.2 &&
        l > 0.01 &&
        r > 0.1 &&
        d1 > 0.9 &&
        corr > 0.1 &&
        fill > 0.55 &&
        dx < 0.24 &&
        dy < 0.35
      )
        mark = '、';
      if (!mark) continue;
      const box = { x: c.l, y: c.t, width: c.cw, height: c.ch };
      const other = { '、': '。', '。': '、', '.': ',', ',': '.' }[mark];
      out.push({ text: mark, plain: mark, candidates: [mark, other], confidence: 0.5, box });
      added++;
    }
    return out.length === chars.length
      ? line
      : { ...line, text: out.map((c) => c.text).join(''), characters: out };
  });
  return added && added <= Math.max(2, 0.05 * page.text.length)
    ? { ...page, lines, text: lines.map((l) => l.text).join('\n') }
    : page;
}
