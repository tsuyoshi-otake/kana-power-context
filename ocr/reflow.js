import { retile } from './revisit.js';
import { near, gather } from './focus-read.js';
export const han = (t) => /^[一-龯々]$/.test(t);
const kana = (t) => /^[ぁ-ゖァ-ヺー]$/.test(t);
const boundary = (x, a, b) => Math.min(b, Math.max(a, x));

// Blend uniform spacing with projected ink mass. This expands cramped
// radicals without allowing a single strong pen stroke to fill the tile.
function axis(sum, mass, gain) {
  const result = new Float32Array(64);
  let lo = 0,
    hi = 63;
  while (lo < hi && sum[lo] < 0.45) lo++;
  while (hi > lo && sum[hi] < 0.45) hi--;
  const n = hi - lo + 1;
  let k = lo,
    left = 0;
  const weight = (i) =>
    (1 - gain) / n +
    (gain *
      (sum[i] +
        0.8 * (sum[i - 1] || 0) +
        0.8 * (sum[i + 1] || 0) +
        0.35 * (sum[i - 2] || 0) +
        0.35 * (sum[i + 2] || 0))) /
      (mass * 3.3);
  for (let i = 0; i < 64; i++) {
    const t = (i - 32 + 0.5) / 53 + 0.5;
    while (k < hi && left + weight(k) < t) {
      left += weight(k);
      k++;
    }
    result[i] = k - 0.5 + (t - left) / weight(k);
  }
  return result;
}
export function reflow(tile, mode) {
  let n = 0,
    xx = 0,
    yy = 0,
    xy = 0,
    ys = 0;
  const rows = new Float32Array(64),
    cols = new Float32Array(64);
  for (let i = 0; i < 4096; i++) {
    const t = tile[i] / 255,
      u = i % 64,
      v = i >> 6;
    n += t;
    cols[u] += t;
    rows[v] += t;
    xx += u * t;
    yy += v * t;
    xy += u * v * t;
    ys += v * v * t;
  }
  if (n < 1) return tile;
  const slope = boundary((xy - (xx * yy) / n) / Math.max(1, ys - (yy * yy) / n), -0.18, 0.18);
  const xs = axis(cols, n, mode ? 0.38 : 0.06),
    ys2 = axis(rows, n, mode ? 0.38 : 0.08);
  const inp = new Float32Array(4096);
  const add = boundary((635 - n) / 510, -0.45, 0.74);
  for (let i = 65; i < 4031; i++) {
    const op = add > 0 ? Math.max : Math.min;
    inp[i] =
      tile[i] +
      Math.abs(add) * (op(tile[i], tile[i - 1], tile[i + 1], tile[i + 64], tile[i - 64]) - tile[i]);
  }
  const out = new Uint8Array(4096);
  for (let j = 0; j < 64; j++)
    for (let i = 0; i < 64; i++) {
      const x = xs[i] + slope * (j - 32) * (mode ? 0.13 : 0.8),
        y = ys2[j];
      if (x < 0 || x >= 63 || y < 0 || y >= 63) continue;
      const k = Math.floor(x) + 64 * Math.floor(y),
        a = x % 1,
        b = y % 1;
      const v =
        (1 - b) * ((1 - a) * inp[k] + a * inp[k + 1]) +
        b * ((1 - a) * inp[k + 64] + a * inp[k + 65]);
      out[j * 64 + i] = Math.min(255, Math.round(v * 1.2));
    }
  return out;
}
function eligible(c) {
  if (c.confidence > 0.992) return false;
  if (han(c.text)) return true;
  return kana(c.text) && (han(c.plain) || c.candidates.some(han) || c.confidence < 0.72);
}
function shortlist(scores, labels) {
  const list = [];
  for (let i = 0; i < scores.length && i < 6540; i++) {
    if (list.length === 42 && scores[i] <= scores[list[41]]) continue;
    let idx = list.length;
    while (idx > 0 && scores[list[idx - 1]] < scores[i]) idx--;
    list.splice(idx, 0, i);
    if (list.length > 42) list.pop();
  }
  return list.map((i) => [labels[i], Math.round(scores[i] * 100)]);
}
export function rescan(page, gray, w, h, peaks) {
  if (!peaks || !page.text || page.text.length > 2000) return [];
  const cells = page.lines.flatMap((l) => l.characters),
    rows = [];
  for (const [i, c] of cells.entries()) {
    if (!eligible(c) || rows.length >= 160) continue;
    const a = retile(c, gray, w, h, false),
      b = retile(c, gray, w, h, true);
    if (!a || !b) continue;
    const p = shortlist(peaks.scan(reflow(a.big, true)), peaks.labels);
    const q = shortlist(peaks.scan(reflow(b.big, false)), peaks.labels);
    rows.push({ i, p, q });
  }
  return rows;
}
const key = (s) => s.normalize('NFKC').replace(/\d/g, '0');
function attached(cell, stream) {
  const a = cell.box;
  let best = 0,
    pick = null;
  for (const c of stream) {
    const b = c.box;
    const dx = Math.abs(a.x + 0.5 * a.width - b.x - 0.5 * b.width) / Math.max(a.width, b.width, 1);
    const dy =
      Math.abs(a.y + 0.5 * a.height - b.y - 0.5 * b.height) / Math.max(a.height, b.height, 1);
    const score = 1 - 2.5 * (dx * dx + dy * dy);
    if (score > best) {
      best = score;
      pick = c;
    }
  }
  return { pick, best };
}
function scoreWords(pre, t, post, lex, revise) {
  let dict = 0,
    rarity = 0,
    word = 0,
    grams = 0,
    link = 0,
    hanzi = 0,
    seq = 0,
    p = pre;
  for (const g of t + post) {
    seq += revise.value(p, g, { discount: 0.85 });
    p = (p + g).slice(-5);
  }
  for (let l = 0; l <= pre.length; l++)
    for (let r = l || t.length > 1 ? 0 : 1; r <= Math.min(post.length, 6 - l - t.length); r++) {
      const full = pre.slice(pre.length - l) + t + post.slice(0, r),
        rank = lex.words.get(full);
      const n = revise.counts.get(full);
      if (rank !== undefined) {
        const broad = /^[一-龯々]+$/.test(full);
        const q = rank * 0.16 + 1.1 + (full.length - 2) * (broad ? 2.65 : 1.7);
        dict = Math.max(dict, q);
        word = Math.max(word, full.length - 1);
        if (broad) hanzi = Math.max(hanzi, 1 + (full.length - 2));
        if (!n) rarity = Math.max(rarity, 1 + 0.1 * rank);
      }
      if (n) {
        grams = Math.max(grams, Math.log(n + 1) + 1.28 * (full.length - 2));
        link = Math.max(link, full.length - 1);
      }
    }
  return [
    dict,
    word,
    hanzi,
    rarity,
    grams,
    link,
    Math.max(-36, seq),
    Math.log((revise.counts.get(t) || 0) + 0.42),
  ];
}
export function describe(page, views, { lex, revise, scans, direct, inspect, gray, w, h }) {
  if (!views.length) return [];
  const cs = page.lines.flatMap((l) => l.characters),
    str = cs.map((c) => key(c.text)).join('');
  if (str.length !== cs.length) return [];
  const other = direct?.lines.flatMap((l) => l.characters) ?? [],
    v = page.vertical;
  const around = page.lines.flatMap((line) => {
    const region = near(line, scans, v);
    return line.characters.map(({ box: b }) =>
      region
        ? gather(
            region.views,
            v ? b.y + 0.5 * b.height - region.box.y : b.x + 0.5 * b.width - region.box.x,
            region.side,
          )
        : [],
    );
  });
  const visual = inspect(
    gray,
    w,
    h,
    views.map((r) => cs[r.i]),
  );
  const out = [];
  for (const [j, { i, p, q }] of views.entries()) {
    const a = cs[i],
      { pick, best } = attached(a, other),
      votes = around[i],
      hog = visual[j];
    const pre = str.slice(Math.max(0, i - 5), i),
      post = str.slice(i + 1, i + 6);
    const options = new Set([
      ...a.candidates,
      a.plain,
      ...(pick?.candidates ?? []),
      ...votes.map((t) => t.c),
      ...hog.labels,
      ...p.map((c) => c[0]),
      ...q.map((c) => c[0]),
    ]);
    const row = [];
    for (const t of options) {
      if (!han(t) && t !== a.text) continue;
      const m = a.candidates.indexOf(t),
        r = pick?.candidates.indexOf(t) ?? -1;
      const l = p.findIndex((e) => e[0] === t),
        u = q.findIndex((e) => e[0] === t);
      const deep = (z, b) =>
        Math.max(-9, b < 0 ? -8 : 0.01 * (z[b][1] - z[0][1])) *
        boundary((z[0][1] - 175) / 550, 0.25, 1);
      const g = deep(p, l),
        k = deep(q, u);
      const z = votes.find((d) => d.c === t),
        f = hog.get(t);
      const found = +(l >= 0) + +(u >= 0);
      const score = [
        +(m === 0),
        m === 0 ? -Math.log(1.001 - a.confidence) : 0,
        m < 0 ? 0 : 1 - 0.17 * m,
        +(a.plain === t),
        r === 0 ? best : 0,
        r >= 0 ? (1 - 0.16 * r) * best : 0,
        0.5 * (g + k),
        Math.max(g, k),
        found,
        +(l === 0) + +(u === 0),
        Math.log(0.05 + (z?.z ?? 0)),
        z?.n ?? 0,
        Math.max(-9, f == null ? -4 : f - hog.scores[0]) * boundary((hog.scores[0] - 2) / 5, 0, 1),
        +(hog.labels[0] === t),
        +han(t),
        ...scoreWords(pre, t, post, lex, revise),
      ];
      row.push([t, score]);
    }
    if (row.length > 1) out.push({ i, row });
  }
  return out;
}
