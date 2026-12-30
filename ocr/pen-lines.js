import { combine } from './pen-fusion.js';
import { adapt } from './ink-adapter.js';
import { config } from './hand-ctc-config.js';
const seen = new Set(config.alphabet);
const han = (c) => /^\p{Script=Han}$/u.test(c);
export function openWords(bytes, symbols, terms) {
  const words = new Map(),
    starts = new Set();
  let prev = '';
  for (let at = 0; at < bytes.length; ) {
    const tag = bytes[at++],
      shared = tag >> 4,
      n = tag & 15,
      rank = bytes[at++];
    if (shared > prev.length || !n || rank > 15 || at + 2 * n > bytes.length)
      throw Error('Invalid word table');
    let word = prev.slice(0, shared);
    for (let j = 0; j < n; j++) {
      const c = symbols[bytes[at++] + 256 * bytes[at++]];
      if (!c || c.length !== 1) throw Error('Invalid dictionary character');
      word += c;
      if (j + 1 < n) starts.add(word);
    }
    // A shorter word can itself be the prefix of a longer one.
    if (shared) starts.add(prev.slice(0, shared));
    words.set(word, rank);
    prev = word;
  }
  if (terms)
    terms.loans((word, score) => {
      words.set(word, score);
      for (let i = 1; i < word.length; i++) starts.add(word.slice(0, i));
    });
  return { words, starts };
}

const kat = (c) => /^[ァ-ヺー]$/u.test(c);
const center = (b) => b.x + b.width * 0.5;
const match = (b, p, s) => {
  const a = Math.abs(center(b) - p.mid) / s;
  const scale = Math.abs(Math.log(b.width / p.width));
  return Math.max(0, 1 - 3.1 * a - 0.64 * scale);
};
// Collect upright views at a CTC unknown position. Similar crops corroborate a
// label, but duplicate sources must not count as independent observations.
function expand(g, symbols, count) {
  for (const p of g.real) {
    if (p.c !== '□' || p.strength < 0.64) continue;
    const matches = g.edges.filter((e) => e.pen === p && match(e.box, p, g.side) > 0.12);
    const pool = new Map();
    let mass = 0;
    for (const e of matches) {
      const rel = match(e.box, p, g.side);
      const sources = new Set([
        e.raw?.scores,
        e.opt?.vision?.scores,
        e.checked?.scores,
        e.base?.scores,
        e.initial?.scores,
      ]);
      sources.delete(undefined);
      for (const scores of sources) {
        if (!scores.length) continue;
        const weight = rel ** 2 / sources.size,
          z = scores[0].score;
        mass += weight;
        for (const q of scores.slice(0, 48)) {
          if (q.id >= 6359 || q.score < z - 10) continue;
          const c = symbols[q.id];
          pool.set(c, (pool.get(c) ?? 0) + weight * Math.exp((q.score - z) * 0.8));
        }
      }
    }
    if (!mass || !pool.size) continue;
    const best = [...pool].sort((a, b) => b[1] - a[1]).slice(0, 24);
    if (best[0][1] < 0.075 * mass) continue;
    for (const e of matches) {
      const rel = match(e.box, p, g.side);
      if (rel < 0.31) continue;
      const { score: z } = e.list[0];
      const aligned = rel * Math.min(1, p.strength / 1.9);
      const ranked = new Map(e.list.map((q) => [q.c, q.score]));
      for (const [c, w] of best) {
        const gap = Math.log(mass / w);
        const v = count('', c);
        const support = v > 0 ? 0.24 * Math.min(2.5, v) : -0.5;
        const old = ranked.get(c);
        const adjusted = z - 1.7 - 1.18 * gap - 1.8 * (1 - aligned) + support;
        if (adjusted > z - 9) ranked.set(c, Math.max(adjusted, old ?? -Infinity));
      }
      let list = [];
      for (const [c, value] of ranked) {
        const rel = (pool.get(c) ?? 0) / mass;
        const bonus = han(c) ? aligned * (0.35 + 0.7 * rel) : 0;
        list.push({ c, score: value + bonus });
      }
      list.sort((a, b) => b.score - a.score);
      const diff = z - list[0].score;
      for (const q of list) q.score += diff;
      e.list = list;
    }
  }
}

