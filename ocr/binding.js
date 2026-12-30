import { maskOf, handInk } from './hand-lines-ink.js';
const median = (a) => a.sort((a, b) => a - b)[a.length >> 1];
// A perforated edge is a long, regularly spaced sequence of compact components.
// Coordinates are measured inwards from the left or right edge.
function binding(items, w, h, flip) {
  const s = Math.min(w, h);
  const dots = items
    .filter(
      (c) =>
        c.cw > 0.012 * s &&
        c.cw < 0.057 * s &&
        c.ch > 0.007 * s &&
        c.ch < 0.06 * s &&
        c.ch > 0.23 * c.cw &&
        c.ch < 1.55 * c.cw &&
        c.area > 0.31 * c.cw * c.ch &&
        (flip ? w - c.x : c.x) < 0.14 * w,
    )
    .map((c) => ({ x: flip ? w - c.x : c.x, y: c.y, width: c.cw }))
    .sort((a, b) => a.y - b.y);
  if (dots.length < 9 || dots.length > 100) return;
  let best;
  for (const a of dots)
    for (const b of dots) {
      if (b.y - a.y < 0.5 * h) continue;
      const slope = (b.x - a.x) / (b.y - a.y);
      if (Math.abs(slope) > 0.12) continue;
      const center = (y) => a.x + slope * (y - a.y);
      const matches = dots.filter((d) => Math.abs(d.x - center(d.y)) < s * 0.011);
      if (matches.length < 9) continue;
      const spacing = matches.slice(1).map((d, i) => d.y - matches[i].y),
        pitch = median(spacing),
        width = median(matches.map((x) => x.width));
      if (pitch < width * 1.28 || pitch > width * 4.1) continue;
      const aligned = spacing.filter((t) => Math.abs(t - pitch) < 0.22 * pitch).length;
      if (aligned < 7 || aligned < 0.7 * spacing.length || aligned <= (best?.aligned || 0))
        continue;
      best = { center, width, aligned, flip, matches };
    }
  return best;
}
// Only strip a contiguous margin. Do not remove long vowels or numerals
// between glyphs, even if their bounding boxes have very little ink.
function margin(chars, edge, w, raw) {
  const { flip, center, width, matches } = edge;
  let holes = 0,
    n = 0;
  for (let i = 0; i < chars.length; i++) {
    const b = chars[flip ? chars.length - 1 - i : i].box;
    const x = b.x + 0.5 * b.width,
      y = b.y + 0.5 * b.height;
    const pos = flip ? w - x : x,
      delta = (pos - center(y)) / width;
    if (delta > 5 || pos > 0.21 * w) break;
    if (
      Math.abs(delta) < 0.85 &&
      matches.some((p) => Math.abs(p.y - y) < 1.25 * width && Math.abs(p.x - pos) < 0.85 * width)
    ) {
      holes++;
    } else {
      if (b.width < 0.6 * width) break;
      let ink = 0,
        thick = 0;
      for (let j = b.y; j < b.y + b.height; j++)
        for (let i = b.x; i < b.x + b.width; i++) {
          const k = j * w + i;
          if (raw[k]) {
            ink++;
            if (raw[k - w * 3] || raw[k + w * 3]) thick++;
          }
        }
      if (
        ink < 8 ||
        thick > ink * 0.085 ||
        (b.height >= 0.18 * width && ink > 0.082 * b.width * b.height)
      )
        break;
    }
    n++;
  }
  return holes || n >= 2 ? n : 0;
}
export function trimBinding(page, rgba, w, h) {
  if (page.vertical || page.lines.length < 2 || Math.min(w, h) < 380 || h < 0.9 * w) return page;
  const cells = page.lines.flatMap((l) => l.characters);
  if (cells.length < 15 || cells.length > 1500) return page;
  const left = cells.some((c) => c.box.x < w * 0.11),
    right = cells.some((c) => c.box.x + c.box.width > w * 0.89);
  if (!left && !right) return page;
  const raw = maskOf(rgba, w, h);
  const { items } = handInk(rgba, w, h, raw.slice());
  const edges = [left && binding(items, w, h, false), right && binding(items, w, h, true)].filter(
    Boolean,
  );
  if (!edges.length) return page;
  // Repeated bullet points can look like a row of holes. Require
  // independent support in the empty margin above or below the writing.
  const top = Math.min(...cells.map((c) => c.box.y));
  const bottom = Math.max(...cells.map((c) => c.box.y + c.box.height));
  const safe = edges.filter(
    (e) => e.matches.filter((p) => p.y < top - e.width || p.y > bottom + e.width).length >= 4,
  );
  if (!safe.length) return page;
  let removed = 0;
  const lines = [];
  for (const row of page.lines) {
    let characters = row.characters;
    for (const edge of safe) {
      const n = margin(characters, edge, w, raw);
      if (!n) continue;
      removed += n;
      characters = edge.flip ? characters.slice(0, -n) : characters.slice(n);
    }
    if (characters.length)
      lines.push({ ...row, characters, text: characters.map((c) => c.text).join('') });
  }
  if (!removed || removed > 0.25 * cells.length) return page;
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
