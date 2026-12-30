import { handCells } from './hand-cells.js';
import { paperResiduals } from './contrast.js';
import { handInk } from './hand-lines-ink.js';
import { groupHandLines } from './hand-lines.js';

// Suppress long, straight ruled lines at shallow angles. Skip thick
// strokes and intersections to preserve letters.
export function deRule(ink, w, h, size) {
  const out = ink.slice(),
    step = Math.max(3, Math.round(size / 5));
  for (const [stride, cross, uMax, vMax] of [
    [1, w, w, h],
    [w, 1, h, w],
  ]) {
    for (let p = 0; p < ink.length; p++) {
      if (!ink[p]) continue;
      const u = stride === 1 ? p % w : (p / w) | 0,
        v = stride === 1 ? (p / w) | 0 : p % w;
      if (u < 5 * step || u >= uMax - 5 * step || v < 10 || v >= vMax - 10) continue;
      if (ink[p - 3 * cross] || ink[p + 3 * cross]) continue;
      const far = 5 * step * stride;
      for (let d = -7; d <= 7; d++) {
        const t = far + cross * d;
        if (!ink[p + t] || !ink[p - t]) continue;
        let n = 0;
        for (let r = -4; r <= 4; r++)
          if (r) {
            const z = p + r * step * stride + Math.round((r * d) / 5) * cross;
            if (ink[z] || ink[z - cross] || ink[z + cross]) n++;
            else if (r < 0) break;
          }
        if (n >= 7) {
          out[p] = 0;
          break;
        }
      }
    }
  }
  return out;
}

// A paper surface containing ink has a long tail on one side of the
// local brightness histogram. Use medians within tiles to measure it.
// No absolute brightness thresholds enter the decision.
function tiles(r, w, h, T) {
  const a = [];
  for (let y = 0; y < h; y += T)
    for (let x = 0; x < w; x += T) {
      const end = Math.min(x + T, w),
        bot = Math.min(y + T, h),
        z = new Int32Array(Math.ceil((end - x) / 2) * Math.ceil((bot - y) / 2));
      let n = 0;
      for (let j = y; j < bot; j += 2) for (let i = x; i < end; i += 2) z[n++] = r[j * w + i];
      z.sort();
      const mid = (z[(n - 1) >> 1] + z[n >> 1]) / 2;
      const q = (t) => Math.floor(n * t),
        d = mid - z[q(0.012)],
        b = z[n - 1 - q(0.012)] - mid;
      const peak = Math.max(d, b),
        bg = Math.max(Math.min(d, b), 0.45 * (z[n - 1 - q(0.25)] - z[q(0.25)]));
      const sign = d > b ? -1 : b > d ? 1 : 0,
        snr = peak ? 1 - bg / peak : 0;
      const cx = (x + end) / w - 1,
        cy = (y + bot) / h - 1;
      const weight = Math.max(0.075, 1 - cx * cx - cy * cy);
      a.push({ x, y, end, bot, sign, peak, mid, weight, snr });
    }
  return a;
}
function cleanLines(rgba, w, h, { residuals: r, pivot }) {
  const grade = 0.46;
  const T = Math.max(16, Math.round(Math.max(w, h) / 29)),
    cols = Math.ceil(w / T);
  const a = tiles(r, w, h, T);
  const empty = { vertical: false, lines: [], foreground: 0 };
  if (!pivot) return empty;
  // Look for adjacent tiles with compatible contrast, avoiding borders
  // and backgrounds which differ sharply in brightness or polarity.
  let signTotal = 0;
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    if (!p.peak || p.snr < 0.5) continue;
    let n = 0;
    for (let j = i - cols; j <= i + cols; j += cols)
      for (let m = j - 1; m <= j + 1; m++) {
        const q = a[m];
        if (
          q &&
          p !== q &&
          Math.abs(p.x - q.x) <= T &&
          q.sign === p.sign &&
          q.snr > 0.53 &&
          q.peak > p.peak * 0.5 &&
          q.peak < 2 * p.peak
        )
          n++;
      }
    p.consistent = n;
    if (n >= 1)
      signTotal +=
        p.sign * p.weight * p.snr ** 3 * Math.min(n, 5) * Math.sqrt(p.peak / Math.abs(pivot));
  }
  const sign = Math.sign(signTotal || pivot);
  const regions = a
    .filter((p) => p.sign === sign && p.consistent >= 2 && p.snr > 0.51 && p.weight > 0.14)
    .sort((a, b) => a.peak - b.peak);
  if (regions.length < 3) return empty;
  const typical = regions[Math.floor(0.6 * regions.length)].peak;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < a.length; i++) {
    const p = a[i],
      neighbors = [];
    for (let j = i - 2 * cols; j <= i + 2 * cols; j += cols)
      for (let m = j - 2; m <= j + 2; m++) {
        const q = a[m];
        if (
          q &&
          Math.abs(p.x - q.x) <= 2 * T &&
          q.sign === sign &&
          q.snr > 0.47 &&
          q.peak > typical * 0.38 &&
          q.peak < 2.65 * typical
        )
          neighbors.push(q.peak);
      }
    if (neighbors.length < (p.weight < 0.11 ? 4 : 2)) continue;
    neighbors.sort((a, b) => a - b);
    const peak = neighbors[neighbors.length >> 1],
      local = (peak * 4 + typical) / 5;
    if (p.peak > local * 2.2 || (p.sign !== sign && p.peak > local * 0.6)) continue;
    const limit = Math.max(grade * local, grade * 0.93 * p.peak, (1 - p.snr) * p.peak * 0.85);
    if (p.snr < 0.28 && p.peak > 0.6 * local) continue;
    for (let y = p.y; y < p.bot; y++)
      for (let x = p.x; x < p.end; x++) {
        const k = y * w + x;
        if ((r[k] - p.mid) * sign >= limit) mask[k] = 255;
      }
  }
  const ink = handInk(rgba, w, h, deRule(mask, w, h, T));
  const { vertical, lines } = groupHandLines(ink);
  return { vertical, lines, foreground: ink.points.length };
}

// Screen on the geometric path so proposed masks are compared at a
// common scale. Rare JIS level-two readings can indicate background noise.
export function legibility(lines, reader) {
  let visual = 0,
    penalty = 0,
    n = 0,
    weak = 0,
    bold = 0;
  for (const l of lines) {
    const b = handCells(l);
    const v = reader(l, b, false);
    let m = 0;
    for (const a of l.ink) if (a) m++;
    if (m / (l.w * l.h) > 0.23) bold += v.length;
    for (let j = 0; j < v.length; j++) {
      if (b[j].mark) continue;
      const { confidence: q, scores } = v[j];
      n++;
      visual += q;
      if (q < 0.35) weak++;
      if (scores[0].id >= 2965 && scores[0].id < 6355) penalty++;
    }
  }
  return n ? (visual - 0.35 * penalty - 0.14 * weak - 0.05 * bold) / n : 0;
}

// Count ordinary geometric cells, before language hints or character
// substitution. Bound work on a photograph with a very busy background.
export function localPaper(rgba, w, h, baseCount) {
  const page = cleanLines(rgba, w, h, paperResiduals(rgba, w, h));
  const count = page.lines.reduce((n, l) => n + handCells(l).length, 0);
  if (!count || count > Math.max(160, baseCount * 1.8) || count < Math.min(12, baseCount * 0.24))
    return null;
  return page;
}
