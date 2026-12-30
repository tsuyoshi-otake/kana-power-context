const han = (c) => /^[一-龯々]$/.test(c);
const compound = (s) => /^[一-龯々]{2,}$/.test(s);
// Parallel objects typically use A と B を. Keep an existing earlier
// conjunction and only use alternatives proposed by the image reader.
function grammar(t, pre, post, c) {
  if (
    t === 'を' &&
    !/と[一-龯々ァ-ヶーA-Za-z]{1,10}$/.test(pre) &&
    /^[一-龯々ァ-ヶーA-Za-z]{2,10}(?:の[一-龯々ァ-ヶーA-Za-z]{1,10})?を/.test(post)
  )
    return 'と';
  if (t === 'を' && /を[ァ-ヶー]{3,}$/.test(pre) && han(post[0])) return 'に';
  if (t === '、' && !post && pre && c.candidates[1] === '。') return '。';
  if (t === '。' && c.plain === '、' && han(pre.at(-1)) && han(post[0])) return '、';
  if (t === '、' && c.plain === '。' && han(pre.at(-1)) && han(post[0])) return '。';
}
// A match around the slot (both sides anchored) is stronger evidence
// than an overlap with just the prefix or suffix of a dictionary entry.
function score(t, pre, post, lex, revise) {
  let anchored = 0,
    len = 0,
    phrase = 0,
    dict = 0;
  for (let a = 0; a <= Math.min(pre.length, 5); a++)
    for (let b = a ? 0 : 1; b <= Math.min(post.length, 6 - a); b++) {
      const term = pre.slice(pre.length - a) + t + post.slice(0, b);
      if (lex.words.has(term)) {
        len = Math.max(len, term.length);
        if (a && b) anchored = Math.max(anchored, term.length);
        if (compound(term)) {
          dict = Math.max(dict, term.length);
        }
      }
      if (revise.counts.has(term)) phrase = Math.max(phrase, term.length);
    }
  let p = pre.slice(-5),
    ll = 0;
  for (const x of t + post.slice(0, 5)) {
    ll += revise.value(p, x, { discount: 0.82 });
    p = (p + x).slice(-5);
  }
  return { anchored, len, dict, phrase, ll };
}
// Evaluate alternatives against the same unedited page. The running
// phrase score includes the following characters as well as the prefix.
function choose(s, i, c, lex, revise) {
  const t = c.text;
  const pre = s.slice(Math.max(0, i - 12), i);
  const post = s.slice(i + 1, i + 18);
  const g = grammar(t, pre, post, c);
  if (g && c.candidates.includes(g)) return g;
  if (!han(t) && !/^[あ-ん]$/.test(t)) return;
  if (/[0-9０-９]$/.test(pre) || /^[0-9０-９]/.test(post)) return;
  let prev;
  for (const [j, q] of c.candidates.entries()) {
    if (!j || !han(q)) continue;
    const a = (prev ??= score(t, pre, post, lex, revise)),
      b = score(q, pre, post, lex, revise);
    if (han(t) && b.anchored >= 4 && b.anchored > a.len) return q;
    const gain = b.ll - a.ll;
    if (b.dict < 2 || a.dict >= b.dict || gain < 2.5 || b.phrase < 2) continue;
    if (han(t)) {
      if (j === 1 && c.confidence < 0.97 && a.dict === 0) {
        const before = pre.at(-1);
        if (!han(before) && han(post[0]) && !/^[一-龯々]{2}/.test(post) && !s.includes(q + post[0]))
          return q;
        if (han(before) && /^[のをがではとや、。ァ-ヶー]/.test(post) && !s.includes(before + q))
          return q;
      }
      if (b.dict >= 3 && b.phrase >= 3 && gain > 6 && c.confidence < 0.96) return q;
      if (c.confidence < 0.4 && gain > 5 && c.plain !== t) return q;
    } else {
      if (b.phrase >= 3 && b.dict >= 3 && gain > 5 && !/[がのにでとをもは]/.test(t)) return q;
      if (t === 'ん' && /^[、。！？]?$/.test(pre.slice(-1))) return q;
      if (t === 'こ' && /^[一-龯々]/.test(post) && /[にをでとの]$/.test(pre) && q === '二')
        return q;
    }
  }
}
export function pick(page, { lex, revise }) {
  if (!page.text || page.text.length > 1900 || !lex?.words || !revise?.counts || !revise.value)
    return page;
  const cs = page.lines.flatMap((l) => l.characters);
  const s = cs.map((c) => c.text).join('');
  if (s.length !== cs.length) return page;
  let i = -1,
    edit = false;
  const lines = page.lines.map((l) => {
    const characters = l.characters.map((c) => {
      i++;
      const t = choose(s, i, c, lex, revise);
      if (!t || t === c.text) return c;
      edit = true;
      return {
        ...c,
        text: t,
        candidates: [t, ...c.candidates.filter((x) => x !== t)].slice(0, 5),
        confidence: Math.min(c.confidence, 0.55),
      };
    });
    return { ...l, characters, text: characters.map((c) => c.text).join('') };
  });
  return edit ? { ...page, lines, text: lines.map((l) => l.text).join('\n') } : page;
}
