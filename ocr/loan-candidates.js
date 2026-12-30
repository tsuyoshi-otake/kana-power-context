const kana = (c) => /^[ァ-ヺー]$/.test(c);
// Walk only prefixes found in the shared dictionary, admitting up to three
// positions with alternative visual readings. Skip ambiguous short words.
function choose(run, before, after, lex, revise) {
  const src = run.map((q) => q.text).join('');
  if (src.length < 3 || src.length > 14 || run.filter((q) => kana(q.text)).length < 2) return;
  const old = lex.words.get(src) || 0,
    seen = revise.counts.get(src) || 0;
  if (old >= 5 || seen) return;
  const cost = (t) => {
    let p = before,
      b = 0;
    for (const c of t + after) {
      b += revise.value(p, c, { discount: 0.78 });
      p = (p + c).slice(-5);
    }
    return b;
  };
  let left = 2500,
    best,
    backup = -Infinity,
    hits = 0;
  const base = cost(src);
  function walk(i, word, changes, rank, trust) {
    if (--left < 0) return;
    if (i === run.length) {
      const weight = lex.words.get(word);
      if (!changes || !weight) return;
      if (changes === 1) hits++;
      const lift = cost(word) - base;
      const simple =
        changes === 1 && rank <= 2 && trust < 0.94 && !old && (word.length > 3 || weight >= 6);
      const rare = word.length >= 5 && !old && changes <= 2 && rank <= changes + 1 && trust < 0.96;
      const strong = word.length >= 5 && weight >= 4 && lift > 5 && weight > old;
      if (!simple && !rare && !strong) return;
      const score = weight + Math.max(-3, Math.min(5, lift)) - 0.6 * rank - 2 * trust;
      if (!best || best.score < score) {
        backup = best?.score ?? backup;
        best = { score, word };
      } else backup = Math.max(backup, score);
      return;
    }
    for (const [k, c] of run[i].candidates.entries()) {
      if (!kana(c) || (k && changes >= 3)) continue;
      const next = word + c;
      if (i + 1 < run.length && !lex.starts.has(next)) continue;
      walk(
        i + 1,
        next,
        changes + Number(k !== 0),
        rank + k,
        Math.max(trust, k ? run[i].confidence : 0),
      );
    }
  }
  walk(0, '', 0, 0, 0);
  if (best && (src.length > 4 || hits <= 1) && best.score - backup > 1 && left >= 0)
    return best.word;
}
export function recoverLoanCandidates(page, lex, revise) {
  if (!page.text || page.text.length > 1800) return page;
  let touched = false;
  const lines = page.lines.map((l) => {
    const a = l.characters;
    if (l.text.length !== a.length) return l;
    const carrier = a
      .map((q, i) => {
        if (kana(q.text)) return 'カ';
        if (!i || i + 1 === a.length || !kana(a[i - 1].text) || !kana(a[i + 1].text)) return ' ';
        if (/^[へりぺべ]$/.test(q.text) && q.candidates.some(kana)) return 'カ';
        if (
          i > 0 &&
          i + 1 < a.length &&
          kana(a[i - 1].text) &&
          kana(a[i + 1].text) &&
          q.confidence < 0.65 &&
          /^[一-龯]$/.test(q.text) &&
          q.candidates.some(kana)
        )
          return 'カ';
        if (/^[、，]$/.test(q.text) && q.confidence < 0.55) return '、';
        return ' ';
      })
      .join('');
    let out;
    for (const m of [...carrier.matchAll(/[カ、]{3,}/g)].reverse()) {
      const x = m.index,
        y = x + m[0].length;
      const old = l.text.slice(x, y);
      if (old.length > 14) continue;
      const before = l.text.slice(Math.max(x - 5, 0), x),
        after = l.text.slice(y, y + 5);
      // Only remove a weak, unsupported internal comma in a word also
      // observed in the training corpus. Preserve explicit lists of terms.
      const cut = old.search(/[、，]/);
      if (cut >= 2 && cut <= old.length - 3) {
        const word = old.slice(0, cut) + old.slice(cut + 1);
        if (
          a[x + cut].confidence < 0.55 &&
          (!lex.words.has(old.slice(0, cut)) || !lex.words.has(old.slice(cut + 1)))
        ) {
          if (
            (lex.words.get(word) || 0) >= 4 &&
            (revise.counts.get(word) || 0) > 0 &&
            !revise.counts.has(old)
          ) {
            out ??= a.slice();
            out.splice(x + cut, 1);
            continue;
          }
        }
      }
      if (cut >= 0) continue;
      let next = choose(a.slice(x, y), before, after, lex, revise);
      if (!next) {
        const variant = old.replace(/[へりぺべ]/g, (c) =>
          String.fromCharCode(c.charCodeAt(0) + 96),
        );
        if (
          variant !== old &&
          old.length >= 4 &&
          a.slice(x, y).every((p, k) => p.candidates.includes(variant[k]))
        )
          next = variant;
      }
      if (!next) continue;
      out ??= a.slice();
      for (let j = 0; j < next.length; j++) {
        const p = a[x + j],
          c = next[j];
        if (c !== p.text)
          out[x + j] = {
            ...p,
            text: c,
            confidence: Math.min(p.confidence, 0.45),
            candidates: [c, ...p.candidates.filter((t) => t !== c)],
          };
      }
    }
    if (!out) return l;
    touched = true;
    return { ...l, text: out.map((c) => c.text).join(''), characters: out };
  });
  return touched ? { ...page, lines, text: lines.map((l) => l.text).join('\n') } : page;
}
