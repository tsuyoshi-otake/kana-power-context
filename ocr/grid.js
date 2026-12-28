import { rectify, tracks } from './grid-fit.js';

function rules(p, vertical, gap) {
  const min = vertical ? 0 : Math.max(25, p.w * 0.075);
  const raw = tracks(p.rules, p.w, p.h, vertical)
    .filter((line) => Math.abs(line.a) < 0.026 && line.r - line.l >= min)
    .map(({ l, r, a, b, w }) => ({ l, r, z: a * (l + r) * 0.5 + b, d: w + Math.abs(a * (r - l)) }));
  // Double underlines can merge and separate repeatedly at low resolution;
  // supplement their center tracks with long runs after rectification.
  if (!vertical)
    for (let y = 0; y < p.h; y++) {
      let l = -1,
        last = -1;
      for (let x = 0; x <= p.w; x++) {
        if (x < p.w && p.rules[y * p.w + x]) {
          if (l < 0) l = x;
          last = x;
        }
        if (l >= 0 && (x - last > 1 || x === p.w)) {
          if (last - l >= p.w * 0.13) raw.push({ l, r: last, z: y, d: 1 });
          l = -1;
        }
      }
    }
  raw.sort((a, b) => b.r - b.l - (a.r - a.l));
  const merged = [];
  for (const line of raw) {
    const old = merged.find(
      (e) => Math.abs(e.z - line.z) <= gap * 0.54 && line.r >= e.l - gap && line.l <= e.r + gap,
    );
    if (!old) {
      merged.push(line);
      continue;
    }
    const low = Math.min(old.z - old.d / 2, line.z - line.d / 2);
    const high = Math.max(old.z + old.d / 2, line.z + line.d / 2);
    old.l = Math.min(line.l, old.l);
    old.r = Math.max(line.r, old.r);
    old.z = (low + high) / 2;
    old.d = high - low;
  }
  return merged
    .filter((line) => line.d < gap * 2)
    .map((line) => ({ ...line, z: Math.round(line.z) }))
    .sort((a, b) => a.z - b.z);
}

function connections(p, hLines, vLines, gap) {
  const joined = [];
  for (const v of vLines) {
    const hits = hLines.filter(
      (h) => h.l <= v.z + gap && h.r >= v.z - gap && h.z >= v.l - gap && h.z <= v.r + gap,
    );
    if (hits.length < 2) continue;
    function coverage(l, r) {
      let count = 0;
      for (let y = l; y <= r; y++) {
        const i = y * p.w + v.z;
        if ((v.z > 0 && p.rules[i - 1]) || p.rules[i] || (v.z < p.w - 1 && p.rules[i + 1])) count++;
      }
      return count / (r - l + 1);
    }
    // A handwritten downstroke may line up with a column divider above it.
    // Each outermost span must be supported right to its far intersection.
    while (hits.length > 2 && coverage(hits.at(-2).z, hits.at(-1).z) < 0.86) hits.pop();
    while (hits.length > 2 && coverage(hits[0].z, hits[1].z) < 0.86) hits.shift();
    const l = hits[0].z,
      r = hits.at(-1).z;
    if (coverage(l, r) < (hits.length > 2 ? 0.8 : 0.94)) continue;
    joined.push({ ...v, l, r, hits: new Set(hits) });
  }
  return joined;
}

function groups(horizontal, vertical, gap) {
  // Partition by shared grid lines, not the bounding box of the document.
  // Account details above and item rows below may reuse the same columns.
  const parts = new Map();
  for (const rule of horizontal) parts.set(rule, [rule]);
  for (const { hits } of vertical) {
    const target = parts.get(hits.values().next().value);
    for (const h of hits) {
      const other = parts.get(h);
      if (other === target) continue;
      for (const line of other) {
        target.push(line);
        parts.set(line, target);
      }
    }
  }
  const result = [];
  for (const lines of new Set(parts.values())) {
    if (lines.length < 2) continue;
    lines.sort((a, b) => a.z - b.z);
    const rows = [];
    let l = Infinity,
      t = Infinity,
      r = 0,
      b = 0;
    for (const top of lines) {
      const sides = vertical.filter((v) => v.hits.has(top) && v.r > top.z);
      const cells = [];
      for (let i = 1; i < sides.length; i++) {
        const left = sides[i - 1],
          right = sides[i];
        // A merged cell ends at the first rule spanning both side edges.
        const bottom = lines.find((h) => h.z > top.z + gap && left.hits.has(h) && right.hits.has(h));
        if (!bottom || right.z - left.z < gap) continue;
        const x = left.z + 1,
          y = top.z + 1;
        const width = right.z - x,
          height = bottom.z - y;
        cells.push({ x, y, width, height });
        l = Math.min(l, left.z);
        r = Math.max(r, right.z);
        t = Math.min(t, top.z);
        b = Math.max(b, bottom.z);
      }
      if (cells.length) rows.push(cells);
    }
    if (rows.some((row) => row.length > 1))
      result.push({ x: l, y: t, width: r - l + 1, height: b - t + 1, rows });
  }
  return result.sort((a, b) => a.y - b.y || a.x - b.x);
}

function erase(p, lines, vertical) {
  const { ink, w, h } = p;
  const n = vertical ? h : w,
    m = vertical ? w : h;
  for (const { l, r, z, d } of lines) {
    const pad = Math.max(1, Math.ceil(d * 0.5));
    const start = Math.max(0, l - pad - 2),
      end = Math.min(n - 1, r + pad + 2);
    for (let j = Math.max(0, z - pad); j <= Math.min(m - 1, z + pad); j++) {
      for (let i = start; i <= end; i++) ink[vertical ? i * w + j : j * w + i] = 0;
    }
  }
}

// Isolated compression specks should not inflate the bounds of a cell.
// Preserve small marks next to text (e.g. dakuten and decimal points).
function suppressSpecks({ ink, w, h }) {
  for (let i = 0; i < ink.length; i++) {
    if (!ink[i]) continue;
    const x = i % w,
      y = Math.floor(i / w);
    let n = 0;
    search: for (let r = Math.max(y - 3, 0); r <= Math.min(y + 3, h - 1); r++)
      for (let c = Math.max(x - 3, 0); c <= Math.min(x + 3, w - 1); c++)
        if (ink[r * w + c] && ++n >= 4) break search;
    if (n < 4) ink[i] = 0;
  }
}

// Cell rectangles refer to the rectified, line-free ink buffer. Call
// originalBox before using these coordinates in the original image overlay.
export function detectTables(rgba, w, h) {
  const p = rectify(rgba, w, h);
  if (!p) return null;
  const gap = Math.max(4, Math.min(w, h) * 0.01);
  const horizontal = rules(p, false, gap);
  if (horizontal.length < 2 || horizontal.length > 400) return null;
  const verticalRules = rules(p, true, gap);
  const vertical = connections(p, horizontal, verticalRules, gap);
  if (vertical.length < 2 || vertical.length > 500) return null;
  const tables = groups(horizontal, vertical, gap);
  if (!tables.length) return null;
  erase(p, horizontal, false);
  erase(p, vertical, true);
  // An exterior page frame may stop short of its rounded corners.
  erase(
    p,
    verticalRules.filter((v) => v.r - v.l > h * 0.42),
    true,
  );
  suppressSpecks(p);
  return { ink: p.ink, w, h, tables, originalBox: p.originalBox };
}
