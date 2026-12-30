// Decoded surface forms and local support counts from Mozc dictionary_oss.
// Keep the original optical ranking for isolated glyphs. A pair may re-rank
// existing kanji candidates. A complete loanword can also restore small kana,
// long vowel marks and voicing beyond the five displayed alternatives.
// The dictionary is compiled by src/hand_terms.py, with third-party notices in
// data/MOZC-LICENSE.txt and data/MOZC-DICTIONARY-NOTICE.txt.
const kana = (c) => /^[ァ-ヺー]$/u.test(c);
const kanji = (c) => /^[一-龠]$/u.test(c);
const small = new Map(Array.from('アイウエオヤユヨツワ', (c, i) => [c, 'ァィゥェォャュョッヮ'[i]]));
const confusing = [
  '一ー',
  'ノ丿',
  '二ニ',
  '工エ',
  '口ロ',
  '力カ',
  '夕タ',
  '卜ト',
  '八ハ',
  '十ナ',
  '千チ',
  '才オ',
  '入人イ',
  'シツ',
  'ソンリ',
  'ワクウ',
  'エユ',
  'セモ',
  'ネホ',
  'アマ',
  'フラ',
  'ルレ',
  'マム',
  'シミ',
  'スヌ',
  'ヘへ',
  'リり',
  'ロコ',
  'ハバパ',
  'カガ',
  'キギ',
  'クグ',
  'ケゲ',
  'コゴ',
  'サザ',
  'シジ',
  'スズ',
  'セゼ',
  'ソゾ',
  'タダ',
  'チヂ',
  'ツヅ',
  'テデ',
  'トド',
  'ヒビピ',
  'フブプ',
  'ヘベペ',
  'ホボポ',
];
const variants = new Map();
for (const group of confusing)
  for (const c of group)
    variants.set(c, [
      ...(variants.get(c) || []),
      ...[...group].filter((ch) => ch !== c && kana(ch)),
    ]);