// Reward gaps between distinct peaks and discourage a cut through their
// centres. Use an ink projection to discount a proposed gap on a solid stroke.
function locate(g, line) {
  const s = g.side;
  const kept = [];
  for (const p of [...g.real]
    .filter((p) => p.strength > 0.95)
    .sort((a, b) => b.strength - a.strength)) {
    if (!kept.some((q) => Math.abs(p.mid - q.mid) < 0.34 * Math.min(s, q.width + p.width)))
      kept.push(p);
  }
  kept.sort((a, b) => a.mid - b.mid);
  const near = (p) => Math.min(1, (p.strength - 0.9) / 1.45);
  const values = new Map();
  function reward(x) {
    if (values.has(x)) return values.get(x);
    let r = 0;
    for (let i = 0; i < kept.length; i++) {
      const p = kept[i],
        q = kept[i + 1];
      const delta = Math.abs(x - p.mid) / Math.max(0.28 * s, p.width);
      if (delta < 0.4) r -= 2.75 * near(p) * (1 - delta / 0.4);
      if (!q || x < p.mid || x > q.mid || q.mid - p.mid > 1.8 * s) continue;
      const middle = (p.mid + q.mid + 0.5 * (p.width - q.width)) * 0.5;
      const a = Math.abs(x - middle) / s;
      if (a > 0.21) continue;
      let jump = 0;
      for (let j = 0; j < (g.vertical ? line.w : line.h); j++) {
        const n = g.vertical ? x * line.w + j : line.w * j + x;
        if (line.ink[n] && line.ink[n - (g.vertical ? line.w : 1)]) jump++;
      }
      const gap = 1 - Math.min(0.88, (3.5 * jump) / s);
      r += 1.35 * Math.min(near(p), near(q)) * gap * (1 - a / 0.21);
    }
    values.set(x, r);
    return r;
  }
  for (const e of g.edges) {
    const b = e.box,
      x = b.x + b.width;
    const alignment = e.pen ? match(b, e.pen, s) * Math.max(0, near(e.pen)) : 0;
    const cover = kept.filter((p) => p.mid > b.x + 0.12 * p.width && p.mid < x - 0.12 * p.width);
    const merge = cover.length >= 2 ? Math.min(...cover.map(near)) : 0;
    const adjustment =
      ((e.from ? reward(b.x) : 0) + (e.to < g.nodes - 1 ? reward(x) : 0)) * 0.5 -
      merge * 1.5 +
      0.52 * alignment;
    const mult = 0.48 * (g.vertical ? 0.36 : 1);
    if (adjustment !== 0) e.list = e.list.map((q) => ({ c: q.c, score: q.score + adjustment * mult }));
  }
}

