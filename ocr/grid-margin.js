import { maskOf, handInk } from './hand-lines-ink.js';
import { paperResiduals } from './contrast.js';
import { classify, letters } from './hand-script.js';

const toBox = ({ l, t, cw, ch }) => ({ x: l, y: t, width: cw, height: ch });
function estimate(a, mask, w, turn) {
  const width = turn % 2 ? a.ch : a.cw,
    height = turn % 2 ? a.cw : a.ch,
    ink = new Uint8Array(width * height);
  for (let j = 0; j < a.ch; j++)
    for (let i = 0; i < a.cw; i++) {
      let z =
        turn === 0
          ? i + j * width
          : turn === 1
            ? (a.cw - 1 - i) * width + j
            : turn === 2
              ? width * height - 1 - i - j * width
              : i * width + (a.ch - j - 1);
      ink[z] = mask[(a.t + j) * w + a.l + i];
    }
  const p = classify({ w: width, ink }, { x: 0, y: 0, width, height });
  const scores = [...p.subarray(0, 10)];
  for (const [symbol, num] of [
    ['s', 5],
    ['S', 5],
    ['O', 0],
    ['o', 0],
    ['I', 1],
    ['l', 1],
    ['Z', 2],
    ['B', 8],
  ])
    scores[num] = Math.max(scores[num], p[letters.indexOf(symbol)] - 2);
  const best = Math.max(...scores),
    digit = scores.indexOf(best);
  return { digit: String(digit), score: best - Math.max(...p) + 0.2 * best };
}
// A printed grid number sits at the intersection of two ruling lines, in the blank
// margin on the outside of the sheet. Require both lines to continue away from it.
function corner(x, y, S, side, ink, w, h) {
  let score = 0;
  const Y = Math.round(y),
    X = Math.round(x),
    n = Math.round(1.45 * S);
  if (Y < 0.31 * n || h - Y <= 0.31 * n || X < 3 || w - X < 4) return 0;
  const at = (x, y) => +(x >= 0 && x < w && y >= 0 && y < h && !!ink[y * w + x]);
  for (let i = Math.ceil(0.54 * S); i <= 2.7 * S; i++) {
    const xx = X + i * side;
    if (xx < 2 || xx >= w - 2 || xx + side * n < 1 || xx + side * n >= w - 1) break;
    let up = 0,
      down = 0;
    for (let d = 1; d <= n; d++) {
      for (const k of [-1, 1]) {
        let j = (Y + d * k) * w + xx;
        if (ink[j] || ink[j - 1] || ink[j + 1] || ink[j - 2] || ink[j + 2]) {
          if (k === 1) down++;
          else up++;
        }
      }
    }
    up = (up * n) / Math.min(n, Y);
    down = (down * n) / Math.min(n, h - 1 - Y);
    if (Math.min(up, down) < n * 0.48) continue;
    let horizontal = 0;
    for (let dy = -Math.round(0.35 * S); dy <= 0.35 * S; dy++) {
      let hit = 0;
      for (let d = 2; d <= n; d++) {
        const j = (Y + dy) * w + xx + side * d;
        if (ink[j] || ink[j - w] || ink[j + w]) hit++;
      }
      horizontal = Math.max(hit, horizontal);
    }
    if (horizontal < n * 0.45) continue;
    let clutter = 0;
    for (let row = -n; row <= n; row++)
      for (let col = -S; col < i - 2; col++) {
        if (Math.abs(row) <= 0.64 * S && col >= -0.66 * S) continue;
        if (at(X + col * side, Y + row)) clutter++;
      }
    if (clutter > S * S * 0.45) continue;
    score = Math.max(score, (horizontal + up + down) / n - clutter / (S * S));
  }
  return score;
}
const median = (a) => a.sort((a, b) => a - b)[a.length >> 1];
// Neighboring digits can touch after a photo has been downsampled.
// Test splits with a narrow first digit, tightening each part to ink.
function splitSideways(a, ink, w) {
  const out = [];
  if (a.ch < a.cw * 0.67 || a.ch > a.cw * 1.08) return out;
  function part(t, ch) {
    let l = w,
      r = -1,
      n = 0;
    for (let y = t; y < t + ch; y++)
      for (let x = a.l; x <= a.r; x++)
        if (ink[y * w + x]) {
          l = Math.min(l, x);
          r = Math.max(r, x);
          n++;
        }
    if (n < 6 || r - l + 1 < a.cw * 0.61) return;
    return { l, t, cw: r - l + 1, ch };
  }
  for (let j = Math.ceil(0.25 * a.ch); j <= 0.48 * a.ch; j++) {
    const p = part(a.t, j),
      q = part(a.t + j, a.ch - j);
    if (p && q) out.push([p, q]);
  }
  return out;
}
function scan(parts, w, h, ink, chars, scale) {
  const found = [];
  const list = parts.filter(
    (a) =>
      a.size > 0.004 * w &&
      a.size < Math.min(0.02 * w, scale * 0.68, 64) &&
      a.size >= 7 &&
      a.area >= 11 &&
      a.area < 0.93 * a.cw * a.ch &&
      (a.x < w * 0.25 || a.x > w * 0.75),
  );
  if (list.length > 1100) return [];
  for (const a of list) {
    if (found.length > 200) return [];
    const side = a.x < w / 2 ? 1 : -1,
      S = a.size;
    if (a.x < S * 0.7 || a.x >= w - S * 0.7 || Math.min(a.cw, a.ch) < 0.32 * S) continue;
    if (
      chars.some(
        (c) =>
          Math.abs(a.x - c.box.x - c.box.width / 2) < 0.53 * c.box.width &&
          Math.abs(a.y - c.box.y - c.box.height / 2) < 0.58 * c.box.height,
      )
    )
      continue;
    const evidence = corner(a.x, a.y, S, side, ink, w, h);
    if (evidence < 2) continue;
    for (let turn = a.ch > a.cw ? 0 : 1; turn < 4; turn += 2) {
      const across = (q) => (turn % 2 ? q.x : q.y),
        along = (q) => (turn < 2 ? 1 : -1) * (turn % 2 ? q.y : q.x);
      const prev = list.find(
        (q) =>
          Math.abs(across(q) - across(a)) < 0.24 * S &&
          along(a) - along(q) > 0.27 * S &&
          along(a) - along(q) < 0.9 * S &&
          q.size > 0.65 * S &&
          q.size < 1.26 * S,
      );
      const hypotheses = [];
      if (Math.min(a.cw, a.ch) < 0.79 * S) hypotheses.push(prev ? [prev, a] : [a]);
      if (turn % 2)
        for (const cells of splitSideways(a, ink, w))
          hypotheses.push(turn === 1 ? cells : cells.reverse());
      for (const cells of hypotheses) {
        const v = cells.map((c) => estimate(c, ink, w, turn)),
          text = v.map((t) => t.digit).join('');
        if (!/^[1-9]?[05]$/.test(text) || text === '0') continue;
        const score = v.reduce((s, t) => s + t.score, 0) / v.length;
        if (score < -1.35 || v.some((t) => t.score < -4.5)) continue;
        const characters = cells.map((c, i) => ({
          text: text[i],
          plain: text[i],
          box: toBox(c),
          confidence: 0.5,
          candidates: [text[i]],
        }));
        found.push({
          tag: { text, characters },
          x: a.x,
          y: a.y,
          side,
          turn,
          S,
          score: score + evidence,
        });
      }
    }
  }
  return found;
}
function sequence(tags) {
  // Require a second observed label at the next tick with matching scale,
  // direction, and counter step. Never extrapolate numbers into the output.
  const valid = tags.filter((a) =>
    tags.some((b) => {
      const dy = Math.abs(a.y - b.y),
        dx = Math.abs(a.x - b.x);
      return (
        a.side === b.side &&
        a.turn === b.turn &&
        Math.abs(a.tag.text - b.tag.text) === 5 &&
        dy > 10 * a.S &&
        dy < 36 * a.S &&
        dx < dy * 0.3 &&
        Math.abs(a.S - b.S) < 0.4 * a.S
      );
    }),
  );
  const out = [];
  for (const a of valid.sort((a, b) => b.score - a.score))
    if (!out.some((b) => Math.abs(a.y - b.y) < 3 * a.S || a.tag.text === b.tag.text)) out.push(a);
  return out.sort((a, b) => a.y - b.y);
}
export function recoverGridLabels(page, pix, w, h) {
  if (page.vertical || page.lines.length < 2 || w < 650 || w <= h || h < 70) return page;
  const chars = page.lines.flatMap((l) => l.characters);
  if (chars.length < 12 || chars.length > 2000) return page;
  const scale = median(chars.map((c) => c.box.height));
  if (scale < 14) return page;
  const res = paperResiduals(pix, w, h),
    tags = [];
  for (const lv of [12, 20, 27]) {
    const ink = maskOf(pix, w, h, lv, res);
    const partial = ink.slice();
    for (let row = 0; row < h; row++)
      partial.fill(0, Math.ceil((row + 0.26) * w), Math.floor((row + 0.74) * w));
    const parts = handInk(pix, w, h, partial).items;
    tags.push(...scan(parts, w, h, ink, chars, scale));
  }
  const hits = sequence(tags);
  if (hits.length < 2) return page;
  const lines = page.lines.slice();
  for (const { tag, y } of hits) {
    const i = lines.findIndex(
      (l) => l.characters.length && median(l.characters.map((c) => c.box.y + c.box.height / 2)) > y,
    );
    lines.splice(i < 0 ? lines.length : i, 0, tag);
  }
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
