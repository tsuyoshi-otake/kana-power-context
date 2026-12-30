import { cleanRows } from './hand-context.js';
import { legibility, localPaper } from './hand-paper.js';
import { photoLines } from './hand-photo.js';
import { readHandLine } from './hand-variants.js';
import { createHandReader } from './hand-read.js';
import { mixedLine } from './hand-script.js';

// Rectify only the cross-line axis. For a sheared rectangle both extreme
// projections occur at its endpoints. Return bounds on the original page.
export function pageBox(line, rect, w, h) {
  const { vertical, origin, cross, slope } = line;
  const a = origin + (vertical ? rect.y : rect.x);
  const b = a + (vertical ? rect.height : rect.width);
  const d0 = Math.round(slope * a),
    d1 = Math.round(slope * (b - 1));
  const start = cross + (vertical ? rect.x : rect.y);
  const c = Math.max(0, start + Math.min(d0, d1));
  const d = Math.min(
    vertical ? w : h,
    start + (vertical ? rect.width : rect.height) + Math.max(d0, d1),
  );
  return vertical
    ? { x: c, y: a, width: d - c, height: b - a }
    : { x: a, y: c, width: b - a, height: d - c };
}

// Prefer a consistent reading with strong visual support. Compare the
// corresponding lines only when their positions agree. Otherwise choose a
// complete page; mixing unmatched lines could duplicate or drop a row.
function reliability(chars) {
  let total = 0;
  for (const { text, confidence, plain } of chars) {
    if (/^[、。]$/u.test(text)) total += 0.35;
    else
      total += confidence + (plain === text ? 0.07 : 0) + (/^\p{Script=Han}$/u.test(text) ? 0.13 : 0);
  }
  return total / Math.max(1, chars.length);
}

export function resolveReadings(main, other, bias, vertical) {
  const center = (l) =>
    l.characters.reduce((s, { box: b }) => s + (vertical ? b.x + b.width / 2 : b.y + b.height / 2), 0) /
    l.characters.length;
  const better = (a, b) => {
    const ratio = b.length / Math.max(1, a.length);
    const adjustment = Math.max(-0.12, Math.min(0.12, 0.17 * (ratio - 1)));
    return reliability(b) + adjustment > reliability(a) + bias;
  };
  if (
    main.length === other.length &&
    main.every(
      (l, i) =>
        Math.abs(center(l) - center(other[i])) <
        Math.max(...l.characters.map(({ box: b }) => (vertical ? b.width : b.height))) * 0.55,
    )
  ) {
    return main.map((l, i) => (better(l.characters, other[i].characters) ? other[i] : l));
  }
  return better(
    main.flatMap((l) => l.characters),
    other.flatMap((l) => l.characters),
  )
    ? other
    : main;
}

export function reading(line, cells, w, h) {
  const characters = cells.map((b) => ({
    text: b.choices[0],
    box: pageBox(line, b, w, h),
    plain: b.plain,
    candidates: b.choices,
    confidence: b.confidence,
  }));
  return { text: characters.map((c) => c.text).join(''), characters };
}

export function readPageLines(page, reader, w, h, step, refine) {
  const lines = [];
  for (const line of page.lines) {
    const cells = readHandLine(line, reader);
    const first = mixedLine(line, cells);
    const row = reading(line, reader.terms(first, line.vertical), w, h);
    // Select the page and the source image for each line using the original
    // confidences. Only the selected reading incurs the cost of a second pass.
    if (refine?.page) row.input = { line, cells, first };
    else if (refine && !line.vertical)
      row.revise = () => {
        const next = refine(line, cells, first);
        return next === first ? row : reading(line, reader.terms(next, false), w, h);
      };
    if (row.characters.length) lines.push(row);
    step?.();
  }
  return lines;
}

// A large difference justifies redoing the layout too. A small one only
// justifies comparing readings along the same writing axis.
export function choosePaper(page, other, pair, recheck, literal = false) {
  let { vertical, lines } = page;
  if (other?.lines.length) {
    const gain = other.st - page.st;
    if (gain > 0.04) ({ vertical, lines } = other);
    else if (gain > 0.01 && vertical === other.vertical)
      lines = resolveReadings(lines, other.lines, 0, vertical);
  }
  if (recheck) ({ lines, vertical } = recheck(lines, vertical, Math.max(page.st, other?.st ?? 0)));
  else if (!vertical) lines = lines.map((row) => (row.revise ? row.revise() : row));
  if (!literal) lines = cleanRows(lines, vertical, pair);
  return { kind: 'text', vertical, text: lines.map((l) => l.text).join('\n'), lines };
}

// Input is 8-bit RGBA with straight alpha. Only pixels and dimensions reach
// inference. The optional callback permits incremental display in a Worker.
export async function createHandwritingReader(read, refine) {
  const reader = await createHandReader(read);
  refine?.prepare?.(reader);
  return function recognize(rgba, w, h, onProgress, layout) {
    if (!(rgba instanceof Uint8Array || rgba instanceof Uint8ClampedArray))
      throw new TypeError('8ビットのRGBA画像を指定してください。');
    const page = layout || photoLines(rgba, w, h);
    const total = page.lines.length + (page.other?.lines.length || 0);
    let n = 0;
    const decode = (p) =>
      readPageLines(
        p,
        reader,
        w,
        h,
        () => {
          n++;
          if (n < total) onProgress?.(n, total);
        },
        refine,
      );
    const main = decode(page);
    const lines = page.other
      ? resolveReadings(main, decode(page.other), page.bias, page.vertical)
      : main;
    let st = legibility(page.lines, reader);
    if (page.other) st = Math.max(st, legibility(page.other.lines, reader));
    let other;
    if (!layout && st < 0.585) {
      const count = lines.reduce((n, l) => n + l.characters.length, 0);
      const local = localPaper(rgba, w, h, count);
      if (local) {
        const quality = legibility(local.lines, reader);
        if (quality - st > 0.01)
          other = {
            st: quality,
            vertical: local.vertical,
            lines: readPageLines(local, reader, w, h, undefined, refine),
          };
      }
    }
    const recheck = refine?.page
      ? (rows, vertical, quality) => refine.page({ rows, vertical, quality, rgba, w, h, reader })
      : undefined;
    const result = choosePaper(
      { lines, vertical: page.vertical, st },
      other,
      reader.pair,
      recheck,
      refine?.literal,
    );
    if (total) onProgress?.(total, total);
    return result;
  };
}
