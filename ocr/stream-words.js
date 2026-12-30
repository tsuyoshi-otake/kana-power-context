// The word search starts with a character sequence, never with page boxes.
// Advance by either one literal emission or a word supported by the image.
const japanese = (c) => /^[一-龯々ぁ-ゖァ-ヺー]$/.test(c);
const loan = (c) => /^[ァ-ヺー]$/.test(c);
const kanji = (c) => /^[一-龯]$/.test(c);
const confusion = (a, b) => loan(a) !== loan(b) || kanji(a) !== kanji(b);
export function words(tokens, lex, { word = 1, short = 0.48, foreign = 1.15 } = {}) {
  if (!word || !lex || tokens.length < 2) return tokens.map((t) => t.c);
  const dp = [{ score: 0 }];
  for (let i = 0; i < tokens.length; i++) {
    const best = dp[i];
    function append(text, reward) {
      const j = i + text.length;
      if (!dp[j] || dp[j].score < best.score + reward) dp[j] = { i, text, score: best.score + reward };
    }
    append(tokens[i].c, 0);
    let live = [{ text: '', cost: 0, raw: 0, changes: 0 }];
    for (let j = i; j < Math.min(i + 12, tokens.length) && live.length; j++) {
      const step = tokens[j],
        next = [];
      for (const x of live) {
        for (const [c, cost] of step.ranks) {
          if (!japanese(c)) continue;
          const text = x.text + c,
            n = text.length;
          const weight = lex.words.get(text);
          if (weight === undefined && !lex.starts.has(text)) continue;
          const s = x.cost + cost,
            raw = x.raw + Number(c === step.c);
          const changes = x.changes + Number(c !== step.c);
          if (changes > 3 || s > 11) continue;
          if (weight !== undefined && n >= 2 && (raw || (n === 2 && s < 2.1))) {
            const kat = loan(text[0]);
            const price =
              n === 2 ? (kanji(text[0]) && kanji(text[1]) ? short : 0.11) : kat ? foreign : 1;
            const benefit = word * price * ((n === 2 ? 1.55 : 3.2) + (n - 2) * 1.62 + weight * 0.2);
            if (benefit > s) append(text, benefit - s);
          }
          if (lex.starts.has(text)) next.push({ text, cost: s, raw, changes });
        }
      }
      live = next.length <= 28 ? next : next.sort((a, b) => a.cost - b.cost).slice(0, 28);
    }
  }
  let answer = '';
  for (let i = tokens.length; i; ) {
    const a = dp[i];
    answer = a.text + answer;
    i = a.i;
  }
  return [...answer];
}
export function optical(tokens, lex, options) {
  const rows = tokens.map((p) => {
    const ranks = p.ranks.map(([c, q]) => [
      c,
      c === p.c
        ? 0
        : 0.64 + 0.9 * Math.log((p.prob + 0.002) / (q + 0.002)) + (confusion(p.c, c) ? 0.55 : 0),
    ]);
    return { c: p.c, ranks };
  });
  const result = words(rows, lex, options);
  return tokens.map((p, i) =>
    result[i] === p.c
      ? p
      : {
          ...p,
          c: result[i],
          ranks: [
            ...p.ranks.filter((q) => q[0] === result[i]),
            ...p.ranks.filter((q) => q[0] !== result[i]),
          ],
        },
  );
}
export function joint(b, p) {
  const c = b.choices[0],
    pool = new Map([[c, 0]]);
  for (const [i, y] of b.choices.entries()) {
    if (!i) continue;
    const pen = 1.18 + 0.58 * i + 1.73 * b.confidence + (confusion(c, y) ? 0.94 : 0);
    pool.set(y, pen);
  }
  if (p) {
    for (const [j, [y, q]] of p.ranks.entries()) {
      if (q < 0.015 || y === c || !japanese(y)) continue;
      const cost =
        2.45 +
        2.1 * b.confidence +
        Math.max(0, 0.8 * Math.log((p.prob + 0.005) / (q + 0.005))) +
        (confusion(c, y) ? 1.14 : 0) -
        (q > 0.6 ? 0.7 : 0);
      pool.set(
        y,
        Math.min(pool.get(y) ?? 30, cost) - (b.choices.includes(y) ? Math.min(1, q * 1.38) : 0),
      );
    }
  }
  return { c, ranks: [...pool] };
}
