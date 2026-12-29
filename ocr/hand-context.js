// Final checks use the selected reading in both directions. Do not
// feed each correction back into the next one.
const han = (c) => /^\p{Script=Han}$/u.test(c);
const kata = (c) => /^[ァ-ヺー]$/u.test(c);
const hira = (c) => /^[ぁ-ゖ]$/u.test(c);
const variable = (c) => /^[A-Za-z0-9πσμλ]$/u.test(c);
const digit = (c) => /^\d$/u.test(c);
const aliases = new Map(
  [
    '力カ',
    '口ロ',
    '夕タ',
    '工エ',
    '十ナ',
    '八ハ',
    '二ニ',
    '卜ト',
    '一ー',
    '化ヒ',
    '入イ',
    '千チ',
    '又ヌ',
    '才オ',
  ].map((s) => [s[1], s[0]]),
);
const digits = new Map(
  ['0のロ〇ＯOo', '1リlI', '2ユZ', '3ろ', '4ム', '5タちらS', '6る', '7フ', '8B', '9ク'].flatMap(
    (s) => Array.from(s.slice(1), (c) => [c, s[0]]),
  ),
);
const small = (b, s, factor) => Math.max(b.box.width, b.box.height) < s * factor;

function promote(cell, c) {
  if (!c || c === cell.text) return cell;
  return {
    ...cell,
    text: c,
    candidates: [c, ...cell.candidates.filter((k) => k !== c)].slice(0, 5),
  };
}

// A detached dot at the start of a list item can look like a full-sized
// kana after normalization. Measure it on the page before resizing.
function body(a, vertical, s) {
  if (a.length < 4 || !small(a[0], s, 0.39)) return a;
  const [b, c] = a;
  const gap = vertical ? c.box.y - (b.box.y + b.box.height) : c.box.x - (b.box.x + b.box.width);
  if (gap < s * 0.1 || /^[0-9.%()=、。]$/.test(b.text)) return a;
  return a.slice(1);
}

function number(cell, u, p, q, v, s) {
  const t = cell.text;
  if (t === 'ニ' && ((variable(p) && variable(q)) || (digit(q) && digit(v) && !kata(p))))
    return '=';
  if (t === '、' && (digit(p) || p === '=') && (digit(q) || (digits.has(q) && digit(v))))
    return '.';
  if ((t === '、' || t === '。') && digits.has(p) && digit(q) && small(cell, s, 0.39)) return '.';
  if (t === '。' && variable(p) && variable(q) && small(cell, s, 0.28)) return '.';
  // Only repair a lookalike surrounded by evidence of a number. Never
  // substitute a recognized digit for another one.
  if (
    (digit(p) && digit(q)) ||
    (digit(p) && (q === '.' || q === '%')) ||
    ((p === '.' || p === '=') && digit(q)) ||
    (digit(q) && (v === '.' || v === '%')) ||
    (digit(u) && digit(p) && q === '%')
  )
    return digits.get(t);
}

function japanese(cell, p, q, v, pair) {
  const t = cell.text;
  const cand = (c) => cell.candidates.includes(c);
  const left = han(p),
    right = han(q);
  if (!kata(p) && !kata(q)) {
    if (aliases.has(t) && (left || right)) {
      const alt = aliases.get(t);
      const value = pair(p, alt) + pair(alt, q);
      if (value > 1.4 || (value > 0 && cand(alt))) return alt;
    }
    if (t === 'レ' && cand('し') && (left || hira(p)) && (right || hira(q) || q === '、'))
      return 'し';
    if (t === 'ヘ' && cand('へ') && (left || hira(p))) return 'へ';
    if (t === 'リ' && cand('り') && (hira(p) || hira(q))) return 'り';
    if (t === 'ヤ' && cand('や') && left && right) return 'や';
    if (t === 'ト' && cand('と') && left && right) return 'と';
    if (
      t === 'っ' &&
      cand('つ') &&
      hira(q) &&
      !/^[かきくけこさしすせそたちつてとぱぴぷぺぽ]$/.test(q)
    )
      return 'つ';
  }
  // Particles must already be in the optical shortlist.
  if (
    t === 'て' &&
    cand('で') &&
    (left || ((kata(p) || p === 'る' || digit(p)) && q !== 'い' && q !== 'も'))
  )
    return 'で';
  if (
    t === 'か' &&
    cand('が') &&
    (left || kata(p)) &&
    (right || q === 'あ' || q === 'な') &&
    cell.confidence < 0.95
  )
    return 'が';
  if (t === 'そ' && cand('を') && (left || kata(p) || variable(p)) && (right || q === 'す'))
    return 'を';
  if (t === 'に' && cand('化') && left && pair(p, '化') > 1.8 && (q === 'し' || q === 'す'))
    return '化';
  if (t === 'を' && cand('と') && q === 'し' && v === 'て') return 'と';
}

export function cleanRows(lines, vertical, pair) {
  return lines.map((l) => {
    const dim = vertical ? 'width' : 'height';
    const sides = l.characters
      .slice(1)
      .map((c) => c.box[dim])
      .sort((u, v) => u - v);
    const s = sides[Math.floor(sides.length * 0.6)] || 0;
    const a = body(l.characters, vertical, s);
    const characters = a.map((cell, i) => {
      const get = (k) => a[i + k]?.text || '';
      const p = get(-1),
        q = get(1),
        v = get(2);
      const symbol = vertical ? undefined : number(cell, get(-2), p, q, v, s);
      return promote(cell, symbol ?? japanese(cell, p, q, v, pair));
    });
    return { text: characters.map((c) => c.text).join(''), characters };
  });
}
