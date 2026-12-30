// Repair mathematical notation and Latin text using optical candidates only.
// A normalized character is a lookup key. The output always retains the actual
// form (including full-width characters) found in the candidate list.
const symbol = (c) => c.normalize('NFKC');
const idContext =
  /(?:ロット|管理番号|型番|品番|番号|口座|価格|金額|コード|型式|型名|認証|ID|SKU|No|[@#¥$:/_])[:.=-]*$/i;
const suffixes =
  'doc docx dot dotx xls xlsx xlsm xlt ppt pptx pps ods odt odp pdf txt rtf csv tsv xml html htm json md yaml yml sql bak log js css ts jsx tsx py tar gz zip rar png gif jpg jpeg bmp tif tiff svg wav mp3 mp4 avi mov mkv m4a webp'.split(
    ' ',
  );
// Avoid changing labelled identifiers, values and product numbers. The
// English score comes from the same fold-specific counts as normal decoding.
function latinWord(word, run, counts) {
  if (
    !counts ||
    word.length < 4 ||
    word.length > 22 ||
    !/^[A-Za-z]+$/.test(word) ||
    counts.has(word)
  )
    return;
  if (/^[A-Z]+$/.test(word) && word.length < 5) return;
  function merit(s) {
    let v = 0;
    for (let i = 0; i < s.length; i++) {
      for (let n = Math.min(i + 1, 6); n >= 2; n--) {
        const f = counts.get(s.slice(i + 1 - n, i + 1));
        if (!f) continue;
        v += (n - 1) ** 1.6 + 0.42 * Math.log(f);
        break;
      }
    }
    return v;
  }
  let best,
    gain = 0,
    second = 0;
  const old = merit(word);
  for (let i = 0; i < word.length; i++) {
    const q = run[i];
    for (const [rank, c] of q.candidates.slice(0, 5).entries()) {
      const v = symbol(c);
      if (!rank || v === word[i] || !/^[A-Za-z]$/.test(v)) continue;
      const alt = word.slice(0, i) + v + word.slice(i + 1);
      const local = alt.slice(Math.max(0, i - 3), i + 4);
      let span = 0;
      for (let j = 0; j + 4 <= local.length; j++) if (counts.has(local.slice(j, j + 4))) span++;
      if (!span) continue;
      const diff = merit(alt) - old - 1.1 * rank - 4 * q.confidence;
      if (diff > gain) {
        second = gain;
        gain = diff;
        best = alt;
      } else if (diff > second) second = diff;
    }
  }
  if (gain > 4 && gain - second > 2) return best;
}

// Match complete element symbols, allowing a lower-case second letter and
// uppercase O in place of zero. Reject an ambiguous decomposition. Require
// chemical context AND a trailing stoichiometric subscript.
const elements = new Set(
  'H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og'.split(
    ' ',
  ),
);
function formula(raw, run) {
  const viable = [];
  const stem = raw.slice(0, -1).replace(/0/g, 'O');
  function scan(i, text, cost) {
    if (cost > 3) return;
    if (i === stem.length) {
      viable.push({ text, cost });
      return;
    }
    for (let width = 1; width <= 2 && i + width <= stem.length; width++) {
      const t = stem[i] + (width === 2 ? stem[i + 1].toLowerCase() : '');
      if (!elements.has(t)) continue;
      const end = i + width - 1;
      if (!run[end].candidates.slice(0, 5).some((c) => symbol(c) === t.at(-1))) continue;
      scan(i + width, text + t, cost + (width === 2 ? 0 : 1));
    }
  }
  scan(0, '', 0);
  viable.sort((a, b) => a.cost - b.cost);
  if (
    viable.length &&
    viable[0].cost < (viable[1]?.cost ?? Infinity) &&
    viable[0].text.endsWith('O')
  )
    return viable[0].text + raw.at(-1);
}
function repair(row, counts, context, previous) {
  const cells = row.characters;
  const s = cells.map((q) => symbol(q.text)).join('');
  if (
    /ロット|管理番号|型番|品番|口座|価格|金額|型式|型名|認証|暗証|製造番号|注文番号|伝票番号|ID[:=#]|SKU|[¥$]|\d円/i.test(
      s,
    )
  )
    return row;
  if (
    cells.map((q) => q.text).join('') !== row.text ||
    s.length !== cells.length ||
    cells.some((c) => symbol(c.text).length !== 1)
  )
    return row;
  let changed;
  function choose(i, word) {
    if (!word || i < 0 || i + word.length > s.length) return;
    if (idContext.test(s.slice(Math.max(0, i - 10), i))) return;
    const edits = [];
    for (let j = 0; j < word.length; j++) {
      if (s[i + j] === word[j]) continue;
      const q = cells[i + j];
      if (/\d/.test(s[i + j]) && q.confidence >= 0.9) return;
      const text = q.candidates.slice(0, 5).find((c) => symbol(c) === word[j]);
      if (!text || (changed && changed[i + j] !== q)) return;
      edits.push([
        i + j,
        { ...q, text, candidates: [text, ...q.candidates.filter((c) => c !== text)].slice(0, 5) },
      ]);
    }
    if (!edits.length) return;
    changed ??= cells.slice();
    for (const [idx, q] of edits) changed[idx] = q;
  }
  // Require four valid octets and network context. Never change the octets.
  for (const { 0: address, index: i } of s.matchAll(
    /(?<![.\d,])\d{1,3}(?:[.,、]\d{1,3}){3}(?![.\d,])/g,
  )) {
    const left = s.slice(Math.max(0, i - 12), i);
    if (!/(?:IP|DNS|マスク|ゲートウェイ|アドレス)/i.test(left)) continue;
    const parts = address.split(/[.,、]/);
    if (!idContext.test(left) && parts.every((p) => +p <= 255 && !/^0\d/.test(p)))
      choose(i, parts.join('.'));
  }
  // Common file extensions. Require a plausible name and an exact
  // case-insensitive match after a small set of visual confusions.
  for (const m of s.matchAll(/([A-Za-z0-9_-]{3,})([.,、])([A-Za-z01×]{2,4})(?![A-Za-z0-9])/g)) {
    const left = s.slice(Math.max(0, m.index - 8), m.index);
    if (idContext.test(left) || !/[A-Za-z]/.test(m[1])) continue;
    const ext = m[3].toLowerCase().replace(/×/g, 'x').replace(/1/g, 'l').replace(/0/g, 'o');
    if (!suffixes.includes(ext) || (m[2] === '.' && /^[a-zA-Z]+$/.test(m[3]))) continue;
    if (m[2] !== '.' && !/[×01]/.test(m[3]) && !/ファイル|保存|添付|形式/.test(s)) continue;
    choose(m.index + m[1].length, '.' + ext);
  }
  for (const m of s.matchAll(/[A-Za-z]+/g)) {
    const i = m.index,
      word = m[0],
      end = i + word.length;
    const left = s.slice(Math.max(0, i - 10), i);
    if (idContext.test(left) || /[0-9_-]$/.test(left) || /^[0-9_@.-]/.test(s.slice(end))) continue;
    choose(i, latinWord(word, cells.slice(i, end), counts));
  }

  // Upper-case initialisms preceding a biomedical suffix, even across
  // line breaks. Leave general mixed-case words alone.
  for (const m of s.matchAll(/(?<![a-zA-Z0-9])([A-Z][a-z]{2,4})(?![a-zA-Z0-9])/g)) {
    if (
      !idContext.test(s.slice(Math.max(0, m.index - 8), m.index)) &&
      /^(阻害|受容体|抗体|抗原|欠損|陽性|陰性|症候群|濃度|活性)/.test(
        context.slice(m.index + m[0].length),
      )
    )
      choose(m.index, m[0].toUpperCase());
  }
  if (/電池|電極|負極|正極|酸化物|酸化|化学式|化合物|分子式|結晶/.test(previous + context)) {
    for (const m of s.matchAll(/(?<![a-zA-Z0-9])([A-Z][A-Z0]{1,6}0[1-9])(?![a-zA-Z0-9])/g)) {
      if (!idContext.test(s.slice(Math.max(0, m.index - 8), m.index)))
        choose(m.index, formula(m[0], cells.slice(m.index)));
    }
  }
  // Algebraic fractions with two consecutive variables: a/(a+b).
  // Require both occurrences of the numerator and a candidate for the
  // closing parenthesis. A repeated denominator must agree in case.
  for (const m of s.matchAll(/\(([a-zA-Z0-9])\/\(([a-z])([t十+])([a-z])([)Il1])/g)) {
    if (
      !s.includes('=') ||
      m[1].toLowerCase() !== m[2] ||
      (!['t', '十'].includes(m[3]) && !['l', '1', 'I'].includes(m[5])) ||
      m[2].charCodeAt(0) + 1 !== m[4].charCodeAt(0)
    )
      continue;
    choose(m.index + 1, m[2] + '/(' + m[2] + '+' + m[4] + ')');
  }
  // Consecutive lower-case assignments must be supported by a nearby sum.
  for (const m of s.matchAll(/\(([A-Zα-ω])=\d+(?:\.\d+)?[,、]([b-z])=\d+(?:\.\d+)?\)/g)) {
    const next = String.fromCharCode(m[2].charCodeAt(0) - 1);
    if (
      (m[1].toLowerCase() === next || m[1] >= 'α') &&
      ['t', '+', '十'].some((op) => (previous + context).includes('(' + next + op + m[2]))
    )
      choose(m.index + 1, next);
  }
  // In O(X log y), keep graph variable names consistent if the page
  // refers to algorithms or graphs. Mixed-case variables can be valid.
  if (/グラフ|頂点|アルゴリズム|計算量|辺数/.test(context + previous))
    for (const m of s.matchAll(/O\([A-Z](?:log|ln)[a-z]\)/g))
      choose(m.index + m[0].length - 2, m[0].at(-2).toUpperCase());

  // A single leading digit before an all-caps optical acronym can
  // represent a capital I. Only allow this in spectroscopic notation.
  for (const m of s.matchAll(/(?<![0-9A-Za-z])1([A-Z]{1,3})(?=スペクトル|吸収|分光|発光)/g))
    choose(m.index, 'I');

  // A p-prefix denotes the negative logarithm of an equilibrium
  // constant. Match a pair of acid/base subscripts as a unit.
  if (/酸|塩基|解離|平衡|定数/.test(context + previous)) {
    for (const m of s.matchAll(/(?<![A-Za-z0-9])([Kk][a-z])\/([Kk][a-z])(?![A-Za-z0-9])/g)) {
      if ((m[1] === 'Ka' && m[2].startsWith('k')) || (m[2] === 'Kb' && m[1].startsWith('k')))
        choose(m.index, 'Ka/Kb');
    }
    for (const m of s.matchAll(/(?<![A-Za-z])p[lkI]([abw])(?![a-zA-Z])/g)) choose(m.index + 1, 'K');
  }
  // Greek lambda at a wavelength or next to an equality. Guard against
  // ordinary Japanese 入, especially in compounds and prices.
  for (const m of s.matchAll(/入/g)) {
    const i = m.index;
    const before = s.slice(Math.max(0, i - 10), i),
      after = s.slice(i + 1, i + 14);
    if (
      (/波長$/.test(before) && /^.?\d/.test(after)) ||
      /^=\d+(?:\.\d+)?[nμp]m/.test(after) ||
      (/[=≈][A-Za-z0-9]{1,2}$/.test(before) && /^[でとな、。]|^$/.test(after) && /[θπΔλ波]/.test(s))
    )
      choose(i, 'λ');
  }
  // Physical variables associated with measured quantities.
  for (const m of s.matchAll(
    /(?<![A-Za-z\d])([A-Za-z])=(\d+(?:\.\d+)?)(kg|mg|μg|mL|GHz|MHz|kHz)(?![a-zA-Z])/g,
  )) {
    if (idContext.test(s.slice(Math.max(0, m.index - 8), m.index))) continue;
    const expected = /g$/.test(m[3]) ? 'm' : /Hz$/.test(m[3]) ? 'f' : 'V';
    if (
      (m[1] === 'n' && expected === 'm') ||
      (m[1] === 'v' && expected === 'V') ||
      (m[1] === 'F' && expected === 'f')
    )
      choose(m.index, expected);
  }

  for (const m of s.matchAll(/(?:^|[=+*/-])[A-Za-z]?([A-Za-z0-9]{3})(?=[(+\-θπω])/g)) {
    for (const f of ['sin', 'cos', 'tan', 'log', 'exp', 'cot', 'sec', 'min', 'max']) {
      if ([...m[1]].filter((c, j) => c !== f[j]).length === 1) choose(m.index + m[0].length - 3, f);
    }
  }
  // For one unmatched bracket, try its partner at the edge of a
  // contiguous expression. Ignore ambiguous multi-line passages.
  for (const [open, close] of [
    ['「', '」'],
    ['『', '』'],
    ['(', ')'],
    ['[', ']'],
  ]) {
    const a = s.indexOf(open),
      b = s.indexOf(close);
    if (a >= 0 && b < 0 && a === s.lastIndexOf(open)) {
      const tail = s.slice(a + 1).match(/^[a-zA-Z0-9+\-*/=,.、]{2,17}(?=[^a-zA-Z0-9]|$)/)?.[0];
      if (tail && /[a-zA-Z]/.test(tail) && /[IlJ1]$/.test(tail)) choose(a + tail.length, close);
    }
    if (b >= 0 && a < 0 && b === s.lastIndexOf(close)) {
      const hits = [];
      for (let j = b - 2; j >= Math.max(0, b - 14); j--) {
        if (/[。！？]/.test(s[j])) break;
        if (
          cells[j].candidates.slice(0, 5).some((c) => symbol(c) === open) &&
          (/^[「『]$/.test(open)
            ? /[日口目ロ「『]/.test(s[j])
            : /[し(くトL]/.test(s[j]) && /^[^,、]+[,、]./.test(s.slice(j + 1, b)))
        )
          hits.push(j);
      }
      if (hits.length === 1) choose(hits[0], open);
    }
  }
  if (!changed) return row;
  return { ...row, characters: changed, text: changed.map((q) => q.text).join('') };
}

export function restoreNotation(page, revise) {
  if (page.vertical || !page.text || page.text.length > 1800) return page;
  const lines = page.lines.map((row, i) =>
    repair(
      row,
      revise?.counts,
      symbol(row.text + (page.lines[i + 1]?.text || '')),
      page.lines[i - 1]?.text ?? '',
    ),
  );
  if (lines.every((row, i) => row === page.lines[i])) return page;
  return { ...page, lines, text: lines.map((row) => row.text).join('\n') };
}
