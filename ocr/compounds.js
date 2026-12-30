import { han } from './reflow.js';
const numeric = (t) => /[0-9０-９]/.test(t);
const key = ({ box: b }) => [b.x, b.y, b.width, b.height].join('/');
const flatten = (p) => p.lines.flatMap((l) => l.characters);
function remap(page, old, visual) {
  const coords = new Map(),
    initial = flatten(old);
  for (const { i, row } of visual) {
    const c = initial[i];
    if (!c || c.text !== row[0][0]) continue;
    coords.set(key(c), row);
  }
  return flatten(page).map((c) => {
    const row = coords.get(key(c));
    return row && row[0][0] === c.text ? row : null;
  });
}
function apply(page, map) {
  if (!map.size) return page;
  const lines = page.lines.map((l) => {
    const characters = l.characters.map((c) => map.get(c) ?? c);
    return { ...l, characters, text: characters.map((c) => c.text).join('') };
  });
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
function move(c, text, options = []) {
  const labels = Array.from(
    new Set([text, ...c.candidates.slice(0, 3), ...options, ...c.candidates]),
  ).slice(0, 5);
  if (labels.join('') === c.candidates.join('')) return c;
  return {
    ...c,
    text,
    candidates: labels,
    confidence: c.text === text ? c.confidence : Math.min(c.confidence, 0.55),
  };
}
// The competing word hypothesis must be supported by the strokes of both glyphs.
function affinity(f) {
  return (
    f[2] +
    0.54 * f[3] +
    0.72 * f[4] +
    0.27 * f[5] +
    0.37 * f[6] +
    0.15 * f[7] +
    0.17 * f[8] +
    0.23 * f[9] +
    0.18 * f[10] +
    0.05 * f[11] +
    0.14 * f[12] +
    0.24 * f[13]
  );
}
function double(a, b, lex, revise) {
  const before = a[0][0] + b[0][0],
    rank = lex.words.get(before);
  if (rank === undefined || Math.max(a[0][1][16], b[0][1][16]) >= 2) return;
  const choices = [];
  const pool = (row) =>
    row.slice(1).filter(([t, f]) => han(t) && (f[8] || f[5] || f[2] || f[11] || f[13]));
  const aa = pool(a),
    bb = pool(b);
  for (const [t, f] of aa)
    for (const [u, g] of bb) {
      const term = t + u,
        w = lex.words.get(term);
      if (w === undefined) continue;
      const x = affinity(f) - affinity(a[0][1]),
        y = affinity(g) - affinity(b[0][1]);
      const score =
        x +
        y +
        0.7 * Math.min(x, y) +
        w * 0.115 +
        0.28 * Math.log(1 + (revise.counts.get(term) || 0));
      choices.push({
        term,
        score,
        seen: +(f[2] > 0) + +(g[2] > 0),
        votes: f[9] + g[9],
        weak: Math.min(x, y),
      });
    }
  choices.sort((l, r) => r.score - l.score);
  const best = choices[0];
  if (
    best?.seen &&
    best.score >= 2.8 &&
    best.votes >= 1 &&
    best.weak > -0.3 &&
    best.score > (choices[1]?.score ?? -20) + 1.4
  )
    return best.term;
}
function prefer(row) {
  const base = row[0][1];
  let top = 0.01,
    match = null;
  for (const [text, f] of row.slice(1)) {
    const visual = f[6] - base[6],
      edge = f[12] - base[12],
      shift = visual + 0.6 * (edge + f[10] - base[10]);
    const rare = f[22] < base[22] - 1;
    const plausible = f[2] > 0 || f[3] > 0;
    if (
      !plausible ||
      (base[3] > 0 && base[1] > 2.3) ||
      (base[15] > 0 && !f[15] && !(f[3] && f[2] > 0.75))
    )
      continue;
    const confirm = f[4] > 0.5 && rare && visual > 2;
    const corroborate = rare && f[17] && f[17] >= base[17] && shift > 4;
    const long = f[16] > base[16] && f[16] >= 3 && f[5] > 0.28 && f[2] > 0.6;
    if (!(confirm || corroborate || long)) continue;
    const score = shift + f[4] + f[2] + f[3] + 0.5 * (f[17] - base[17]) + Number(long) * 4;
    if (score > top) {
      match = text;
      top = score;
    }
  }
  return match;
}
function extra(row) {
  const options = [];
  for (const [t, f] of row.slice(1)) {
    if (!han(t)) continue;
    const score =
      0.23 * f[6] +
      0.11 * f[7] +
      0.08 * f[8] +
      0.14 * f[9] +
      0.15 * f[10] +
      0.17 * f[12] +
      0.49 * f[15] +
      0.46 * f[17] +
      0.21 * f[19] +
      0.07 * f[21] -
      0.05 * f[22] +
      0.6 * f[5] +
      1.55 * f[2] +
      0.42 * f[3];
    options.push({ t, score, f });
  }
  return options.sort((a, b) => b.score - a.score);
}
export function readCompounds(page, old, visual, lex, revise) {
  if (!visual.length) return page;
  const rows = remap(page, old, visual),
    edits = new Map();
  let offset = 0;
  for (const line of page.lines) {
    const cs = line.characters;
    for (const [i, c] of cs.entries()) {
      const pos = offset + i,
        row = rows[pos];
      if (
        !row ||
        !valid(c.text) ||
        numeric(cs[i - 1]?.text) ||
        numeric(cs[i + 1]?.text) ||
        edits.has(c)
      )
        continue;
      const next = cs[i + 1],
        b = rows[pos + 1];
      if (han(c.text) && b && next && han(next.text) && !numeric(cs[i + 2]?.text)) {
        const word = double(row, b, lex, revise);
        if (word) {
          edits.set(c, move(c, word[0]));
          edits.set(next, move(next, word[1]));
          continue;
        }
      }
      const t = han(c.text) ? prefer(row) : null;
      if (t) edits.set(c, move(c, t));
      else {
        const candidates = extra(row);
        const promote = candidates.filter(
          (q) =>
            !c.candidates.includes(q.t) &&
            ((q.f[15] && (q.f[8] || q.f[11]) && q.score > 1.55) ||
              q.f[4] > 0.55 ||
              (q.f[3] && q.f[9]) ||
              (!han(c.text) && q.f[16] >= 2 && q.score > 1.05)),
        );
        if (promote.length) edits.set(c, move(c, c.text, [promote[0].t]));
      }
    }
    offset += cs.length;
  }
  return apply(page, edits);
}
// Unsupervised document context. Only other, intact words vote for a field.
// No writer IDs or expected strings enter this stage.
const toKey = (w) => w.normalize('NFKC');
function add(map, key, value) {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(value);
}
export function openTopics(text) {
  const groups = new Map(),
    patterns = new Map();
  let count = 0;
  for (const row of text.trim().split('\n')) {
    const general = row.startsWith('+');
    const bucket = general ? -1 : count++;
    for (const word of new Set(row.replace(/^\+/, '').trim().split(/\s+/).map(toKey))) {
      if (word.length < 2 || word.length > 10 || /\d/.test(word)) continue;
      add(groups, word, bucket);
      for (let i = 0; i < word.length; i++) {
        if (!han(word[i]) && !/^[ぁ-ゖ]$/.test(word[i])) continue;
        add(patterns, word.slice(0, i) + '*' + word.slice(i + 1), { bucket, word, i });
      }
    }
  }
  return { groups, patterns, count };
}
function tally(s, dict) {
  const scores = new Float32Array(dict.count),
    seen = new Set();
  for (let i = 0; i < s.length; i++)
    for (let len = 2; len <= Math.min(10, s.length - i); len++) {
      const t = s.slice(i, i + len),
        buckets = dict.groups.get(t);
      if (!buckets || seen.has(t)) continue;
      seen.add(t);
      for (const b of buckets)
        if (b >= 0) scores[b] += Math.min(1.6, 0.34 * len + 0.32) / Math.sqrt(buckets.length);
    }
  return scores;
}
function support(f, rank, plain) {
  let strength = rank < 0 ? 0 : 1.55 - 0.22 * rank;
  if (plain) strength += 0.65;
  if (f)
    strength += 0.52 * f[4] + 0.52 * f[5] + 0.26 * f[8] + 0.27 * f[9] + 0.15 * f[11] + 0.38 * f[13];
  return strength;
}
function protect(s, i, dict, lex, revise) {
  let n = 0,
    special = 0;
  for (let l = 0; l <= Math.min(i, 6); l++)
    for (let r = l ? 0 : 1; r <= Math.min(s.length - i - 1, 6 - l); r++) {
      const t = s.slice(i - l, i + 1 + r);
      if (lex.words.has(t) || (revise.counts.has(t) && t.length >= 3)) n = Math.max(t.length, n);
      if (dict.groups.has(t)) special = Math.max(t.length, special);
    }
  return [n, special];
}
const valid = (c) => /^[一-龯々ぁ-ゖァ-ヶー]$/.test(c);
export function useTopics(page, old, visual, dict, lex, revise) {
  if (!dict || !page.text || page.text.length > 1800) return page;
  const rows = remap(page, old, visual),
    cs = flatten(page);
  const s = cs.map((c) => toKey(c.text)).join('');
  if (s.length !== cs.length) return page;
  const scores = tally(s, dict),
    map = new Map(),
    locks = new Set();
  const repeat = new Map();
  let ix = 0;
  for (const { characters: line } of page.lines) {
    for (const [i, c] of repeats(line, rows.slice(ix, ix + line.length), lex))
      repeat.set(ix + i, c);
    ix += line.length;
  }
  let start = 0;
  for (const { characters: line } of page.lines) {
    const end = start + line.length,
      arr = [];
    for (let i = start; i < end; i++) {
      const c = cs[i];
      if (!valid(c.text) || numeric(s[i - 1]) || numeric(s[i + 1])) continue;
      let oldSupport = null;
      for (let a = Math.max(start, i - 9); a <= i; a++) {
        const left = s.slice(a, i);
        for (let b = Math.max(i + 1, a + 2); b <= Math.min(end, a + 10); b++) {
          const list = dict.patterns.get(left + '*' + s.slice(i + 1, b));
          if (!list) continue;
          for (const { bucket, word, i: idx } of list) {
            const t = word[idx],
              n = word.length;
            if (t === c.text) continue;
            const field = bucket < 0 ? 0 : scores[bucket];
            const rank = c.candidates.indexOf(t);
            const f = rows[i]?.find(([g]) => g === t)?.[1];
            const evidence = support(f, rank, t === c.plain);
            const both = idx > 0 && idx < n - 1;
            const general = bucket < 0;
            if (!general && field < 0.6 && n < 4) continue;
            if (n === 2 && (field < 1.8 || evidence < 0.25)) continue;
            if (general && n < 4 && rank < 0) continue;
            const [prior, marked] = (oldSupport ??= protect(s, i, dict, lex, revise));
            const gain = n - prior;
            const certainty = -Math.log(1.001 - c.confidence);
            const context = general ? 1.4 : Math.min(4, field);
            const score =
              evidence +
              context +
              0.95 * Math.min(4, n - 2) +
              0.56 * Math.min(2, gain) +
              (both ? 0.82 : 0) -
              0.39 * certainty -
              0.6 * (c.plain === c.text) -
              0.7 * (marked >= n);
            if (score <= 0.35) continue;
            const endorsed = rank >= 0 || evidence >= 0.45;

            const promote =
              score >= 4.0 &&
              endorsed &&
              marked < n &&
              prior < n &&
              (n >= 3 || (field >= 2.6 && prior < 2 && rank >= 0 && c.confidence < 0.84)) &&
              (han(t) === han(c.text) || (rank >= 0 && both && n >= 3)) &&
              (n >= 4 || c.confidence < 0.96 || evidence > 2.2);
            arr.push({ i, t, score, promote, a, b, word });
          }
        }
      }
    }
    for (const o of arr.sort((a, b) => b.score - a.score)) {
      const c = cs[o.i];
      if (map.has(c) || locks.has(o.i)) continue;
      const rival = arr.find((q) => q.i === o.i && q.t !== o.t);
      if (o.promote && (!rival || o.score > rival.score + 0.6)) {
        map.set(c, move(c, o.t));
        for (let k = o.a; k < o.b; k++) locks.add(k);
      } else if (o.score >= 2.3 && !c.candidates.includes(o.t) && c.confidence < 0.98)
        map.set(c, move(c, c.text, [o.t]));
    }
    start = end;
  }
  for (const [i, o] of repeat) {
    const c = cs[i];
    if (!map.has(c) && !locks.has(i)) {
      if (o.score >= 2.75 && o.rank === -1 && o.vis > 0.5) map.set(c, move(c, c.text, [o.t]));
    }
  }
  return apply(page, map);
}
// A word can occur several times on the page. Keep a second occurrence as
// an independent witness only if the boxes and the surrounding text support it.
function repeats(cs, rows, lex) {
  const found = new Map(),
    groups = new Map();
  if (cs.length > 1200) return found;
  const s = cs.map((c) => c.text).join('');
  if (s.length !== cs.length) return found;
  for (let i = 0; i < s.length; i++) {
    if (!han(s[i])) continue;
    if (!groups.has(s[i])) groups.set(s[i], []);
    groups.get(s[i]).push(i);
  }
  for (let i = 0; i < s.length; i++) {
    if (!valid(s[i]) || cs[i].confidence > 0.97 || numeric(s[i - 1]) || numeric(s[i + 1])) continue;
    const proposals = new Map(),
      seen = new Set();
    for (const dx of [-1, 1]) {
      const anchors = groups.get(s[i + dx]);
      if (!anchors || anchors.length > 22) continue;
      for (const a of anchors) {
        const j = a - dx,
          t = s[j];
        if (seen.has(j) || !han(t) || Math.abs(i - j) < 3 || !cs[j] || cs[j].confidence < 0.77)
          continue;
        seen.add(j);
        let pre = 0,
          post = 0;
        while (pre < 4 && i - pre > 0 && j - pre > 0 && s[i - pre - 1] === s[j - pre - 1]) pre++;
        while (
          post < 4 &&
          i + post + 1 < s.length &&
          j + post + 1 < s.length &&
          s[i + post + 1] === s[j + post + 1]
        )
          post++;
        if (pre + post >= Math.abs(i - j)) continue;
        const f = rows[i]?.find(([u]) => u === t)?.[1],
          rank = cs[i].candidates.indexOf(t);
        const vis = support(f, rank, t === cs[i].plain);
        const before = s.slice(i - pre, i),
          after = s.slice(i + 1, i + post + 1);
        const lookup = (u) =>
          +!!(
            (lex.words.has(before.slice(-1) + u) && pre) ||
            (lex.words.has(u + after[0]) && post)
          );
        const score =
          vis +
          Math.min(3, pre + post) * 0.78 +
          (pre && post ? 0.7 : 0) +
          0.55 * lookup(t) -
          0.5 * lookup(s[i]) +
          cs[j].confidence -
          cs[i].confidence;
        if (t === s[i]) {
          proposals.set(t, { score: 1e5 });
          continue;
        }
        const p = proposals.get(t);
        if (!p || p.score < score)
          proposals.set(t, { t, score, vis, rank, pre, post, quality: cs[j].confidence });
      }
    }
    const [best, alt] = [...proposals.values()].sort((a, b) => b.score - a.score);
    if (best?.t && best.score > (alt?.score || 0) + 0.6 && best.vis > 0.05) found.set(i, best);
  }
  return found;
}
