const median = (xs) => xs.sort((x, y) => x - y)[xs.length >> 1];
const left = (c) => c.box.x;
const right = (c) => left(c) + c.box.width;
const center = (c) => (left(c) + right(c)) / 2;
const height = (c) => c.box.height;
const value = (c) => /[0-9a-zA-Z¥$%+−.-]/.test(c.text.normalize('NFKC'));
const important = (l) =>
  /(?:合計|金額|口座|番号|商品|[¥$]|[0-9]+円)/.test(l.text.normalize('NFKC'));
const area = (c) => height(c) * c.box.width;
const midpoint = (c) => c.box.y + height(c) / 2;
const makeLine = (line, characters) => ({
  ...line,
  text: characters.map((c) => c.text).join(''),
  characters,
});
// Distinct line hypotheses sometimes follow the same baseline. Require a
// short fragment in the other line's envelope and evidence of interleaving.
function fuse(l, r) {
  const x = l.characters,
    y = r.characters;
  if (
    Math.min(x.length, y.length) < 2 ||
    Math.min(x.length, y.length) > 8 ||
    Math.max(x.length, y.length) < 5
  )
    return;
  if (important(l) || important(r)) return;
  const pitch = Math.max(median(x.map(height)), median(y.map(height)));
  if (pitch < 12 || Math.abs(median(x.map(midpoint)) - median(y.map(midpoint))) > pitch * 0.42)
    return;
  const a = x.length < y.length ? x : y,
    b = a === x ? y : x;
  if (left(a[0]) > right(b.at(-1)) || right(a.at(-1)) < left(b[0]) || a.length > 0.65 * b.length)
    return;
  const start = Math.min(...a.map(left)),
    end = Math.max(...a.map(right));
  if (!b.some((c) => center(c) >= start - pitch && center(c) <= end + pitch)) return;
  const nearest = a.map((c) =>
    b.reduce((p, t) => (Math.abs(center(t) - center(c)) < Math.abs(center(p) - center(c)) ? t : p)),
  );
  if (
    a.filter((c, i) => Math.abs(midpoint(c) - midpoint(nearest[i])) < 0.65 * pitch).length <
    0.6 * a.length
  )
    return;
  const joined = [...a, ...b].sort((u, v) => area(v) - area(u)),
    keep = [];
  for (const t of joined) {
    const conflict = keep.some(
      (c) =>
        a.includes(c) !== a.includes(t) &&
        Math.min(right(c), right(t)) - Math.max(left(c), left(t)) >
          0.68 * Math.min(c.box.width, t.box.width),
    );
    if (conflict && value(t)) return;
    if (!conflict) keep.push(t);
  }
  keep.sort((u, v) => center(u) - center(v));
  for (let i = 0; i + 2 < keep.length; i++) {
    const c = keep[i];
    if (
      c.confidence < 0.9 &&
      /^[OoIlSB]$/.test(c.text) &&
      /^\d$/.test(keep[i + 1].text) &&
      /^\d$/.test(keep[i + 2].text) &&
      left(keep[i + 1]) - right(c) < pitch * 0.65
    ) {
      const text = c.candidates?.find((t) => /^\d$/.test(t));
      if (text)
        keep[i] = { ...c, text, candidates: [text, ...c.candidates.filter((s) => s !== text)] };
    }
  }
  return makeLine(l, keep);
}
// Horizontal second differences reject smooth lighting gradients and
// horizontal rulings. Compare only with characters from the same image.
function detail(c, pix, w, h) {
  const { x, y, width: a, height: b } = c.box;
  if (x < 0 || x + a > w || y < 0 || y + b > h || a < 4 || b < 4) return 0;
  let total = 0,
    count = 0;
  const d = Math.max(1, Math.floor(Math.min(a, b) / 6)),
    step = Math.ceil(Math.max(a, b) / 24);
  const light = (i) => {
    const k = 4 * i;
    const v = 77 * pix[k] + 150 * pix[k + 1] + 29 * pix[k + 2];
    return pix[k + 3] === 255 ? v : 65280 - Math.round(((65280 - v) * pix[k + 3]) / 255);
  };
  for (let u = x + d; u < x + a - d; u += step) {
    for (let v = y; v < y + b; v += step) {
      const i = u + v * w;
      total += Math.abs(2 * light(i) - light(i - d) - light(i + d));
      count++;
    }
  }
  return count ? total / count : 0;
}
function shadow(lines, pix, w, h) {
  const tail = lines.at(-1).characters,
    body = lines.slice(0, -1).flatMap((l) => l.characters);
  if (
    tail.some(value) ||
    important(lines.at(-1)) ||
    tail.length < 2 ||
    tail.length > 8 ||
    body.length < 12 ||
    Math.min(...tail.map(left)) < 0.4 * w ||
    median(tail.map((c) => c.confidence ?? 1)) > 0.45
  )
    return false;
  if (median(tail.map(height)) < median(body.map(height))) return false;
  return (
    median(tail.map((c) => detail(c, pix, w, h))) <
    0.5 * median(body.map((c) => detail(c, pix, w, h)))
  );
}
export function repairRows(page, pix, w, h) {
  if (page.vertical || page.lines.length < 3 || page.lines.some((l) => !l.characters.length))
    return page;
  const chars = page.lines.flatMap((l) => l.characters);
  if (chars.length < 15 || chars.length > 2000) return page;
  const scale = median(chars.map(height));
  if (scale < 12) return page;
  const lines = [];
  for (const line of page.lines) {
    let cs = line.characters;
    // A box cut by the image boundary well beyond the rest of the row
    // often covers the texture of the desk rather than a pen stroke.
    if (cs.length >= 5 && !important(line)) {
      if (
        !value(cs[0]) &&
        left(cs[0]) <= 1 &&
        Math.min(...cs.slice(1).map(left)) - right(cs[0]) > 2.4 * scale
      )
        cs = cs.slice(1);
      if (
        !value(cs.at(-1)) &&
        right(cs.at(-1)) >= w - 1 &&
        left(cs.at(-1)) - Math.max(...cs.slice(0, -1).map(right)) > 2.4 * scale
      )
        cs = cs.slice(0, -1);
    }
    const prior = lines.at(-1);
    if (
      prior &&
      cs.length <= 3 &&
      !cs.some(value) &&
      !important(line) &&
      !value(cs.at(-1)) &&
      right(cs.at(-1)) >= w - 1 &&
      left(cs[0]) - Math.max(...prior.characters.map(right)) > 4 * scale &&
      Math.abs(median(cs.map(midpoint)) - median(prior.characters.map(midpoint))) < 0.85 * scale
    )
      continue;
    const current = cs === line.characters ? line : makeLine(line, cs);
    const merged = prior && fuse(prior, current);
    if (merged) lines[lines.length - 1] = merged;
    else lines.push(current);
  }
  if (lines.length > 2 && shadow(lines, pix, w, h)) lines.pop();
  if (lines.length === page.lines.length && lines.every((l, i) => page.lines[i] === l)) return page;
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
