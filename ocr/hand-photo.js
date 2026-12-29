import { paperResiduals } from './contrast.js';
import { maskOf, handInk } from './hand-lines-ink.js';
import { groupHandLines } from './hand-lines.js';
import { handCells } from './hand-cells.js';
import { rescueLines } from './hand-rescue.js';

// Score a proposed layout before running any character networks. Text
// tends to give a consistent character size, plausible ink densities and
// aligned lines. Excluding punctuation avoids penalizing small commas.
function inspect(page, foreground, pixels) {
  let usable = 0,
    count = 0,
    whole = 0,
    ink = 0,
    wide = 0;
  const margin = [];
  for (const l of page.lines) {
    const S = l.scale;
    let marks = 0,
      nonzero = 0;
    for (const c of l.ink) nonzero += c !== 0;
    ink += nonzero;
    const cells = handCells(l);
    const side = l.vertical ? l.w : l.h;
    const along = l.vertical ? l.h : l.w;
    if (along > 4 * S) margin.push(l.origin / S);
    for (const b of cells) {
      if (b.mark) {
        marks++;
        continue;
      }
      const { x, y, width: w, height: h } = b;
      let area = 0;
      for (let j = y; j < y + h; j++)
        for (let i = x; i < x + w; i++) area += l.ink[j * l.w + i] !== 0;
      const length = Math.max(w, h) / S,
        density = area / (w * h);
      if (
        length >= 0.55 &&
        length < 1.4 &&
        Math.min(w, h) > 0.26 * S &&
        density > 0.08 &&
        density < 0.47 &&
        area > 0.055 * S * S
      )
        usable++;
      count++;
    }
    if (side > 1.72 * S) wide += cells.length - marks;
    whole += cells.length;
  }
  if (!count) return { page, score: -1, count: 0 };
  const coverage = Math.min(1, ink / Math.max(1, foreground || ink));
  const aligned = margin.filter((x, i) =>
    margin.some((t, j) => i !== j && Math.abs(t - x) < 0.85),
  ).length;
  const purity = usable / count;
  const score =
    purity +
    0.21 * coverage -
    (0.09 * wide) / count +
    (0.09 * aligned) / Math.max(1, margin.length) -
    0.16 * Math.max(0, 1 - count / 30) -
    (page.lines.length < 3 ? 0.07 : 0) -
    (foreground > pixels * 0.06 && coverage < 0.78 ? 0.16 : 0) -
    (page.lines.length > 18 && coverage < 0.75 ? 0.11 : 0);
  return { page, score, count: whole, purity, coverage };
}

export function photoLines(rgba, w, h) {
  const residual = paperResiduals(rgba, w, h);
  const level = (t) => {
    const ink = handInk(rgba, w, h, maskOf(rgba, w, h, t, residual));
    return inspect(groupHandLines(ink), ink.points.length, w * h);
  };
  const first = level(33);
  let best = first;
  if (
    first.count &&
    first.purity > 0.63 &&
    (first.coverage > 0.78 ||
      (first.coverage > 0.46 && first.count < 250 && first.page.lines.length < 13))
  )
    return first.page;
  const alternative = rescueLines(rgba, w, h);
  const consider = (c) => {
    if (
      c.score > best.score &&
      (c.count >= 0.36 * first.count ||
        first.purity < 0.59 ||
        !first.count ||
        first.coverage < 0.36 ||
        (first.count > 3 * c.count && first.coverage < 0.75 && first.score < c.score - 0.17))
    )
      best = c;
  };
  consider(inspect(alternative, alternative.foreground, w * h));
  for (const t of [55, 73, 86]) consider(level(t));
  if (best.score < 0.56) {
    consider(level(97));
    consider(level(105));
  }
  if (best.score < first.score + 0.045) best = first;
  // When both masks give comparable amounts of usable text, let the
  // recognizer check that improving the layout did not erase faint strokes.
  if (
    best !== first &&
    first.purity > 0.36 &&
    first.count > 0.62 * best.count &&
    first.count < 1.65 * best.count &&
    first.page.vertical === best.page.vertical
  ) {
    return {
      ...best.page,
      other: first.page,
      bias: Math.min(0.04, (best.score - first.score) * 0.08),
    };
  }
  return best.page;
}
