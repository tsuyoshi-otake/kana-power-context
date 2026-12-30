const han = (c) => /^[一-龯]$/u.test(c);

// Find the strongest word containing the disputed character. Compare words
// spanning the same slot, allowing compounds to cross a line wrap.
function support(keys, i, letter, words) {
  let rank = -1,
    length = 0;
  for (let l = 0; l <= Math.min(i, 5); l++) {
    const head = keys.slice(i - l, i).join('') + letter;
    for (let r = l ? 0 : 1; r <= Math.min(5 - l, keys.length - i - 1); r++) {
      const word = head + keys.slice(i + 1, i + 1 + r).join('');
      const value = words.get(word);
      if (value === undefined) continue;
      if (word.length > length || (word.length === length && value > rank)) {
        length = word.length;
        rank = value;
      }
    }
  }
  return { length, rank };
}

// Recheck the voiced mark at a grammatical boundary. Keep the ending
// of a verb separate from the particle following a nominal phrase.
function particle(keys, i, cells, words) {
  const c = cells[i];
  const pre = keys.slice(Math.max(0, i - 5), i).join('');
  const post = keys.slice(i + 1, i + 5).join('');
  const last = keys[i - 1] || '';
  if (c.text === 'て') {
    const noun =
      /[一-龯]{2}$/.test(pre) &&
      [2, 3, 4, 5].some((n) => n <= pre.length && words.has(pre.slice(-n)));
    if (
      (noun && !/[見着出似寝来煮得経]$/.test(pre)) ||
      /[a-zA-Z0-9%]$|[ァ-ヺー]{2}$|[るたうい]こと$/.test(pre)
    )
      return 'で';
  }
  if (
    c.text === 'で' &&
    c.plain === 'て' &&
    /[見着出似寝来煮]$/.test(pre) &&
    /^(くる|くれ|いる|いた|いく|しま)/.test(post)
  )
    return 'て';
  if (c.text === 'が' && /[るたうい]こと$/.test(pre) && /^ら/.test(post)) return 'か';
  if (c.text === 'か' && /[一-龯]{2}$/.test(pre) && /^00/.test(post) && c.confidence < 0.9)
    return 'が';
  if ((c.text === 'だ' || c.text === 'で') && last === 'い' && han(keys[i - 2])) {
    const stem = keys[i - 2];
    if (
      words.has(stem + 'く') &&
      !words.has(stem + 'ぐ') &&
      words.has(stem + 'い') &&
      words.has(stem + 'か') &&
      !words.has(stem + 'かった')
    )
      return c.text === 'だ' ? 'た' : 'て';
  }
  // Small glide kana should also be physically smaller. Leave productive
  // endings such as しよう and しやすい untouched.
  if (
    /^[やゆよ]$/.test(c.text) &&
    /^[きぎしじちぢにひびぴみり]$/.test(last) &&
    !/^(う|す|っ)/.test(post) &&
    c.candidates[1] &&
    c.candidates[1].charCodeAt(0) === c.text.charCodeAt(0) - 1
  ) {
    const a = cells[i - 1].box,
      b = c.box;
    if (b.width * b.height < 0.75 * a.width * a.height) return c.candidates[1];
  }
}

// A strong visual reading can have been demoted by the language stage even
// when it forms a valid word. Do not promote a shorter match or add a label.
export function recoverReadings(page, lex, revise) {
  if (!page.text || page.text.length > 2500) return page;
  const cells = page.lines.flatMap((line) => line.characters);
  const keys = cells.map((c) => c.text.normalize('NFKC').replace(/\d/g, '0'));
  const changes = new Map();
  const context = new Map();
  for (const { characters } of page.lines) {
    const local = characters.map((c) => c.text.normalize('NFKC').replace(/\d/g, '0'));
    characters.forEach((c, j) => context.set(c, [local, j, characters]));
  }
  for (const [i, c] of cells.entries()) {
    if (/^[ぁ-ん]$/.test(c.text)) {
      const alt = particle(...context.get(c), lex.words);
      if (alt && c.candidates.includes(alt))
        changes.set(c, {
          ...c,
          text: alt,
          candidates: [alt, ...c.candidates.filter((t) => t !== alt)],
        });
      continue;
    }
    const text = c.candidates[1];
    if (!han(c.text) || !han(text) || c.plain !== text) continue;
    const a = support(keys, i, c.text, lex.words);
    const b = support(keys, i, text, lex.words);
    if (b.length < a.length || b.length < 2) continue;
    if (a.length === b.length && a.rank >= b.rank && c.confidence <= 0.65) continue;
    if (a.length === b.length) {
      const left = keys[i - 1] || '',
        right = keys[i + 1] || '';
      const compound = (x) =>
        (han(left) && lex.words.has(left + x)) || (han(right) && lex.words.has(x + right));
      if (!compound(text)) {
        if (compound(c.text) || a.rank - b.rank > 3) continue;
        if (
          /^[でて]$/.test(right) &&
          lex.words.has(c.text + right + 'る') &&
          !lex.words.has(text + right + 'る')
        )
          continue;
      }
    }
    changes.set(c, { ...c, text, candidates: [text, c.text, ...c.candidates.slice(2)] });
  }
  if (!changes.size) return page;
  const lines = page.lines.map((l) => {
    const characters = l.characters.map((c) => changes.get(c) ?? c);
    return { ...l, characters, text: characters.map((c) => c.text).join('') };
  });
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