export function openTerms(bytes, labels) {
  let at = 0;
  function vint() {
    let n = 0,
      p = 1;
    for (; at < bytes.length && p <= 2 ** 28; p *= 128) {
      const v = bytes[at++];
      n += (v & 127) * p;
      if (v < 128) return n;
    }
    throw new Error('辞書の形式を確認してください。');
  }
  const n = vint();
  if (n !== labels.indexOf('ぁ') || bytes.length < at + n)
    throw new Error('辞書と文字表が一致しません。');
  const freq = bytes.subarray(at, at + n);
  at += n;
  const ids = new Map(labels.map((c, i) => [c, i]));
  const pairs = new Map();
  for (let i = vint(), key = 0; i > 0; i--) {
    const v = vint();
    key += v >>> 3;
    pairs.set(key, v & 7);
  }
  const tree = () => ({ next: new Map() });
  const root = tree();
  let prev = '';
  for (; at < bytes.length; ) {
    const head = bytes[at++],
      size = head & 15;
    if (head >> 4 > prev.length || size < 3 || at + size > bytes.length)
      throw new Error('辞書の語を確認してください。');
    let word = prev.slice(0, head >> 4);
    for (let i = 0; i < size; i++) word += String.fromCharCode(0x30a0 + (bytes[at++] & 127));
    let node = root;
    for (const c of word) {
      if (!node.next.has(c)) node.next.set(c, tree());
      node = node.next.get(c);
    }
    node.word = word;
    node.bonus = (bytes[at - 1] >> 7) + 2 * (bytes[at - 2] >> 7) + 4 * (bytes[at - 3] >> 7);
    prev = word;
  }
  function pair(a, b) {
    if (!(a < n && b < n)) return 0;
    const q = pairs.get((a << 13) + b);
    return q === undefined ? 0 : 1.05 + q * 0.38;
  }
  function common(id) {
    return id < n ? 1.22 * Math.min(0.55, (freq[id] - 99) / 73) : 0;
  }
  function han(cells) {
    // One state per possible final kanji. Preserve the original candidate on
    // exact ties, and avoid treating kanji numerals as generic compounds.
    let past = [{ id: n, sum: 0 }];
    for (const b of cells) {
      const top = b.choices[0],
        id = ids.get(top) ?? n;
      const cand = [{ id, c: top, value: common(id) }];
      if (
        b.scores?.length > 1 &&
        !b.mark &&
        id < n &&
        !/^[一二三四五六七八九十百千万]$/u.test(top)
      ) {
        const z = b.scores[0].score;
        for (const { id: other, score } of b.scores.slice(0, 24)) {
          if (other >= n || other === id) continue;
          const gap = z - score;
          const value = common(other) - 0.96 - gap * 0.55 - b.confidence * 1.05;
          if (value > -5.3) cand.push({ id: other, c: labels[other], value });
        }
      }
      for (const v of cand) {
        v.sum = -Infinity;
        for (const a of past) {
          const s = a.sum + v.value + 1.32 * pair(a.id, v.id);
          if (s > v.sum) {
            v.sum = s;
            v.back = a;
          }
        }
      }
      past = cand;
    }
    let best = past.reduce((a, b) => (a.sum >= b.sum ? a : b));
    const result = cells.slice();
    for (let i = cells.length - 1; i >= 0; i--, best = best.back)
      result[i] = promote(cells[i], best.c);
    return result;
  }
  function promote(cell, c) {
    if (cell.choices[0] === c) return cell;
    return { ...cell, choices: [c, ...cell.choices.filter((v) => v !== c)].slice(0, 5) };
  }
  function alphabet(b, side, vert) {
    const top = b.choices[0];
    const along = vert ? b.height : b.width,
      tall = vert ? b.width : b.height;
    const costs = new Map();
    function set(c, value) {
      if (!kana(c) || value >= (costs.get(c) ?? Infinity)) return;
      costs.set(c, value);
      const lil = small.get(c);
      if (lil)
        costs.set(
          lil,
          Math.min(
            costs.get(lil) ?? Infinity,
            value + (Math.max(along, tall) < side * 0.71 ? 0.07 : 0.3),
          ),
        );
    }
    set(top, 0);
    for (const c of variants.get(top) || []) set(c, kana(top) ? 0.44 : 0.26);
    if (b.scores && !b.mark && along > side * 0.33 && along > tall * 2) set('ー', 0.08);
    if (b.scores && Math.max(along, tall) < side * 0.66 && !b.mark) {
      for (const c of small.values()) set(c, 0.66);
    }
    if (b.scores?.length > 1) {
      const z = b.scores[0].score;
      for (const { id, score } of b.scores.slice(0, 28)) {
        const c = labels[id];
        const d = 0.18 + b.confidence * 0.38 + (z - score) * 0.13;
        set(c, d);
        if (d < 0.6) for (const alt of variants.get(c) || []) set(alt, d + 0.22);
      }
    }
    const anchor = kana(top);
    const miss =
      !b.scores || b.mark
        ? Infinity
        : (anchor ? 1.06 : 1.58) +
          0.65 * b.confidence +
          (kanji(top) ? 0.13 : 0) +
          (top === 'ー' ? 0.8 : 0);
    return { top, anchor, costs, miss };
  }
  function loan(cells, vertical) {
    if (!cells.some((b) => kana(b.choices[0]))) return cells;
    const sizes = cells.map((b) => (vertical ? b.width : b.height)).sort((a, b) => a - b);
    const side = sizes[Math.floor(sizes.length * 0.7)];
    const alphabetCost = cells.map((b) => alphabet(b, side, vertical));
    // Prefix scores allow adjacent words without counting a glyph twice. A
    // beam limits the number of live paths in the common-prefix dictionary.
    const best = [{ sum: 0 }];
    for (let i = 0; i < cells.length; i++) {
      if (!best[i + 1] || best[i + 1].sum <= best[i].sum)
        best[i + 1] = { sum: best[i].sum, from: i };
      if (!alphabetCost.slice(i, i + 3).some((a) => a.anchor)) continue;
      let beam = [{ node: root, cost: 0, skip: -1 }];
      let anchors = 0;
      for (let j = i; j < Math.min(i + 14, cells.length) && beam.length; j++) {
        const k = j - i + 1;
        const a = alphabetCost[j];
        if (a.anchor) anchors++;
        const next = [];
        // Ignore a lone tiny comma only on a path that consumes surrounding
        // katakana as one word. Keep it for all competing literal readings.
        const allowSkip =
          j > i && Math.max(cells[j].height, cells[j].width) < side * 0.4 && cells[j].mark === '、';
        for (const { node, cost, skip } of beam) {
          if (allowSkip && skip < 0) next.push({ node, cost: cost + 0.28, skip: j });
          for (const [c, child] of node.next) {
            const add =
              (a.costs.get(c) ?? a.miss) +
              (kanji(a.top) && (j === i || child.word) && cells[j].confidence > 0.4 ? 0.5 : 0);
            const s = cost + add;
            if (s > 1.66 + k * 0.34) continue;
            if (child.word && anchors >= 1 && child.word.length >= 3) {
              const n = child.word.length;
              const edges =
                Number(!!alphabetCost[i - 1]?.anchor) + Number(!!alphabetCost[j + 1]?.anchor);
              const reward = 0.76 * n - 1.88 + child.bonus * 0.125 - edges * 0.28;
              const score = best[i].sum + reward - s;
              if (score > (best[j + 1]?.sum ?? 0))
                best[j + 1] = { sum: score, from: i, word: child.word, skip };
            }
            if (child.next.size) next.push({ node: child, cost: s, skip });
          }
        }
        if (next.length > 64) next.sort((a, b) => a.cost - b.cost).length = 64;
        beam = next;
      }
    }
    const out = cells.slice();
    for (let i = out.length; i > 0; ) {
      const { from, word, skip } = best[i];
      if (word)
        for (let j = from, u = 0; j < i; j++)
          out[j] = skip === j ? null : promote(cells[j], word[u++]);
      i = from;
    }
    return out.filter(Boolean);
  }
  const decode = (cells, vertical) => (cells.length < 2 ? cells : loan(han(cells), vertical));
  decode.loans = function (add) {
    function visit(node) {
      if (node.word) add(node.word, 2 + node.bonus);
      for (const child of node.next.values()) visit(child);
    }
    visit(root);
  };
  decode.pair = (a, b) => pair(ids.get(a), ids.get(b));
  return decode;
}
