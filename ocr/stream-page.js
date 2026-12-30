// Pick a paper mask using whole-line geometry alone. There are no per-character
// segments or classifier calls. Keep the first proposal if it is coherent.
import { handInk, maskOf } from './hand-lines-ink.js';
import { groupHandLines } from './hand-lines.js';
import { rescueLines } from './hand-rescue.js';
import { paperResiduals } from './contrast.js';
function measure(page, foreground, pixels, length, kind) {
  const { lines } = page;
  if (!lines.length) return { value: -2, span: 0, page, kind };
  let covered = 0,
    total = 0,
    coherent = 0,
    span = 0,
    wide = 0;
  for (const row of lines) {
    const n = row.vertical ? row.h : row.w;
    const m = row.vertical ? row.w : row.h;
    const units = n / row.scale;
    let ink = 0;
    for (const x of row.ink) ink += !!x;
    const density = ink / (n * row.scale);
    const width = m / row.scale;
    const normal =
      width > 0.56 && width < 1.94 && density > 0.044 && density < 0.42 && Math.abs(row.slope) < 0.2;
    if (normal) coherent += units;
    if (width > 1.8) wide += units;
    covered += ink;
    total += units;
    span = Math.max(span, n / length);
  }
  const coverage = Math.min(1, covered / Math.max(1, foreground));
  const clean = coherent / total;
  const value =
    0.34 * coverage +
    0.38 * clean +
    0.1 * Math.min(1, span * 2) +
    0.16 * Math.min(1, total / 32) +
    0.08 * Math.min(1, lines.length / 4) -
    (0.2 * wide) / total -
    0.16 * Math.min(2, Math.max(0, foreground / pixels - 0.062) / 0.045) -
    0.07 * Math.min(2, Math.max(0, lines.length - 15) / 12);
  const reliable =
    coverage > 0.49 &&
    clean > 0.67 &&
    foreground < 0.078 * pixels &&
    lines.length <= 16 &&
    wide < 0.23 * total;
  return { value, span, page, kind, coverage, total, reliable };
}
export function streamPage(rgba, w, h) {
  const residual = paperResiduals(rgba, w, h);
  const inspect = (page, fg, kind) => measure(page, fg, w * h, Math.max(w, h), kind);
  const threshold = (t) => {
    const a = handInk(rgba, w, h, maskOf(rgba, w, h, t, residual));
    return inspect(groupHandLines(a), a.points.length, t);
  };
  const first = threshold(33);
  if (!residual.pivot || first.reliable) return first;
  let best = first;
  const consider = (x) => {
    if (x.value <= best.value || !x.total) return;
    if (first.total && x.total < 0.32 * first.total && first.coverage > 0.52 && first.value > 0.63)
      return;
    best = x;
  };
  const alt = rescueLines(rgba, w, h);
  consider(inspect(alt, alt.foreground, 'local'));
  for (const t of [55, 73, 86]) consider(threshold(t));
  return best.value > first.value + 0.074 ? best : first;
}
