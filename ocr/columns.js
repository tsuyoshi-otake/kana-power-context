import { handInk } from './hand-lines-ink.js';
import { groupHandLines } from './hand-lines.js';
import { pageBox } from './hand-page.js';
import { level } from './level.js';

const chars = (p) => p.lines.flatMap((l) => l.characters);
const avg = (cs, f) => cs.reduce((s, c) => s + f(c), 0) / Math.max(1, cs.length);
const med = (a) => a.sort((a, b) => a - b)[a.length >> 1];
const conf = (p) => avg(chars(p), (c) => c.confidence);

export function need(page, direct, w, h) {
  if (Math.min(w, h) < 210 || w * h > 5000000) return false;
  const n = chars(page).length;
  if (!n || n > 700) return false;
  const avg = conf(page);
  return (
    avg < 0.75 ||
    (n < 60 && avg < 0.87) ||
    (n < 80 && avg < 0.84) ||
    (direct.text.length > 2 * n && avg < 0.93)
  );
}
// Horizontal rows starting near the same margin are common on handwritten
// lists. The first-pass vertical segmentation may follow a column of digits.
export function project(pixels, w, h) {
  if (!pixels) return;
  const fg = handInk(pixels, w, h),
    layout = groupHandLines(fg, false),
    s = fg.scale;
  const bands = layout.lines.filter(
    (l) => l.w > 3 * s && l.h < 2.25 * s && l.h > 0.48 * s && Math.abs(l.slope) < 0.21,
  );
  if (bands.length < 3 || bands.length > 20 || s < 12) return;
  const left = med(bands.map((l) => l.origin)),
    unit = med(bands.map((l) => l.w / s));
  const core = bands.filter(
    (l) => Math.abs(l.origin - left) < 1.62 * s && l.w / s > unit * 0.47 && l.w / s < unit * 1.95,
  );
  if (core.length < Math.max(3, 0.54 * bands.length)) return;
  const spans = core.map((l) => l.cross + (l.origin + l.w / 2) * l.slope + l.h / 2);
  const spacing = spans.slice(1).map((y, i) => (y - spans[i]) / s);
  const distance = med([...spacing]);
  if (
    distance < 0.84 ||
    distance > 4.5 ||
    spacing.some((q) => q < 0.51) ||
    avg(spacing, (t) => +(Math.abs(t - distance) < 0.46 * distance)) < 0.54
  )
    return;
  if (core.reduce((a, l) => a + l.w / s, 0) > 230) return;
  const quality =
    core.length * (0.65 + (0.35 * core.length) / bands.length) * Math.min(1, unit / 6);
  return { core, unit, s, quality };
}
export function decodeBands(proposal, read, w, h) {
  const lines = [];
  for (const line of proposal.core) {
    const { ink } = line,
      margin = 6,
      u = line.w + 2 * margin,
      v = line.h + 2 * margin;
    const px = new Uint8ClampedArray(u * v * 4).fill(255);
    for (let i = 0; i < ink.length; i++)
      if (ink[i]) {
        const j = 4 * ((i % line.w) + margin + (margin + Math.floor(i / line.w)) * u);
        px[j] = px[j + 1] = px[j + 2] = 0;
      }
    const row = read(px, u, v, false).lines[0];
    if (!row) continue;
    const characters = row.characters.map((c) => {
      const b = c.box;
      const x = Math.max(0, b.x - margin),
        y = Math.max(0, b.y - margin);
      const rect = {
        x,
        y,
        width: Math.min(line.w - x, b.width),
        height: Math.min(line.h - y, b.height),
      };
      return { ...c, box: pageBox(line, rect, w, h) };
    });
    if (
      characters.some(
        (c) =>
          c.box.width <= 0 ||
          c.box.height <= 0 ||
          c.box.x < 0 ||
          c.box.y < 0 ||
          c.box.x + c.box.width > w ||
          c.box.y + c.box.height > h,
      )
    )
      continue;
    lines.push({ ...row, characters });
  }
  return { kind: 'text', lines, vertical: false, text: lines.map((l) => l.text).join('\n') };
}
// When ruling and shadows dominate the first mask, compare the support
// across the entire page. Reject a longer output made of mostly short,
// uncertain fragments. Do not compare with a transcript or a target length.
export function trust(q) {
  const cs = chars(q);
  let cost = 0;
  for (let i = 0; i < cs.length; i++) {
    const t = cs[i].text;
    if (i > 1 && t === cs[i - 1].text && t === cs[i - 2].text && !/[0-9０-９]/.test(t))
      cost += 0.86;
    if (cs[i].confidence < 0.36) cost += 0.23;
  }
  return conf(q) - cost / Math.max(1, cs.length);
}
export function choosePage(p, alt, horizontal) {
  const n = chars(p).length,
    t = trust(p);
  let best = p,
    bt = t;
  if (alt?.text) {
    const a = chars(alt),
      m = a.length,
      v = trust(alt),
      same = alt.vertical === p.vertical;
    const substantial = alt.lines.filter((l) => l.characters.length >= 4).length;
    const lost = m > 1.22 * n && (same || p.vertical || t < 0.65);
    // Avoid letting a few isolated marks determine the whole writing axis.
    const broken =
      !same &&
      m > 1.55 * n &&
      v > 0.76 &&
      v > t - 0.07 &&
      p.lines.filter((l) => l.characters.length < 4).length >= p.lines.length * 0.28 &&
      substantial >= Math.max(3, alt.lines.length * 0.55);
    const comparable = m >= 0.78 * n && m <= 1.24 * n;
    const noisy = t < 0.76 && v > t + 0.12 && m >= 0.53 * n;
    if (
      v > 0.59 &&
      substantial >= 2 &&
      m <= Math.max(225, n * 2.2) &&
      (noisy ||
        broken ||
        (lost && v > t - 0.042) ||
        (same && comparable && v > t + 0.015) ||
        (same && v > t - 0.03 && m > 1.065 * n && t < 0.74) ||
        (p.vertical && !alt.vertical && v > t + 0.045 && m > 0.88 * n))
    ) {
      best = alt;
      bt = v;
    }
  }
  // A repeated horizontal left margin can be more informative than the
  // direction of the connected components in a short list.
  if (p.vertical && best.vertical)
    for (const o of horizontal) {
      const a = o.q,
        m = chars(a).length,
        v = trust(a);
      if (
        !a.text ||
        o.unit < 4.8 ||
        a.lines.length < 4 ||
        a.lines.length > 16 ||
        m < Math.max(20, 1.05 * n)
      )
        continue;
      const numeric = a.lines.filter((l) => /[0-9０-９]/.test(l.text)).length;
      const items = numeric >= 0.36 * a.lines.length && a.lines.length >= 5;
      if (v > 0.56 && (items || (m >= 2 * n && v > 0.67)) && (best.vertical || v > bt)) {
        best = a;
        bt = v;
      }
    }
  return best;
}
export function rescue(p, { direct, w, h, gray, pixels, read, readLine }) {
  if (!need(p, direct, w, h)) return p;
  const enhanced = level(gray, w, h),
    alt = enhanced && read(enhanced, w, h);
  const proposals = [];
  if (p.vertical && p.text.length < 100) {
    for (const image of [pixels, enhanced]) {
      const route = project(image, w, h);
      if (route && route.core.length >= 4 && route.unit >= 4.8 && route.core.length <= 16)
        proposals.push({ ...route, q: decodeBands(route, readLine, w, h) });
    }
  }
  return choosePage(p, alt, proposals);
}
