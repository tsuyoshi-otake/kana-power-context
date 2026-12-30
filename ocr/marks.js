import { maskOf, handInk } from './hand-lines-ink.js';

const median = (a) => a.sort((a, b) => a - b)[a.length >> 1];
const digit = (c) => /^[0-9０-９]$/.test(c);
const body = (c) => digit(c) || /^[ぁ-ゖァ-ヺ一-龯々ー]$/.test(c);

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

function detect(component, points, w, chars, i, scale, offset, gap, l, r, revise, numbers, v) {
  const c = component;
  const a = (v ? c.ch : c.cw) / scale,
    b = (v ? c.cw : c.ch) / scale;
  const end = i === chars.length;
  const numeric = !end && digit(chars[i - 1].text) && digit(chars[i].text);
  if (numeric) {
    if (
      !numbers ||
      c.area < 7 ||
      a < 0.04 ||
      b < 0.04 ||
      a > 0.25 ||
      b > 0.33 ||
      l < 0 ||
      r < 0 ||
      gap < 0.14 ||
      gap > 0.8 ||
      offset < 0.19 ||
      offset > 0.58
    )
      return;
    const comma = lift(chars, i, ',', revise);
    if (
      comma >= 5 &&
      i + 3 <= chars.length &&
      chars.slice(i, i + 3).every((q) => digit(q.text)) &&
      !digit(chars[i + 3]?.text)
    )
      return ',';
    const dot = lift(chars, i, '.', revise);
    if (dot >= 4 && dot > comma + 2) return '.';
    return;
  }
  if (
    c.area < 5 ||
    l < 0.06 ||
    r < 0.09 ||
    offset < 0.18 ||
    offset > 0.82 ||
    a < 0.045 ||
    a > 0.43 ||
    b < 0.055 ||
    b > 0.51 ||
    gap < 0.4 ||
    gap > 1.7 ||
    (end && l > 0.58)
  )
    return;
  let xy = 0,
    xx = 0,
    yy = 0,
    core = 0;
  for (let j = c.start; j < c.end; j++) {
    const p = points[j],
      u = (p % w) - (c.l + c.r) / 2,
      t = Math.floor(p / w) - (c.t + c.b) / 2;
    xy += u * t;
    xx += u * u;
    yy += t * t;
    if (Math.abs(u) < 0.19 * c.cw && Math.abs(t) < 0.19 * c.ch) core++;
  }
  const corr = xy / Math.sqrt(xx * yy || 1);
  const ring = core < 0.08 * c.area && a > 0.16 && b > 0.16 && a > 0.67 * b && a < 1.38 * b;
  if (ring) {
    if (end && (c.area > 0.65 * c.cw * c.ch || corr > 0.44)) return;
  } else if (corr < (end ? 0.5 : -0.04) || a > 1.88 * b || b > 3.2 * a) return;
  const mark = ring ? '。' : '、';
  if (!end && lift(chars, i, mark, revise) < -0.3) return;
  return mark;
}

// Locate isolated ink between boxes, never synthesize a mark from spacing.
// The axis perpendicular to writing is positive downwards or to the right.
export function restoreMarks(page, rgba, w, h, revise, numbers = false) {
  const v = page.vertical;
  if (!page.lines.length || Math.min(w, h) < 160 || page.text.length > 1800) return page;
  const { items, points } = handInk(rgba, w, h, maskOf(rgba, w, h, 35));
  if (!items.length || items.length > 12000) return page;
  const [x, y, width, height] = v ? ['y', 'x', 'height', 'width'] : ['x', 'y', 'width', 'height'];
  items.sort((a, b) => a[x] - b[x]);
  let added = 0;
  const lines = page.lines.map((line) => {
    const chars = line.characters;
    if (chars.length < 4) return line;
    const boxes = chars.map((c) => c.box);
    const s = median(boxes.map((b) => b[height]));
    if (s < 12) return line;
    const out = [];
    for (let i = 1; i <= chars.length; i++) {
      out.push(chars[i - 1]);
      const end = i === chars.length;
      if (!body(chars[i - 1].text) || (!end && !body(chars[i].text))) continue;
      const left = boxes[i - 1][x] + boxes[i - 1][width],
        right = end ? left + 1.1 * s : boxes[i][x];
      const gap = (right - left) / s;
      if (gap < 0.14 || gap > 1.7) continue;
      const center = median(
        boxes.slice(Math.max(0, i - 3), i + 3).map((b) => b[y] + b[height] * 0.5),
      );
      let lo = 0,
        hi = items.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (items[mid][x] < left) lo = mid + 1;
        else hi = mid;
      }
      let found,
        area = 0;
      for (let j = lo; j < items.length && items[j][x] < right; j++) {
        const c = items[j];
        if (Math.abs(c[y] - center) > 0.82 * s) continue;
        area += c.area;
        if (!found || c.area > found.area) found = c;
      }
      if (!found || area > 1.06 * found.area) continue;
      const c = found,
        d = (v ? c.ch : c.cw) * 0.5;
      const mark = detect(
        c,
        points,
        w,
        chars,
        i,
        s,
        (c[y] - center) / s,
        gap,
        (c[x] - d - left) / s,
        (right - c[x] - d) / s,
        revise,
        numbers,
        v,
      );
      if (!mark) continue;
      added++;
      const box = { x: c.l, y: c.t, width: c.cw, height: c.ch };
      const other = { '、': '。', '。': '、', '.': ',', ',': '.' }[mark];
      out.push({ text: mark, plain: mark, candidates: [mark, other], confidence: 0.5, box });
    }
    return out.length === chars.length
      ? line
      : { ...line, text: out.map((c) => c.text).join(''), characters: out };
  });
  if (!added || added > Math.max(3, page.text.length * 0.08)) return page;
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
