import { maskOf } from './hand-lines-ink.js';
// Search the existing loanword lexicon by shared bigrams, including entries
// one character longer or shorter. Build once per dictionary, not per page.
const kana = (c) => /^[ァ-ヺー]$/.test(c);
const mid = (a, axis, w) => a[axis] + a[w] / 2;
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];
const store = new WeakMap();
function compile(lex) {
  if (store.has(lex)) return store.get(lex);
  const index = new Map();
  for (const word of lex.words.keys()) {
    if (!/^[ァ-ヺー]{3,13}$/.test(word)) continue;
    for (const pair of new Set([...word].slice(1).map((_, i) => word.slice(i, i + 2)))) {
      const key = word.length + pair;
      if (!index.has(key)) index.set(key, []);
      index.get(key).push(word);
    }
  }
  store.set(lex, index);
  return index;
}
const plain = (c) => c.normalize('NFD')[0];
const similar = [
  'ツシミッソンノリ',
  'ワウフアァラ',
  'リルレ',
  'ロコユヨョ',
  'イィソノ',
  'ー一ニ',
  'クケタワカマ',
  'チキテナ',
  'オホ',
  'スヌ',
  'サザカ',
  'リい',
  'ンとし',
  'ヘへ',
  'カがか',
  'ャヤ',
  'ョヨ',
  'リり',
];
function same(a, b) {
  const u = plain(a),
    v = plain(b);
  return u === v || similar.some((g) => g.includes(u) && g.includes(v));
}
function guesses(cells, lex, revise) {
  const index = compile(lex);
  const t = cells.map((c) => c.text).join(''),
    n = t.length;
  const bag = new Set();
  for (let i = 1; i < n; i++) {
    for (let len = n - 1; len <= n + 1; len++)
      for (const word of index.get(len + t.slice(i - 1, i + 1)) ?? []) bag.add(word);
  }
  // Adjacent substitutions can destroy every matching bigram in a short word.
  if (n <= 5) {
    function walk(p, j) {
      if (p.length === n) {
        if (lex.words.has(p)) bag.add(p);
        return;
      }
      for (const [k, c] of cells[p.length].candidates.entries()) {
        if (!kana(c) || (k && j === 2)) continue;
        if (p.length + 1 < n && !lex.starts.has(p + c)) continue;
        walk(p + c, j + Number(k > 0));
      }
    }
    walk('', 0);
  }
  const old = lex.words.get(t) ?? 0,
    count = revise.counts.get(t) ?? 0;
  const results = [];
  function local(s) {
    let p = '',
      z = 0;
    for (const c of s) {
      z += revise.value(p, c, { discount: 0.8 });
      p = (p + c).slice(-5);
    }
    return z;
  }
  const base = local(t);
  for (const w of bag) {
    if (t === w) continue;
    const d = w.length - n;
    const limit = n <= 6 ? 2 : 3;
    let best;
    test: for (let k = d ? 0 : -1; k < (d ? Math.max(n, w.length) : 0); k++) {
      let edit = Math.abs(d),
        cost = 0,
        hits = 0,
        close = 0,
        rank = 0,
        confidence = 0;
      for (let j = 0; j < n; j++) {
        if (j === k && d === -1) continue;
        const a = t[j],
          b = w[j + (d && j >= k ? d : 0)];
        if (a === b) continue;
        if (++edit > limit) continue test;
        const q = cells[j],
          r = q.candidates.indexOf(b),
          confusable = same(a, b);
        if (r >= 0) hits++;
        if (confusable) close++;
        rank += r < 0 ? 6 : r;
        confidence += q.confidence;
        cost += 1.8 + (r < 0 ? 1.55 : r * 0.37) + 1.6 * q.confidence - (confusable ? 0.82 : 0);
      }
      if (edit > 1 && n <= 3) continue;
      if (!best || best.cost > cost) best = { edit, k, hits, close, rank, confidence, cost };
    }
    if (best) {
      const weight = lex.words.get(w),
        train = revise.counts.get(w) || 0,
        lift = local(w) - base;
      const score =
        0.35 * (weight - old) +
        0.18 * lift +
        0.55 * Math.log((1 + train) / (1 + count)) +
        0.63 * n -
        best.cost -
        2.4 * Math.abs(d);
      results.push({ t, w, old, count, weight, train, lift, d, score, ...best });
    }
  }
  return results.sort((a, b) => b.score - a.score);
}
function choose(cells, t, root, lex, revise) {
  const n = t.length,
    full = t === root;
  if (n < 3 || n > 13) return [];
  const sourceRank = lex.words.get(t) ?? 0;
  if (sourceRank >= 7 || revise.counts.get(t) >= 5) return [];
  const pool = guesses(cells, lex, revise);
  let out = [];
  for (const a of pool) {
    const { w, k, hits, edit, old, weight, confidence, count, train, lift, close, d } = a;
    const matches = edit - Math.abs(d);
    const weak = !old && !count;
    const swapped =
      n >= 6 &&
      d === 0 &&
      edit === 2 &&
      [...t].some((c, j) => c !== w[j] && c === w[j + 1] && w[j] === t[j + 1]);
    // Protect frequent or already well-attested readings.
    const borrowed =
      old >= 2 &&
      old < 7 &&
      !count &&
      train >= 10 &&
      weight >= 8 &&
      lift > 2 &&
      close &&
      edit === 1;
    if (d === 0) {
      if (
        matches === 1 &&
        cells.some(
          (c, i) =>
            c.text !== w[i] &&
            c.plain === c.text &&
            (c.confidence > 0.75 || c.candidates.indexOf(w[i]) > 1),
        )
      )
        continue;
      if (matches >= 2 && (hits !== matches || n < 5 || matches > 2) && !swapped) continue;
      if (n === 4 && lift < 0) continue;
      if (n === 4 && close && plain(t[0]) === plain(w[0]) && t[0] !== w[0] && full) continue;
      if (!(
        (weak &&
          n >= 4 &&
          ((hits === matches && (weight >= 3 || confidence < 0.6)) ||
            (lift > 4 && weight >= 6 && confidence < 0.54))) ||
        borrowed ||
        (swapped && weight > old + 2)
      ))
        continue;
      if (matches === 1 && n === 4 && !full && confidence > 0.95 && !close) continue;
      if (weak && n < 5 && !full && confidence > 0.94) continue;
    } else {
      if (!weak && !(d > 0 && count <= 4 && old <= 2 && lift >= 3)) continue;
      if (d < 0) {
        if (edit >= 2 && (hits !== matches || n < 5)) continue;
        if (k > 0 && k < n - 1) {
          if (edit === 1 && (!/[ノーリイ]/.test(t[k]) || lift < 0.4)) continue;
          if (n < 5 || (lift < 3 && n < 7) || (weight < 5 && n < 7)) continue;
        } else if (!full || !(t[k] === 'ー' && weight >= 6)) continue;
      } else {
        if (!full && ((k === 0 && !root.startsWith(t)) || (k === n && !root.endsWith(t)))) continue;
        if (matches && (n < 8 || hits < 1 || !full)) continue;
        if (n < 4 && !(lift > 4 && weight >= 6)) continue;
        if (n < 6 && lift < 2) continue;
      }
    }
    out.push({
      ...a,
      score:
        a.score +
        Math.min(n, 9) * 0.57 +
        (full ? Math.max(1, n - 3) : 0) +
        hits * 1.65 +
        (swapped ? 4 : 0),
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

// A dictionary match cannot create a cell without ink at the proposed seam.
function insert(cells, k, n, letter, v, w, h, mask) {
  const [x, y, W, H] = v ? ['y', 'x', 'height', 'width'] : ['x', 'y', 'width', 'height'];
  const s = median(cells.slice(k, k + n).map((c) => c.box[H]));
  const a = cells[k - 1]?.box,
    b = cells[k]?.box;
  if (!a || !b || s < 10) return null;
  const left = a[x] + a[W],
    right = b[x],
    center = mid(b, y, H),
    gap = right - left;
  if (gap < 0.4 * s || gap > 2.75 * s || Math.abs(center - mid(a, y, H)) > 0.85 * s) return null;
  let lo = right,
    hi = left - 1,
    top = v ? w : h,
    bottom = 0,
    area = 0;
  const ink = mask();
  for (let i = left; i < right; i++)
    for (
      let j = Math.max(0, Math.floor(center - s * 0.68));
      j < Math.min(v ? w : h, center + s * 0.68);
      j++
    ) {
      if (ink[v ? i * w + j : j * w + i]) {
        lo = Math.min(lo, i);
        hi = Math.max(hi, i);
        top = Math.min(top, j);
        bottom = Math.max(bottom, j);
        area++;
      }
    }
  if (
    area < Math.max(5, 0.012 * s * s) ||
    hi - lo < 0.17 * s ||
    hi - lo > 1.75 * s ||
    (bottom - top < 0.2 * s && letter !== 'ー') ||
    (letter === 'ー' && hi - lo < 2 * (bottom - top))
  )
    return null;
  return {
    text: letter,
    plain: letter,
    candidates: [letter],
    confidence: 0.35,
    box: { [x]: lo, [y]: top, [W]: hi - lo + 1, [H]: bottom - top + 1 },
  };
}
function join(a, b, s, v) {
  const l = Math.min(a.x, b.x),
    r = Math.max(a.x + a.width, b.x + b.width),
    t = Math.min(a.y, b.y),
    d = Math.max(a.y + a.height, b.y + b.height);
  if ((v ? d - t : r - l) > 1.6 * s || (v ? r - l : d - t) > 1.95 * s) return null;
  return { x: l, y: t, width: r - l, height: d - t };
}
// A lone hiragana immediately preceding a single katakana is sometimes
// the first half of a short loan word. Demand a corresponding optical
// candidate, a dictionary prefix, and an observed training bigram.
function mixed(line, lex, revise) {
  const a = line.characters,
    t = line.text;
  if (t.length !== a.length) return line;
  let out;
  for (let i = 1; i < a.length - 1; i++) {
    const c = a[i],
      next = t[i + 1];
    if (!/^[ぁ-ゖ]$/.test(c.text) || !kana(next)) continue;
    const twin = String.fromCharCode(c.text.charCodeAt(0) + 96);
    let alt;
    if (
      /^[へべぺ]$/.test(c.text) &&
      kana(t[i + 2]) &&
      /[はがをとでのに]/.test(t[i - 1]) &&
      c.candidates.includes(twin)
    )
      alt = twin;
    if (!kana(t[i + 2]) && /^[一-龯]$/.test(t[i - 1]) && /^[一-龯ぁ-ゖ]$/.test(t[i + 2])) {
      const choices = c.candidates.filter(
        (d) =>
          kana(d) &&
          plain(d) === plain(twin) &&
          lex.starts.has(d + next) &&
          (revise.counts.get(d + next) || 0) >= 2,
      );
      if (choices.length === 1) alt = choices[0];
    }
    if (!alt) continue;
    out ??= a.slice();
    out[i] = {
      ...c,
      text: alt,
      candidates: [alt, ...c.candidates.filter((o) => o !== alt)],
      confidence: Math.min(c.confidence, 0.55),
    };
  }
  return out ? { ...line, characters: out, text: out.map((c) => c.text).join('') } : line;
}
function edge(cells, i, atStart, v, w, h) {
  const [x, y, W, H] = v ? ['y', 'x', 'height', 'width'] : ['x', 'y', 'width', 'height'];
  const a = cells[i].box,
    lo = atStart ? a[x] - Math.round(1.25 * a[H]) : a[x] + a[W],
    hi = atStart ? a[x] : lo + Math.round(1.25 * a[H]);
  if (lo < 0 || hi > (v ? h : w)) return null;
  const dummy = { box: { [x]: atStart ? lo - 1 : hi, [W]: 1, [y]: a[y], [H]: a[H] } };
  const sample = atStart ? [dummy, cells[i]] : [cells[i], dummy];
  return sample;
}
export function recoverSpans(page, pixels, w, h, lex, revise) {
  if (!page.text || page.text.length > 1800 || !/[ァ-ヺー]/.test(page.text)) return page;
  const updated = page.lines.map((l) => mixed(l, lex, revise));
  if (updated.some((l, i) => l !== page.lines[i]))
    page = { ...page, lines: updated, text: updated.map((l) => l.text).join('\n') };
  const cells = page.lines.flatMap((l) => l.characters),
    s = cells.map((c) => c.text).join(''),
    v = page.vertical;
  if (s.length !== cells.length) return page;
  let mask;
  const getMask = () => (mask ??= maskOf(pixels, w, h, 35));
  let budget = 120;
  const picks = [];
  const ids = page.lines.flatMap((l, i) => l.characters.map(() => i));
  for (const m of s.matchAll(/[ァ-ヺー]{3,}/g)) {
    const root = m[0],
      i = m.index;
    if (root.length > 21 || lex.words.get(root) >= 7) continue;
    const best = [];
    for (let l = 0; l <= root.length - 3; l++) {
      if (l && !lex.words.has(root.slice(0, l))) continue;
      for (let r = root.length; r >= l + 3; r--) {
        if (r < root.length && !lex.words.has(root.slice(r))) continue;
        if (--budget < 0) return page;
        const run = cells.slice(i + l, i + r);
        for (const q of choose(run, root.slice(l, r), root, lex, revise)) {
          const start = i + l,
            end = i + r,
            idx = start + q.k;
          let change;
          if (q.d === 1) {
            let newCell,
              first = q.k === 0;
            if (ids[idx - 1] === ids[idx] && idx >= 1 && idx < cells.length)
              newCell = insert(cells, idx, 4, q.w[q.k], v, w, h, getMask);
            else if (
              (first || q.k === run.length) &&
              q.edit === 1 &&
              run.length >= 5 &&
              q.weight >= 2
            ) {
              const bounds = edge(cells, first ? idx : idx - 1, first, v, w, h);
              if (bounds) newCell = insert(bounds, 1, 1, q.w[q.k], v, w, h, getMask);
            }
            if (!newCell) continue;
            change = { newCell, first };
          } else if (q.d === -1) {
            const s = median(run.map((x) => x.box[v ? 'width' : 'height']));
            let partner,
              box,
              width = Infinity;
            for (const j of [idx - 1, idx + 1]) {
              if (j < start || j >= end || ids[idx] !== ids[j]) continue;
              const b = join(cells[idx].box, cells[j].box, s, v);
              if (b && b[v ? 'height' : 'width'] < width) {
                width = b[v ? 'height' : 'width'];
                box = b;
                partner = j;
              }
            }
            if (!box) continue;
            change = { partner, box };
          }
          best.push({ ...q, start, end, idx, change });
        }
      }
    }
    best.sort((a, b) => b.score - a.score);
    if (
      !best.length ||
      best[0].score < 1 ||
      (best[1] && best[0].score - best[1].score < 0.55 && best[0].w !== best[1].w)
    )
      continue;
    picks.push(best[0]);
  }
  if (!picks.length || picks.length > Math.max(3, s.length * 0.07)) return page;
  let origin = 0;
  const result = cells.map((c) => [c]);
  for (const p of picks) {
    const { w, start, end, d, idx, change } = p;
    for (let j = start; j < end; j++) {
      const c = cells[j];
      if (d < 0 && j === idx) {
        result[j] = [];
        continue;
      }
      const text = w[j - start + (d && j >= idx ? d : 0)];
      if (c.text !== text)
        result[j] = [
          {
            ...c,
            text,
            candidates: [text, ...c.candidates.filter((x) => x !== text)].slice(0, 5),
            confidence: Math.min(0.48, c.confidence),
          },
        ];
    }
    if (d > 0) {
      if (change.first) result[idx].unshift(change.newCell);
      else result[idx - 1].push(change.newCell);
    }
    if (d < 0) result[change.partner][0] = { ...result[change.partner][0], box: change.box };
  }
  const lines = page.lines.map((l) => {
    const chars = result.slice(origin, origin + l.characters.length).flat();
    origin += l.characters.length;
    return { ...l, characters: chars, text: chars.map((c) => c.text).join('') };
  });
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
