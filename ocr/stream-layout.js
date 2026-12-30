import { maskOf, handInk } from './hand-lines-ink.js';
import { groupHandLines } from './hand-lines.js';
import { paperResiduals } from './contrast.js';
function summary(rows, w, h) {
  const all = rows.flatMap((r) => r.cells),
    n = all.length || 1;
  const small = rows.map((t) => t.line.scale).sort((a, b) => a - b)[rows.length >> 1] || 0;
  const coverage = rows.reduce((s, { line: l }) => Math.max(s, l.vertical ? l.h / h : l.w / w), 0);
  const confidence = all.reduce((s, a) => s + a.confidence, 0) / n;
  const dubious = all.filter((a) => /[一-龯]/.test(a.choices[0]) && a.confidence < 0.72).length / n;
  return { small, coverage, confidence, dubious, length: all.length };
}
// Check the other direction only when enough characters support an
// estimate of confidence. An alternative must use more compact lines.
export function layoutTrial(rows, w, h) {
  const { confidence, dubious, length } = summary(rows, w, h);
  return length >= 25 && length < 380 && (confidence < 0.7 || dubious > 0.18);
}
export function alternate(rgba, w, h, rows, v) {
  if (!layoutTrial(rows, w, h)) return null;
  const residual = paperResiduals(rgba, w, h);
  if (!residual.pivot) return null;
  const lines = rows.map((x) => x.line);
  function metric(lines) {
    if (!lines.length || lines.length > 35) return null;
    const size = lines.map((l) => l.scale).sort((a, b) => a - b)[lines.length >> 1];
    const n = lines.reduce((m, l) => m + (l.vertical ? l.h : l.w) / size, 0);
    const across = lines.reduce((m, l) => m + (l.vertical ? l.w : l.h) / size, 0) / lines.length;
    const slope = lines.reduce((m, l) => m + Math.abs(l.slope), 0) / lines.length;
    const width = Math.max(...lines.map((l) => (l.vertical ? l.h / h : l.w / w)));
    return { size, n, across, slope, width };
  }
  const before = metric(lines);
  if (!before) return null;
  const raw = handInk(rgba, w, h, maskOf(rgba, w, h, 33, residual));
  if (raw.scale < 0.012 * Math.max(w, h)) return null;
  const p = groupHandLines(raw, !v);
  const x = metric(p.lines);
  if (
    !x ||
    x.n < 18 ||
    x.n > 290 ||
    x.width < 0.25 ||
    x.slope > 0.22 ||
    x.across > 2.05 ||
    p.lines.length < 3 ||
    p.lines.length > 3 * lines.length
  )
    return null;
  if (x.n < 0.45 * before.n || x.n > 1.9 * before.n || x.across > before.across * 0.97) return null;
  return p;
}
export function useLayout(a, b, w, h) {
  if (!b.length) return false;
  const measure = (x) => {
    const q = summary(x, w, h);
    const score = q.confidence - 0.37 * q.dubious + 0.14 * Math.min(1, q.coverage * 1.5);
    return { ...q, score };
  };
  const x = measure(a),
    y = measure(b);
  if (y.length < Math.max(10, 0.46 * x.length) || y.length > Math.max(220, 1.65 * x.length))
    return false;
  return y.score > x.score + 0.047;
}
