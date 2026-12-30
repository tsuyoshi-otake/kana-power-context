import { agreement } from './second-look.js';
// Incremental change to the right-to-left log likelihood when appending
// a symbol to a prefix. Reuse the training-fold n-gram counts. For each
// predecessor, replace the old right context by that context plus the new
// symbol. Smooth sparse histories toward the immediately shorter context.
function reversible(revise, ctx, mix = 0.42) {
  const { counts, total } = revise;
  const prior = (c) => ((counts.get(c) || 0) + 0.27) / (total + 500);
  const memo = new Map();
  return (prefix, c) => {
    if (!mix) return revise.value(prefix, c, ctx);
    const key = prefix + '\u0000' + c;
    if (memo.has(key)) return memo.get(key);
    let back = (1 - ctx.discount) * Math.log(prior(c));
    for (let i = 1; i <= Math.min(4, prefix.length); i++) {
      const k = prefix.length - i,
        t = prefix[k],
        right = prefix.slice(k + 1) + c;
      const n = counts.get(right);
      if (!n) break;
      let p = prior(t);
      for (let j = 1; j < i; j++) {
        const short = right.slice(0, j),
          size = counts.get(short);
        if (!size) break;
        const weight = 1 + Math.sqrt(size);
        p = ((counts.get(t + short) || 0) + weight * p) / (size + weight);
      }
      const weight = 1 + Math.sqrt(n);
      const q = ((counts.get(t + right) || 0) + weight * p) / (n + weight);
      back += Math.log(q / p);
    }
    // The word reward belongs to the whole path. Do not apply it twice.
    const score =
      revise.value(prefix, c, ctx) +
      mix * (back - revise.value(prefix, c, { discount: ctx.discount }));
    if (memo.size > 4096) memo.clear();
    memo.set(key, score);
    return score;
  };
}