// Keep the literal arc at every cut. Extend dictionary prefixes only with
// actual candidates and charge the score loss once per consumed glyph.
function spell(graph, lex, { long = 1, short = 1, loan = 1 } = {}) {
  const { words, starts } = lex;

  const ends = Array.from({ length: graph.nodes }, () => []);
  for (const e of graph.edges) ends[e.to].push(e);
  const state = [{ score: 0 }],
    live = [[]];
  for (let j = 1; j < ends.length; j++) {
    const next = new Map();
    let best;
    for (const e of ends[j]) {
      const prev = state[e.from];
      if (!prev) continue;
      const top = e.list[0];
      const score = prev.score + top.score;
      if (!best || score > best.score) best = { prev, score, e, q: top };
      if (!top.c) continue;
      if (!/^[一-龠々ぁ-ゖァ-ヺー]$/u.test(top.c) && top.score > 1.1) continue;
      const cand = e.list
        .slice(0, 18)
        .filter((q) => q.c && top.score - q.score < 7.6 && /^[一-龠々ぁ-ゖァ-ヺー]$/u.test(q.c));
      if (!cand.length) continue;
      for (const q of cand) {
        const d = top.score - q.score;
        const cost =
          d +
          ((d > 0 ? 0.44 : 0) + (!/^[一-龠々ぁ-ゖァ-ヺー]$/u.test(top.c) ? 1.3 : 0)) +
          (d > 0 ? 0.32 : 0) +
          (d > 0 && han(q.c) !== han(top.c) ? 0.72 : 0);
        const base = top.score - cost;
        if (starts.has(q.c)) {
          const s = prev.score + base;
          if (!next.has(q.c) || next.get(q.c).score < s)
            next.set(q.c, { word: q.c, score: s, e, q, prev });
        }
        for (const prefix of live[e.from] ?? []) {
          const word = prefix.word + q.c;
          const s = prefix.score + base;
          const rank = words.get(word);
          if (rank !== undefined) {
            let bonus = 1.5 + rank * 0.23 + 2.95 * (word.length - 2);
            if (kat(word[0])) bonus *= 0.8;
            if (word.length === 2 && !han(word[1])) bonus *= 0.74;
            {
              if (word.length === 2) bonus *= 0.53;
              else if (word.length === 3) bonus *= 0.83;
              else if (word.length > 6) bonus *= 0.97;
            }
            bonus *= word.length === 2 ? short : kat(word[0]) ? loan : long;
            const v = s + bonus;
            if (!best || v > best.score) best = { e, q, prev: prefix, score: v };
          }
          if (starts.has(word) && (!next.has(word) || s > next.get(word).score))
            next.set(word, { word, score: s, e, q, prev: prefix });
        }
      }
    }
    if (!best) continue;
    state[j] = best;
    live[j] = [...next.values()].filter((v) => v.score + 11 + 2.95 * (v.word.length - 1) > best.score);
    if (live[j].length > 36) live[j].sort((a, b) => b.score - a.score).length = 36;
  }
  const path = [];
  for (let at = state.at(-1); at?.e; at = at.prev) {
    const { e, q } = at;
    if (q !== e.list[0]) {
      e.list = [{ c: q.c, score: e.list[0].score }, ...e.list.filter((p) => p !== q)];
    }
    path.push(e);
  }
  return path.reverse();
}
// These switches allow paired ablation tests from source. Production uses all
// three steps and never reads reference labels or a document identifier.
export function enhance(
  graph,
  line,
  reader,
  counts,
  lex,
  path,
  revisit,
  {
    open = true,
    position = true,
    words = true,
    classifier,
    tuned,
    settings,
    context,
    prepared = false,
    prepare = false,
  } = {},
) {
  if (!prepared) {
    if (open) {
      expand(graph, reader.language.symbols, counts);
      integrate(graph);
    }
    if (classifier) adapt(graph, line, classifier);
    if (position) locate(graph, line);
  }
  if (prepare) return;
  if (tuned) combine(graph, tuned, settings);
  const selected = path(graph);
  if (!selected) return null;
  revisit(selected, reader, counts);
  if (context && (settings?.text ?? 0.38)) context(selected, counts, settings?.text ?? 0.38);
  return words ? spell(graph, lex, settings) : selected;
}

// An unknown peak is evidence for a label missing from the small alphabet.
function integrate(g) {
  for (const e of g.edges) {
    const p = e.pen;
    if (!p || p.c !== '□' || p.strength < 1.45) continue;
    const b = e.box,
      z = e.list[0].score;
    const a = Math.abs(b.x + 0.5 * b.width - p.mid) / g.side;
    if (a > 0.21 || b.width < 0.44 * g.side || b.height < 0.45 * g.side || b.width > 1.6 * g.side)
      continue;
    const confidence = Math.min(1, (p.strength - 1.3) / 1.4) * Math.max(0, 1 - 4 * a);
    const mass = (c) => p.scores.get(c) ?? 0;
    const list = e.list.map((q) => {
      const c = q.c;
      const cost = !seen.has(c) || !han(c) || mass(c) > 0.36 ? 0 : 1;
      const bonus = han(c) ? 1.4 - cost * 1.4 : 0;
      return { c, score: q.score + confidence * bonus };
    });
    list.sort((a, b) => b.score - a.score);
    const delta = z - list[0].score;
    for (const q of list) q.score += delta;
    e.list = list;
  }
}
