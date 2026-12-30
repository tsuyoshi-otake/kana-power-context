// Multiple regions can decode the same strokes twice, in different orders.
const middle = (c) => c.box.x + c.box.width / 2;
const baseline = (c) => c.box.y + c.box.height / 2;
const scale = (cs) => cs.map((c) => c.box.height).sort((a, b) => a - b)[cs.length >> 1];
const script = (c) => /^[ぁ-ゖァ-ヺ一-龯々ー]$/u.test(c.text);
const lineWith = (l, cs) => ({ ...l, text: cs.map((c) => c.text).join(''), characters: cs });
function dedupe(l) {
  const cs = l.characters;
  if (cs.length < 5 || cs.length > 250) return l;
  const h = scale(cs);
  if (h < 12) return l;
  const skip = new Set();
  for (let i = 0; i < cs.length; i++) {
    const a = cs[i];
    if (skip.has(a) || !script(a)) continue;
    for (let j = i + 1; j < Math.min(cs.length, i + 14); j++) {
      if (skip.has(a)) break;
      const b = cs[j];
      if (skip.has(b) || !script(b)) continue;
      const dx = Math.abs(middle(a) - middle(b)),
        dy = Math.abs(baseline(a) - baseline(b));
      if (dx > Math.min(0.4 * h, 0.5 * Math.min(a.box.width, b.box.width)) || dy > 0.42 * h)
        continue;
      const same = a.text === b.text;
      if (j === i + 1) {
        if (same && dy <= 0.23 * h) skip.add(a.confidence < b.confidence ? a : b);
        continue;
      }
      const backwards = middle(a) > middle(cs[i + 1]) + 0.45 * h;
      const after = middle(b) < middle(cs[j - 1]) - 0.45 * h;
      if (backwards === after) continue;
      const bad = backwards ? a : b,
        good = backwards ? b : a;
      if (same || (bad.confidence < 0.42 && good.confidence > 0.8 && dx < 0.14 * h)) skip.add(bad);
    }
  }
  return skip.size
    ? lineWith(
        l,
        cs.filter((c) => !skip.has(c)),
      )
    : l;
}
// A detached suffix can be sorted ahead of its own line when the
// baseline slopes upward. Require a duplicate end box in that line.
function joinTail(fragment, line, direct) {
  const a = fragment.characters,
    b = line.characters,
    n = a.length;
  if (
    n < 2 ||
    n > 7 ||
    b.length < 8 ||
    n * 2 > b.length ||
    !b.some(script) ||
    !a.every((c, i) => !i || middle(c) > middle(a[i - 1]))
  )
    return;
  const h = scale(b),
    t = b.at(-1),
    u = a.at(-1),
    first = a[0],
    p = b.at(-2);
  if (
    h < 12 ||
    Math.abs(middle(t) - middle(u)) > 0.45 * h ||
    Math.abs(baseline(t) - baseline(u)) > 0.55 * h ||
    Math.abs(baseline(first) - baseline(p)) > 0.8 * h ||
    middle(first) < middle(p) + 0.42 * h ||
    middle(first) > middle(p) + 1.9 * h ||
    middle(t) < middle(p) + 1.7 * h ||
    !a.every((c) => c.confidence > 0.45 && c.box.height >= 0.32 * h && c.box.height < 2 * h)
  )
    return;
  // Do not discard disjoint numeric strokes, even if they are close.
  const overlap = Math.max(
    0,
    Math.min(t.box.x + t.box.width, u.box.x + u.box.width) - Math.max(t.box.x, u.box.x),
  );
  if (
    overlap < t.box.width * 0.68 ||
    t.box.y < u.box.y - 0.1 * h ||
    t.box.y + t.box.height > u.box.y + u.box.height + 0.1 * h
  )
    return;
  if (t.text !== u.text) {
    // A round component at the lower-right of a percent sign can be
    // decoded again as a separate zero. Require the whole unit in two views.
    const unit =
      /^[0-9０-９]+[%％]$/.test(fragment.text) &&
      /^[oO0０。]$/.test(t.text) &&
      middle(t) > middle(u) &&
      baseline(t) > baseline(u) &&
      direct &&
      !direct.vertical &&
      direct.lines.some(
        (l) =>
          l.text === fragment.text &&
          Math.abs(middle(l.characters.at(-1)) - middle(u)) < 0.3 * h &&
          Math.abs(baseline(l.characters.at(-1)) - baseline(u)) < 0.3 * h,
      );
    if (
      !unit ||
      t.box.height > 0.55 * u.box.height ||
      t.box.width * 1.8 > u.box.width ||
      u.confidence < 0.55
    )
      return;
  }
  return lineWith(line, [...b.slice(0, -1), ...a]);
}
export function rows(page, { direct } = {}) {
  if (page.vertical || !page.text || page.text.length > 2000) return page;
  const lines = [];
  for (const l of page.lines) {
    const line = dedupe(l);
    const merged = lines.length && joinTail(lines.at(-1), line, direct);
    if (merged) lines[lines.length - 1] = merged;
    else lines.push(line);
  }
  return lines.length === page.lines.length && lines.every((l, i) => l === page.lines[i])
    ? page
    : { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
