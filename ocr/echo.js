import { retile, top } from './revisit.js';
import { near, gather } from './focus-read.js';
import { detail } from './ink-detail.js';
const group = (c) =>
  /^[一-龯々]$/.test(c) ? 1 : /^[ぁ-ゖ]$/.test(c) ? 2 : /^[ァ-ヶー]$/.test(c) ? 3 : 0;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const clean = (c) => c.normalize('NFKC').replace(/\d/g, '0');
function cosine(x, y) {
  let a = 0;
  for (let k = 0; k < x.length; k++) a += x[k] * y[k];
  return a;
}
// Estimate the characteristic similarity of this writer's glyphs in the current image.
function neighbours(i, cells, hists, input) {
  const scores = new Map(),
    a = hists[i],
    similar = [];
  if (!a) return scores;
  for (let k = 0; k < cells.length; k++) {
    if (k === i || !hists[k]) continue;
    const other = cells[k];
    if (other.confidence < 0.67) continue;
    const s = cosine(a, hists[k]);
    similar.push(s);
    let repeated = 0;
    for (const step of [-1, 1])
      for (let d = 1; d < 4; d++) {
        const u = i + step * d,
          v = k + step * d;
        if (d >= Math.abs(i - k) || !input[u] || input[u] !== input[v]) break;
        repeated += group(input[u]) === 1 ? 1.35 : group(input[u]) === 2 ? 0.42 : 0.75;
      }
    const conf = Math.min(1, other.confidence);
    const t = s + 0.014 * repeated + 0.08 * (conf - 1);
    const previous = scores.get(other.text);
    if (!previous || previous.t < t) scores.set(other.text, { s, t, repeated });
  }
  similar.sort((a, b) => b - a);
  const ref = similar[Math.min(5, similar.length - 1)] ?? 0;
  for (const p of scores.values()) p.rel = p.t - ref;
  return scores;
}
function phrase(pre, post, c, lex, revise) {
  let score = 0,
    dict = 0,
    word = 0,
    history = 0,
    linked = 0,
    x = pre;
  for (const g of c + post) {
    score += revise.value(x, g, { discount: 0.75 });
    x = (x + g).slice(-5);
  }
  for (let l = 0; l <= pre.length; l++)
    for (let r = l ? 0 : 1; r <= Math.min(5 - l, post.length); r++) {
      const t = pre.slice(pre.length - l) + c + post.slice(0, r),
        rank = lex.words.get(t),
        count = revise.counts.get(t);
      if (rank !== undefined) {
        dict = Math.max(dict, 1.2 + 0.24 * rank + 2.1 * (l + r - 1));
        word = Math.max(word, l + r);
      }
      if (count) {
        history = Math.max(history, Math.log(0.5 + count) + 1.5 * (l + r - 1));
        linked = Math.max(linked, l + r);
      }
    }
  return [
    Math.max(-45, score),
    dict,
    word,
    history,
    linked,
    Math.log(0.35 + (revise.counts.get(c) || 0)),
  ];
}
export function candidates(page, { gray, w, h, lex, revise, gaps, window, inspect, peaks, scans }) {
  const cells = page.lines.flatMap((l) => l.characters),
    v = page.vertical;
  if (!peaks || !cells.length || cells.length > 600) return [];
  const input = cells.map((c) => clean(c.text)).join('');
  if (input.length !== cells.length) return [];
  const hists = cells.map((c) => (group(c.text) ? detail(gray, w, h, c.box) : null));
  const nearby = page.lines.flatMap((l) => {
    const s = near(l, scans, v);
    return l.characters.map((c) =>
      s
        ? gather(
            s.views,
            v ? c.box.y + c.box.height / 2 - s.box.y : c.box.x + c.box.width / 2 - s.box.x,
            s.side,
          )
        : [],
    );
  });
  const gap = gaps(cells),
    context = window(cells),
    shapes = inspect(gray, w, h, cells),
    ids = new Map(peaks.labels.map((c, k) => [c, k]));
  const out = [];
  for (const [i, c] of cells.entries()) {
    if (!group(c.text) || c.confidence > 0.99 || out.length >= 180) continue;
    const a = retile(c, gray, w, h, true);
    if (!a) continue;
    const ink = peaks.scan(a.big),
      best = top(ink, peaks.labels),
      limit = ink[ids.get(best[0])];
    const echoes = neighbours(i, cells, hists, input);
    const p = shapes[i],
      votes = nearby[i];
    const opt = new Set([
      ...c.candidates,
      c.plain,
      ...best.slice(0, 12),
      ...p.labels,
      ...votes.map((x) => x.c),
    ]);
    for (const [t, e] of echoes) if (e.rel > 0.025 || e.repeated >= 1.2) opt.add(t);
    const head = input.slice(Math.max(0, i - 5), i),
      tail = input.slice(i + 1, i + 6);
    const options = [];
    for (const t of opt) {
      if (!group(t)) continue;
      const same = t === c.text,
        r = c.candidates.indexOf(t),
        k = ids.get(t),
        m = echoes.get(t);
      const g = gap[i](t);
      const z = votes.find((a) => a.c === t);
      const deep = ink[k] ?? limit - 5,
        hog = p.get(t) ?? p.scores[0] - 4;
      const features = [
        same ? 1 : 0,
        same ? -Math.log(1.001 - c.confidence) : 0,
        r < 0 ? -4 : -r,
        r >= 0 ? 1 : 0,
        t === c.plain ? 1 : 0,
        group(t) === group(c.text) ? 1 : 0,
        clamp(deep - limit, -9, 0) * clamp((limit - 2) / 5, 0, 1),
        clamp(hog - p.scores[0], -9, 0) * clamp((p.scores[0] - 2) / 5, 0, 1),
        Math.log(0.04 + (z?.z || 0)),
        z?.n || 0,
        Math.max(0, (m?.rel || 0) * 28),
        Math.max(0, (m?.s - 0.83 || 0) * 25),
        Math.min(3, m?.repeated || 0),
        ...phrase(head, tail, t, lex, revise),
        g ? g[0] - 0.74 * g[1] : -1,
        context[i](t, 0.75) ?? -1,
      ];
      options.push([t, features]);
    }
    if (options.length > 1) out.push({ i, options });
  }
  return out;
}

