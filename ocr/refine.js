import { retile, top } from './revisit.js';
const han = (t) => /^[一-龯々]$/.test(t);
const hira = (t) => /^[ぁ-ゖ]$/.test(t);
function correct(c, pre, post, D, d) {
  const t = c.text,
    prev = pre.at(-1),
    r = post[0],
    next = c.candidates.slice(1);
  // Test the dictionary form behind a godan verb's past or conjunctive ending.
  // Protect the productive desiderative ～たい and its inflections.
  if (han(t) && !han(prev) && !/[A-Za-z0-9]/.test(prev || '') && c.confidence < 0.93) {
    const tail = post.slice(0, 2);
    const ends = /^い[てた]$/.test(tail)
      ? 'く'
      : /^い[だで]$/.test(tail)
        ? 'ぐ'
        : /^ん[でだ]$/.test(tail)
          ? 'むぶぬ'
          : /^っ[てた]$/.test(tail)
            ? 'るつう'
            : '';
    const matches = (x) => [...ends].some((e) => D.has(x + e));
    if (ends && !/^[いっ][たて][いくか]/.test(post) && !matches(t) && !D.has(t + tail)) {
      const possible = next.filter((x) => han(x) && matches(x) && D.has(x + r));
      if (possible.length) return possible[0];
    }
    // Object marker followed by a finite verb.
    if (prev === 'を' && /^[うくぐすつぬむぶる](?:$|[、。！？])/.test(post) && !D.has(t + r)) {
      const possible = next.filter((x) => han(x) && D.has(x + r));
      if (possible.length === 1) return possible[0];
    }
  }
  if (prev === 'っ' && /^[るれりろわ]$/.test(t) && han(r) && next.includes('て')) return 'て';
  if (
    /^[0-9０-９]$/.test(t) &&
    !/[0-9０-９]/.test(pre.slice(-1)) &&
    hira(r) &&
    c.plain === next[0] &&
    c.confidence < 0.93
  ) {
    if ((han(next[0]) && D.has(next[0] + r)) || (hira(next[0]) && D.has(prev + next[0])))
      return next[0];
  }
  // Require agreement of the independent line reader on both sides before
  // switching scripts at the boundary of a word.
  const read = (v) =>
    pre.length >= 2 && post.length >= 1 && d.includes(pre.slice(-3) + v + post.slice(0, 3));
  if (hira(t) && prev === 'の' && r === '。' && /[0-9][a-zA-Z]{1,3}の$/.test(pre))
    return next.find((x) => han(x) && read(x));
  if (/^[ァ-ヺー]$/.test(t) && han(r) && han(post[1]) && !D.has(t + r) && !D.has(prev + t))
    return next.find((x) => han(x) && D.has(x + post.slice(0, 2)) && read(x));
  if (
    /^[十百千万億]/.test(post) &&
    hira(t) &&
    !/^[はがにのもでをかとや]$/.test(t) &&
    han(prev) &&
    c.confidence < 0.8
  )
    return next.find((x) => /^[一二三四五六七八九]$/.test(x));
  if (
    /^[一-龯]$/.test(prev) &&
    t === '上' &&
    r === 'で' &&
    c.confidence < 0.75 &&
    next.includes('ん') &&
    D.has(prev + 'む')
  )
    return 'ん';
}
// Keep neighbouring glyphs separate unless the original classifier reads
// their union as a different single glyph with independent lexical support.
function join(chars, i, { gray, w, h, lex, peaks }) {
  const a = chars[i],
    b = chars[i + 1];
  if (!b || !peaks || !gray || !han(b.text) || !/^[一-龯イカノシサエキケタツネⅠI1l]$/.test(a.text))
    return;
  const u = a.box,
    v = b.box;
  const x = Math.min(u.x, v.x),
    y = Math.min(u.y, v.y),
    width = Math.max(v.x + v.width, u.x + u.width) - x,
    height = Math.max(v.y + v.height, u.y + u.height) - y;
  if (width > height * 1.75 || width < height * 0.55 || u.x > v.x) return;
  const radical = /[小忄リタムキ門ロI1イシ川土ネ言女日月木氵水才火扌口心十力大糸亻]/.test(a.text);
  const prev = chars[i - 1]?.text,
    r = chars[i + 2]?.text,
    D = lex.words;
  if (!radical && !(u.width < 0.6 * height && width < height * 1.3 && hira(r))) return;
  const box = { x, y, width, height };
  const z = retile({ box }, gray, w, h, false);
  if (!z) return;
  const logits = peaks.scan(z.big),
    t = top(logits, peaks.labels)[0];
  if (!han(t) || t === a.text || t === b.text) return;
  const valid = b.candidates.includes(t);
  const component = valid && D.has(prev + t) && !D.has(prev + a.text) && !D.has(a.text + b.text);
  const suffix = han(prev) && t === '性' && b.text === '生' && /^[小川忄心]$/.test(a.text);
  const end =
    valid &&
    width < height * 1.3 &&
    hira(r) &&
    D.has(t + r) &&
    !D.has(b.text + r) &&
    /[くぐすうつむるぶ]/.test(r);
  if (component || suffix || end) return { ...move(b, t), box };
}
const move = (c, t) => ({
  ...c,
  text: t,
  candidates: [t, ...c.candidates.filter((x) => x !== t)].slice(0, 5),
  confidence: Math.min(0.6, c.confidence),
});
export function refine(page, opts) {
  if (!opts?.lex?.words || !page.text || page.text.length > 1400) return page;
  const d = opts.direct?.text?.replace(/\n/g, '') || '';
  let changed = false;
  const lines = page.lines.map((l) => {
    const s = l.text,
      cs = l.characters;
    if (s.length !== cs.length) return l;
    const characters = [];
    for (let i = 0; i < cs.length; i++) {
      const c = cs[i],
        q = !page.vertical && join(cs, i, opts);
      if (q) {
        changed = true;
        characters.push(q);
        i++;
        continue;
      }
      // Only restore a verbal noun's ending when both candidate lists
      // and the independent line reader support the same two-character edit.
      if (
        c.text === '上' &&
        s[i + 1] === 'で' &&
        c.candidates.includes('し') &&
        cs[i + 1].candidates.includes('て') &&
        /を[一-龯]{2,6}$/.test(s.slice(0, i)) &&
        i + 2 < s.length &&
        d.includes(s.slice(i - 3, i) + 'して' + s.slice(i + 2, i + 5))
      ) {
        characters.push(move(c, 'し'), move(cs[++i], 'て'));
        changed = true;
        continue;
      }
      const t = correct(
        c,
        s.slice(Math.max(0, i - 6), i),
        s.slice(i + 1, i + 8),
        opts.lex.words,
        d,
      );
      if (!t || t === c.text) characters.push(c);
      else {
        changed = true;
        characters.push(move(c, t));
      }
    }
    return { ...l, characters, text: characters.map((c) => c.text).join('') };
  });
  return changed ? { ...page, lines, text: lines.map((l) => l.text).join('\n') } : page;
}
