// Recover a text row that only the line recogniser found. Validate the
// neighbouring baselines before trusting their pitch, including outer rows.
const middle = (a) => a.sort((x, y) => x - y)[a.length >> 1];
const hits = (a, b) =>
  Math.abs(a.x + 0.5 * a.width - b.x - 0.5 * b.width) < 0.66 * Math.max(a.width, b.width) &&
  Math.abs(a.y + 0.5 * a.height - b.y - 0.5 * b.height) < 0.66 * Math.max(a.height, b.height);
export function track(page, direct) {
  const v = page.vertical,
    old = page.lines,
    other = direct.lines;
  if (
    direct.vertical !== v ||
    old.length < 3 ||
    old.length > 26 ||
    other.length < 3 ||
    other.length > old.length + 4 ||
    Math.max(page.text.length, direct.text.length) > 700 ||
    direct.text.length < 0.95 * page.text.length
  )
    return page;
  const cross = (c) => (v ? -c.box.x - c.box.width * 0.5 : c.box.y + c.box.height * 0.5);
  const side = (c) => (v ? c.box.width : c.box.height);
  const axis = (l) => middle(l.characters.map(cross));
  const printed = old.flatMap((l) => l.characters);
  const scale = middle(printed.map(side));
  if (!scale || scale < 10) return page;
  const valid = (q, n) =>
    q.characters.length >= n &&
    q.characters.reduce((a, c) => a + c.confidence, 0) >= q.characters.length * 0.52;
  const n = other.length;
  const times = other.map(axis),
    spaces = times.slice(1).map((t, i) => t - times[i]);
  const period = middle(spaces.filter((g) => g > 0.8 * scale && g < 3 * scale));
  if (!period) return page;
  const centers = old.map(axis);
  const consistent = times.map((t) => centers.some((z) => Math.abs(t - z) < scale * 0.51));
  if (consistent.filter(Boolean).length < Math.max(2, n * 0.54)) return page;
  const edits = [];
  for (let j = 0; j < n; j++) {
    const row = other[j],
      cs = row.characters;
    if (!valid(row, 6) || cs.length > 60 || row.text.length < 6 || page.text.includes(row.text))
      continue;
    const ratio = middle(cs.map(side)) / scale;
    if (ratio < 0.66 || ratio > 1.55) continue;
    const left = consistent[j - 1] && Math.abs(times[j] - times[j - 1] - period) < 0.48 * period;
    const right = consistent[j + 1] && Math.abs(times[j + 1] - times[j] - period) < 0.48 * period;
    if (!left && !right) continue;
    const matched = cs.filter((t) => printed.some((c) => hits(t.box, c.box))).length;
    if (matched > 0.26 * cs.length) continue;
    let anchor = centers.findIndex((z) => Math.abs(z - times[j]) < scale * 0.52);
    if (anchor >= 0 && old[anchor].characters.length > cs.length * 0.42) continue;
    if (anchor < 0 && centers.some((z) => Math.abs(z - times[j]) < period * 0.57)) continue;
    if (anchor < 0 && !matched && !(left && right) && !valid(row, 10)) continue;
    edits.push({ anchor, row, y: times[j] });
  }
  if (edits.length !== 1) return page;
  const { anchor, row, y } = edits[0],
    lines = old.slice();
  if (anchor >= 0) lines[anchor] = row;
  else {
    let index = centers.findIndex((q) => q > y);
    if (index < 0) index = lines.length;
    lines.splice(index, 0, row);
  }
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