// Score the unmodified coordinates before any other correction. The second
// pass may protect a grammatical or compound-word choice made after that.
function merit(f) {
  const [
    base,
    certainty,
    order,
    listed,
    plain,
    script,
    cnn,
    hog,
    focus,
    views,
    relative,
    similar,
    repeats,
    ng,
    dict,
    length,
    hist,
    chain,
    frequency,
    gap,
    cloze,
  ] = f;
  return (
    0.55 * base +
    0.39 * certainty +
    0.32 * order +
    0.12 * listed +
    0.68 * plain +
    0.46 * script +
    0.28 * cnn +
    0.22 * hog +
    0.16 * focus +
    0.05 * views +
    0.56 * relative +
    0.16 * similar +
    0.48 * repeats +
    0.09 * ng +
    0.43 * dict +
    0.55 * length +
    0.11 * hist +
    0.13 * chain -
    0.12 * frequency +
    0.08 * gap +
    0.105 * cloze
  );
}
export function selectEchoes(page, rows) {
  if (!rows.length) return page;
  const cells = page.lines.flatMap((l) => l.characters),
    updates = new Map();
  for (const { i, options } of rows) {
    const c = cells[i];
    if (!c || options[0][0] !== c.text) continue;
    const pool = options.map(([text, f]) => ({
      text,
      rank: c.candidates.indexOf(text),
      score: merit(f),
    }));
    const original = pool[0];
    const ordered = pool.sort((a, b) => b.score - a.score);
    const best = ordered[0],
      han = group(best.text) === 1 || group(c.text) === 1;
    const required = group(best.text) === group(c.text) ? 0.35 : 0.8;
    const accept =
      han &&
      best.score > original.score + required &&
      !/[0-9０-９]/.test((cells[i - 1]?.text ?? '') + (cells[i + 1]?.text ?? ''));
    const text = accept ? best.text : c.text;
    const alt = new Map(c.candidates.map((t, r) => [t, original.score - 2 - r * 0.55]));
    for (const o of ordered) alt.set(o.text, o.score + (o.rank < 0 ? 0 : 0.45 * (5 - o.rank)));
    const choices = [
      text,
      ...[...alt.keys()].filter((t) => t !== text).sort((u, v) => alt.get(v) - alt.get(u)),
    ].slice(0, 5);
    if (choices.join('') !== c.candidates.join(''))
      updates.set(c, { ...c, text, candidates: choices });
  }
  if (!updates.size) return page;
  const lines = page.lines.map((l) => {
    const characters = l.characters.map((c) => updates.get(c) ?? c);
    return { ...l, characters, text: characters.map((c) => c.text).join('') };
  });
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
