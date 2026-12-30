// Compare baselines at the same page coordinate. Sorting boxes by the top
// left corner alone reverses fragments when a writer curves or tilts a line.
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];
function geometry(row, v) {
  const xs = [],
    ys = [],
    sizes = [];
  for (const { box: b } of row.characters) {
    xs.push(v ? b.y + 0.5 * b.height : b.x + 0.5 * b.width);
    ys.push(v ? -b.x - 0.5 * b.width : b.y + 0.5 * b.height);
    sizes.push(v ? b.width : b.height);
  }
  const n = xs.length,
    size = median(sizes) || 1;
  if (!n) return null;
  const avg = (a) => a.reduce((s, x) => s + x, 0) / n;
  const x = avg(xs),
    y = avg(ys);
  let ss = 0,
    xy = 0;
  for (let i = 0; i < n; i++) {
    ss += (xs[i] - x) ** 2;
    xy += (xs[i] - x) * (ys[i] - y);
  }
  const slope = xy / (ss + 0.18 * n * size * size);
  return {
    row,
    x,
    y,
    n,
    size,
    slope,
    l: Math.min(...xs),
    r: Math.max(...xs),
    at: (q) => y + (q - x) * slope,
  };
}
function adjacent(a, b) {
  if (!a || !b || Math.min(a.n, b.n) < 3 || a.n + b.n > 220) return false;
  const s = Math.max(a.size, b.size),
    gap = b.l - a.r;
  if (a.l >= b.l || a.r >= b.r || gap > 2.15 * s || gap < -0.52 * Math.min(a.r - a.l, b.r - b.l))
    return false;
  const u = 0.5 * (a.r + b.l);
  return Math.abs(a.at(u) - b.at(u)) < 0.73 * s && Math.abs(a.slope - b.slope) < 0.23;
}
export function inOrder(lines, vertical) {
  const out = [];
  for (const row of lines) {
    const b = geometry(row, vertical);
    let a = out.at(-1);
    if (adjacent(b, a) || adjacent(a, b)) {
      const [left, right] = a.l < b.l ? [a.row, row] : [row, a.row];
      const chars = left.characters.concat(right.characters);
      out.pop();
      out.push(geometry({ characters: chars, text: chars.map((c) => c.text).join('') }, vertical));
    } else out.push(b || { row, n: 0 });
  }
  return out.map((g) => g.row);
}
// Look for a skipped row only if the remaining rows establish a pitch.
export function withMissing(lines, vertical, other) {
  const v = vertical;
  const rows = lines.map((r) => geometry(r, v)).filter(Boolean);
  if (rows.length < 4 || rows.length > 40) return lines;
  const center = median(rows.map((g) => g.x));
  const size = median(rows.map((g) => g.size));
  const slope = median(rows.filter((g) => g.n >= 5).map((g) => g.slope)) || 0;
  const pos = (g) => g.y + (center - g.x) * (g.n >= 6 ? g.slope : slope);
  const diff = rows.slice(1).map((a, i) => pos(a) - pos(rows[i]));
  const pitch = median(diff.filter((t) => t > 0.8 * size));
  if (!pitch || pitch > size * 4 || !diff.some((t) => t > 1.56 * pitch)) return lines;
  const page = other();
  if (page.vertical !== v) return lines;
  const extras = [];
  for (const candidate of page.lines) {
    const g = geometry(candidate, v);
    if (!g || g.n < 4 || g.size > 2 * size || g.size < 0.51 * size || g.r - g.l < 3.2 * size) continue;
    const z = pos(g);
    const gap = Math.min(...rows.map((k) => Math.abs(pos(k) - z)));
    if (gap < 0.68 * pitch || gap > 1.32 * pitch) continue;
    const confidence = candidate.characters.reduce((a, c) => a + c.confidence, 0) / g.n;
    if (confidence < 0.45) continue;
    if (extras.some((q) => Math.abs(z - pos(q)) < 0.62 * pitch)) continue;
    extras.push(g);
  }
  if (!extras.length || extras.length > rows.length * 0.55) return lines;
  return [...rows, ...extras].sort((a, b) => pos(a) - pos(b)).map((g) => g.row);
}
