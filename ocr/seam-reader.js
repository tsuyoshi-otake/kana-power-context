import { retile, top } from './revisit.js';
import { handCells } from './hand-cells.js';
const jp = (c) => /^[一-龯ぁ-ゔァ-ヴー々]$/.test(c);
const han = (t) => /^[一-龯]$/.test(t);
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];
function stats(before, letters, after, lex, revise) {
  let score = 0,
    dict = 0,
    count = 0,
    u = before;
  for (const t of letters + after) {
    score += revise.value(u, t, { discount: 0.75 });
    u = (u + t).slice(-5);
  }
  for (let l = 0; l <= before.length; l++)
    for (let r = 0; r <= after.length && l + r + letters.length <= 6; r++) {
      const w = before.slice(before.length - l) + letters + after.slice(0, r);
      if (w.length < 2) continue;
      const rank = lex.words.get(w),
        frequency = revise.counts.get(w);
      if (rank != null) {
        const merit = 0.18 * rank + 1.45 * (w.length - 1);
        dict = Math.max(dict, merit);
      }
      if (frequency) count = Math.max(count, Math.log(frequency + 0.3) + 1.6 * (w.length - 2));
    }
  return { score, dict, count };
}
const norm = (c) => c.normalize('NFKC').replace(/\d/g, '0');
// Generate one-glyph hypotheses for pairs whose union fits a handwritten square.
function joins(page, { gray, w, h, peaks, lex, revise }) {
  if (!peaks || page.vertical || !page.text || page.text.length > 1500) return [];
  const map = new Map(peaks.labels.map((c, i) => [c, i])),
    out = [];
  let calls = 0;
  for (const [i, line] of page.lines.entries()) {
    const chars = line.characters;
    if (chars.length < 3) continue;
    const height = median(chars.map((c) => c.box.height)),
      width = median(chars.map((c) => c.box.width)),
      lineS = Math.max(height, Math.min(width, 1.32 * height));
    if (lineS < 12) continue;
    const key = chars.map((c) => norm(c.text));
    for (let j = 0; j < chars.length - 1; j++) {
      const a = chars[j],
        b = chars[j + 1],
        L = a.box,
        R = b.box;
      const x = Math.min(L.x, R.x),
        y = Math.min(L.y, R.y),
        W = Math.max(L.x + L.width, R.x + R.width) - x,
        H = Math.max(L.y + L.height, R.y + R.height) - y;
      const space = R.x - L.x - L.width;
      if (
        !jp(a.text) ||
        !jp(b.text) ||
        W > lineS * 2.05 ||
        W > H * 1.78 ||
        H < lineS * 0.6 ||
        H > lineS * 1.8 ||
        Math.min(L.width, R.width) > 0.92 * lineS ||
        space > 0.39 * lineS ||
        space < -0.4 * lineS
      )
        continue;
      if (
        (W > lineS * 1.75 || W > H * 1.7 || space > 0.28 * lineS) &&
        ((L.width > L.height * 0.8 && R.width > R.height * 0.8) ||
          (!han(a.text) && !han(b.text) && !/[シイロカトエルウ]/.test(a.text)))
      )
        continue;
      const box = { x, y, width: W, height: H };
      const aa = retile({ box }, gray, w, h, false);
      if (!aa) continue;
      if (++calls > 96) return out;
      const z = peaks.scan(aa.big),
        t = top(z, peaks.labels);
      const raw = a.text + b.text,
        pre = key.slice(Math.max(0, j - 5), j).join(''),
        post = key.slice(j + 2, j + 7).join('');
      const base = stats(pre, raw, post, lex, revise);
      let options = [];
      for (const c of t.slice(0, 10)) {
        if (!jp(c)) continue;
        const val = stats(pre, c, post, lex, revise);
        const v = z[map.get(c)];
        options.push({ c, v, score: val.score - base.score, dict: val.dict, count: val.count });
      }
      if (!options.length) continue;
      out.push({
        i,
        j,
        raw,
        box,
        conf: [a.confidence, b.confidence],
        wr: W / lineS,
        ar: W / H,
        gap: space / lineS,
        base,
        options,
        top: z[map.get(t[0])],
        second: z[map.get(t[1])],
      });
    }
  }
  return out;
}
// A ragged line may stop at the first sharp change of slant. Seek a continuous
// group of ink cells to its right, masking positions already owned by other lines.
function tails(page, { gray, w, h, peaks }) {
  if (!peaks || page.vertical || page.lines.length < 2 || page.text.length > 800) return [];
  const map = new Map(peaks.labels.map((c, i) => [c, i]));
  const out = [];
  let calls = 0;
  const boxes = page.lines.flatMap((l) => l.characters.map((c) => c.box));
  for (const [i, l] of page.lines.entries()) {
    const C = l.characters;
    if (C.length < 5 || !/^[一-龯ぁ-ゖァ-ヴ]$/.test(C.at(-1).text)) continue;
    const S = median(C.map((c) => c.box.height));
    if (S < 14) continue;
    const B = C.at(-1).box;
    const x = B.x + B.width;
    if (x > w - 3 * S || x < Math.max(...C.map((c) => c.box.x + c.box.width))) continue;
    const Y =
      0.5 * (B.y + B.height / 2 + median(C.slice(-4).map((c) => c.box.y + c.box.height / 2)));
    const y = Math.round(Y - 0.55 * S),
      H = Math.round(1.12 * S),
      W = Math.min(w - x, 11 * S);
    if (y < 0 || y + H > h || W * H > 170000) continue;
    const ink = new Uint8Array(W * H);
    let lo = 255,
      hi = 0,
      sum = 0;
    for (let j = 0; j < H; j++) {
      const a = gray.subarray((y + j) * w + x, (y + j) * w + x + W);
      ink.set(a, j * W);
      for (const v of a) {
        sum += v;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
    if (hi - lo < 16) continue;
    const dark = sum * 2 >= W * H * (hi + lo);
    let first = 0;
    for (let j = 0; j < H; j++)
      for (let m = 0; m < W; m++) {
        const n = j * W + m,
          b = ink[n];
        ink[n] = (dark ? hi - b : b - lo) > 0.38 * (hi - lo) ? 255 : 0;
        if (m < S * 2 && ink[n]) first++;
      }
    if (first < S * S * 0.046 || first > S * S * 0.62) continue;
    for (const b of boxes)
      if (b.x >= x - S * 0.1 && b.y < y + H && b.y + b.height > y) {
        for (let row = Math.max(0, b.y - y - 2); row < Math.min(H, b.y + b.height - y + 2); row++)
          ink.fill(
            0,
            row * W + Math.max(0, b.x - x - 2),
            row * W + Math.min(W, b.x + b.width - x + 2),
          );
      }
    const coords = handCells({ ink, w: W, h: H, vertical: false });
    const chosen = [];
    let last = 0;
    for (const b of coords) {
      if (b.x - last > 1.05 * S) break;
      if (!b.mark && (b.height < 0.37 * S || b.width < 0.16 * S)) {
        if (b.width < 0.25 * S && b.height < 0.25 * S) continue;
        break;
      }
      if (b.width > 1.72 * S || b.height > 1.4 * S) break;
      chosen.push(b);
      last = b.x + b.width;
    }
    if (chosen.length < 3 || last < 2.25 * S) continue;
    const proposals = [];
    for (const b of chosen) {
      const box = { x: x + b.x, y: y + b.y, width: b.width, height: b.height };
      const t = retile({ box }, gray, w, h, false);
      if (!t) break;
      if (++calls > 36) return out;
      const raw = peaks.scan(t.big);
      const ranks = top(raw, peaks.labels).slice(0, 5);
      proposals.push({ text: b.mark || ranks[0], box, score: raw[map.get(ranks[0])], ranks });
    }
    out.push({ i, proposals });
  }
  return out;
}
// Replacing two original characters by one is intentionally asymmetric.
// The joined image must speak for itself, or be supported on both sides.
function quality(b, o, j) {
  const { c, v, score, dict, count } = o,
    low = Math.min(...b.conf),
    includes = b.raw.includes(c);
  if (!han(c)) {
    return /^[がぎぐげござじずぜぞだぢづでどばびぶべぼぱぴぷぺぽ]$/.test(c) &&
      j === 0 &&
      v > 7 &&
      score > 1 &&
      !b.base.dict &&
      low < 0.5 &&
      b.gap < 0.15
      ? 1
      : -Infinity;
  }
  if (includes && (score < 2 || low > 0.92 || j || /[ぁ-ん]/.test(b.raw))) return -Infinity;
  if (
    !j &&
    !includes &&
    v > 9.6 &&
    v - b.second > 2.4 &&
    score >= -3 &&
    (score > 0 || b.ar < 1.25 || dict > b.base.dict)
  )
    return 8;
  if (j && (score < 5 || dict < 3 || v < b.top - 2.5)) return -Infinity;
  if (score < 1.3 || v < 4.7 || !(dict || count)) return -Infinity;
  return (
    v +
    0.2 * Math.max(0, v - b.second) +
    0.47 * score +
    0.45 * (dict - b.base.dict) +
    0.18 * (count - b.base.count) -
    7.6
  );
}
function promote(c, text) {
  return { ...c, text, candidates: [text, ...c.candidates.filter((t) => t !== text)].slice(0, 5) };
}
function row(line, characters) {
  return { ...line, text: characters.map((c) => c.text).join(''), characters };
}
export function consolidate(page, entries) {
  const updates = new Map();
  for (const r of entries) {
    const l = page.lines[r.i],
      cells = l.characters;
    if (
      /[0-9０-９¥￥]/.test((cells[r.j - 1]?.text ?? '') + (cells[r.j + 2]?.text ?? '')) ||
      /(?:口座|金額|価格|伝票|品番|電話|合計|番号|[0-9０-９]円)/.test(l.text) ||
      (r.base.dict && Math.min(...r.conf) > 0.9) ||
      Math.min(...r.conf) > 0.995
    )
      continue;
    const o = r.options
      .map((t, n) => ({ t, score: quality(r, t, n) }))
      .sort((a, b) => b.score - a.score);
    if (!(o[0].score > 0.15)) continue;
    const reads = o.map(({ t }) => t.c).slice(0, 5);
    const cell = {
      text: reads[0],
      plain: r.options[0].c,
      candidates: reads,
      confidence: 0.55,
      box: r.box,
    };
    if (!updates.has(r.i)) updates.set(r.i, []);
    updates.get(r.i).push({ j: r.j, score: o[0].score, cell });
  }
  if (!updates.size) return page;
  const lines = page.lines.map((line, i) => {
    const edits = updates.get(i);
    if (!edits) return line;
    const active = new Map();
    for (const { j, cell } of edits.sort((a, b) => b.score - a.score)) {
      if (active.has(j - 1) || active.has(j + 1)) continue;
      active.set(j, cell);
    }
    if (active.size > Math.max(2, 0.26 * line.characters.length)) return line;
    const chars = line.characters.slice();
    for (const [j, c] of [...active.entries()].sort((a, b) => b[0] - a[0])) chars.splice(j, 2, c);
    return row(line, chars);
  });
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
function extend(page, ends, lex, revise) {
  const lines = page.lines.slice();
  let changed = false;
  for (const { i, proposals } of ends) {
    if (proposals.length < 3 || proposals.some((p) => !jp(p.text) || p.score < 4.8)) continue;
    const text = proposals.map((p) => p.text).join('');
    let known = 0,
      links = 0;
    for (let j = 0; j < text.length; j++) {
      if (revise.counts.has(text[j])) known++;
      if (
        j &&
        (lex.words.has(text.slice(j - 1, j + 1)) || revise.counts.has(text.slice(j - 1, j + 1)))
      )
        links++;
    }
    if (known < 0.75 * text.length || links < Math.max(2, 0.32 * text.length)) continue;
    const line = lines[i],
      chars = line.characters.slice();
    const last = chars.at(-1);
    if (han(last.text) && han(text[0]) && !lex.words.has(last.text + text[0])) {
      const hits = last.candidates.filter(
        (t) => han(t) && lex.words.has(t + text[0]) && revise.counts.has(t + text[0]),
      );
      if (hits.length === 1) chars[chars.length - 1] = promote(last, hits[0]);
    }
    for (const p of proposals)
      chars.push(
        promote(
          { text: p.text, plain: p.text, box: p.box, confidence: 0.48, candidates: p.ranks },
          p.text,
        ),
      );
    lines[i] = row(line, chars);
    changed = true;
  }
  return changed ? { ...page, lines, text: lines.map((l) => l.text).join('\n') } : page;
}
export function recoverSeams(page, props) {
  if (!props.peaks || page.vertical || !page.text) return page;
  return extend(consolidate(page, joins(page, props)), tails(page, props), props.lex, props.revise);
}