// Levenshtein alignment across two independent decoding paths. Row breaks
// are anchors. New symbols come only from the two readers. Low-confidence disagreements can be dropped.
function align(a, b) {
  const n = a.length,
    m = b.length,
    w = m + 1;
  const distance = new Uint16Array((n + 1) * w);
  for (let i = 0; i <= n; i++) distance[i * w] = i;
  for (let j = 0; j <= m; j++) distance[j] = j;
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) {
      const p = i * w + j;
      distance[p] = Math.min(
        distance[p - w - 1] + (a[i - 1].text !== b[j - 1].text),
        1 + Math.min(distance[p - w], distance[p - 1]),
      );
    }
  let i = n,
    j = m;
  const pairs = [];
  while (i || j) {
    const p = i * w + j;
    if (i && j && distance[p] === distance[p - w - 1] + (a[i - 1].text !== b[j - 1].text))
      pairs.push([a[--i], b[--j]]);
    else if (i && distance[p] === distance[p - w] + 1) pairs.push([a[--i], null]);
    else pairs.push([null, b[--j]]);
  }
  return pairs.reverse();
}
function alternatives(a, b) {
  const choices = [[a, 0]];
  if (a?.text === b?.text || a?.text === '\n' || b?.text === '\n') return choices;
  const q = a?.confidence || 0,
    r = b?.confidence || 0;
  const trust = -Math.log(1.003 - Math.min(q, 1));
  const cost = !a
    ? 5 - 4 * r
    : !b
      ? 0.5 + 1.6 * trust
      : 2 + 1.15 * trust - 2.5 * r - (a.candidates.includes(b.text) ? 1.15 : 0);
  choices.push([b, cost]);
  if (a && b) {
    const seen = new Set([a.text, b.text]);
    for (const z of [a, b])
      for (const [u, c] of z.candidates.entries()) {
        if (seen.has(c) || c === '□') continue;
        seen.add(c);
        const support = a.candidates.includes(c) && b.candidates.includes(c);
        const penalty = 2 + 0.65 * u + 0.87 * trust + 1.3 * r - (support ? 1.1 : 0);
        const cell = {
          ...a,
          text: c,
          candidates: [c, ...a.candidates.filter((w) => w !== c)].slice(0, 5),
        };
        choices.push([cell, penalty]);
      }
    choices.push([null, 1 + 1.6 * trust + 2 * r]);
  }
  return choices.filter(
    ([cell]) => !a || !cell || !(/[a-zA-Z]/.test(a.text) && /[0-9]/.test(cell.text)),
  );
}
export function combinePage(page, second, lex, revise, gaps, review) {
  if (
    page.vertical !== second.vertical ||
    !page.text ||
    !second.text ||
    (page.text === second.text && !review)
  )
    return page;
  const flat = (p) => p.lines.flatMap((l) => [...l.characters, { text: '\n' }]);
  const first = flat(page),
    other = flat(second);
  if (Math.max(first.length, other.length) > 4096 || first.length * other.length > 1600000)
    return page;
  const ctx = { lex, lexicon: 4, discount: 0.7 };
  // Protect existing digit runs against substitutions and deletions during reconciliation.
  const nums = new Set(
    first.filter(
      (c, i) =>
        /^[0-9]$/.test(c.text) &&
        [i - 2, i - 1, i].some(
          (k) =>
            k >= 0 &&
            k + 2 < first.length &&
            first.slice(k, k + 3).every((x) => /^[0-9]$/.test(x.text)),
        ),
    ),
  );
  const pairs = align(first, other);
  const pairScore = reversible(revise, ctx, 0.38);
  function search(scores) {
    const improved = !!scores;

    let paths = [{ score: 0, key: '' }];
    for (const [k, [a, b]] of pairs.entries()) {
      const next = new Map();
      for (const [cell, originalCost] of nums.has(a) ||
      (a && b && /^[a-zA-Z]$/.test(a.text) && /^[0-9]$/.test(b.text))
        ? [[a, 0]]
        : alternatives(a, b)) {
        const c =
          cell && cell.text !== '\n' ? cell.text.normalize('NFKC').replace(/\d/g, '0') : '';
        let cost = originalCost;
        if (improved && cell !== a && a) {
          const trust = -Math.log(1.003 - Math.min(1, a.confidence || 0));
          if (!cell) cost -= (b ? 0.8 : 1) * (trust - 1);
          else if (cell === b) cost -= 0.95;
          else cost += 1.2;
        }
        const q = scores && c && scores[k](c);
        const lift = q ? Math.max(-7, Math.min(7, q[0] - 0.69 * q[1] + 0.2)) : 0;
        let bonus = scores ? 0.5 * lift : 0;
        // Prefer a candidate supported by both visual paths. Compensate for
        // excessive deletions when a primary character already occupies a site.
        if (scores && c && a && a.text !== b?.text) {
          bonus += 0.8;
          if (a.candidates.includes(cell.text) && b?.candidates?.includes(cell.text))
            bonus += 1.5;
        }
        for (const prev of paths) {
          const key = (prev.key + c).slice(-5);
          const score =
            prev.score +
            (c ? (improved ? pairScore(prev.key, c) : revise.value(prev.key, c, ctx)) + 0.2 : 0) -
            cost +
            bonus;
          if (score > (next.get(key)?.score ?? -Infinity))
            next.set(key, { key, score, prev, cell });
        }
      }
      paths = [...next.values()].sort((a, b) => b.score - a.score).slice(0, improved ? 24 : 8);
    }
    const cells = [];
    for (let p = paths[0]; p.prev; p = p.prev) cells.push(p.cell);
    return cells.reverse();
  }
  let selected = search(null);
  if (gaps) selected = search(gaps(selected));
  const lines = [];
  let characters = [];
  for (const c of selected) {
    if (!c) continue;
    if (c.text === '\n') {
      if (characters.length)
        lines.push({ text: characters.map((q) => q.text).join(''), characters });
      characters = [];
    } else characters.push(c);
  }
  const result = lines.length
    ? { ...page, lines, text: lines.map((l) => l.text).join('\n') }
    : page;
  return review ? agreement(result, pairs, lex, revise, review) : result;
}
