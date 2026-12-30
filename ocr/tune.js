const n = (c) => c.normalize('NFKC');
const sensitive =
  /(?:型番|品番|番号|口座|識別|ロット|型式|金額|注文|暗証|コード|ID|SKU|No|[@#:/_])[:.= -]*$/i;
const atoms = new Set(
  'H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U'.split(
    ' ',
  ),
);
export function tune(page, { direct } = {}) {
  if (!page.text || page.text.length > 1700) return page;
  const cs = page.lines.flatMap((l) => l.characters);
  const s = cs.map((c) => n(c.text)).join(''),
    other = n(direct?.text || '').replace(/\n/g, '');
  if (s.length !== cs.length) return page;
  const changes = new Map();
  function change(i, t, alias) {
    if (i < 0 || i + t.length > s.length || sensitive.test(s.slice(0, i))) return;
    const edits = [];
    for (let j = 0; j < t.length; j++) {
      if (s[i + j] === t[j]) continue;
      const c = cs[i + j],
        q = c.candidates.find((x) => n(x) === t[j]);
      if ((!q && !alias) || changes.has(c)) return;
      edits.push([c, q || t[j]]);
    }
    for (const [c, q] of edits) changes.set(c, q);
  }
  // Use the other integer groupings on the sheet to disambiguate a stop
  // in a count. Never modify a digit, a decimal measurement or an ID.
  if (/\d,\d{3}(?:円|件|字|回|語|枚|個|人)/.test(s) || /¥\d+,\d{3}(?!\d)/.test(s)) {
    for (const m of s.matchAll(/(?<![.\d])([1-9]\d{0,2})\.(?=\d{3}(?:円|件|字|回|語|枚|個|人))/g))
      change(m.index + m[1].length, ',');
    for (const m of s.matchAll(/[半羊￥Y](?=\d{1,3},\d{3}(?!\d))/g))
      if (s.includes('¥')) change(m.index, '¥');
  }
  // Reading an explicit count unit from a noun which specifies that unit.
  for (const m of s.matchAll(
    /([字語件枚人頁])数(?:の)?(?:上限|下限|制限|合計)?[は:が=]?\d[\d,.]*[回字語件枚人頁]/g,
  )) {
    const i = m.index + m[0].length - 1;
    if (n(cs[i].plain) === m[1]) change(i, m[1]);
  }
  // Ambiguous O / 0 in an oxide. Require two complete element symbols,
  // a final oxygen with stoichiometric index and a chemical domain cue.
  if (/酸化|電極|反応式|正極|負極|合成|結晶|触媒|化合物/.test(s))
    for (const m of s.matchAll(
      /(?<![A-Za-z0-9])([A-Z])([a-zA-Z])([A-Z])([oO0])[O0](?=[2-9](?![A-Za-z0-9]))/g,
    )) {
      const a = m[1] + m[2].toLowerCase(),
        b = m[3] + 'o';
      if (atoms.has(a) && atoms.has(b) && !atoms.has(m[1])) change(m.index, a + b + 'O');
    }
  // Recognise a colour marker from a cross-hatched glyph followed by
  // the complete hex token. No change to the value or to a generic ID.
  for (const m of s.matchAll(/井(?=[0-9a-fA-F]{6}(?![A-Za-z0-9]))/g))
    if (/配色|カラー|色指定|色コード|RGB/.test(s)) change(m.index, '#', true);
  // Consider a comma in an enumerated list only with a consistent
  // narrow, tall mark and repeated quantity-counter delimiters.
  if (!page.vertical && !/[。・;；¥円]/.test(s)) {
    const list = [
      ...s.matchAll(/\d(?:kg|ml|g|mL|L|個|本|箱|袋|枚|束|冊|缶|丁|台|皿|杯|組|匹|尾|巻)、/g),
    ].map((m) => m.index + m[0].length - 1);
    if (
      list.length >= 5 &&
      list.filter((i) => {
        const b = cs[i].box;
        return b.height >= 1.8 * b.width;
      }).length >=
        0.8 * list.length
    ) {
      for (const i of list) change(i, ',');
    }
  }
  // Physical quantities. Distinguish aliases only inside a unit expression.
  for (const m of s.matchAll(/\dW\/[cn][kK](?![a-zA-Z])/g)) {
    const i = m.index + 3;
    if (cs[i].plain === 'm' && /熱伝導|熱抵抗|熱流/.test(s)) change(i - 3, m[0].slice(0, 3) + 'm');
  }
  for (const m of s.matchAll(/\d[μmknp][2QO]c?m(?![a-zA-Z])/g)) {
    if (/抵抗|導電|導体|インピーダンス/.test(s) && cs[m.index + 2].plain === 'Q')
      change(m.index + 2, 'Ω', true);
  }
  for (const m of s.matchAll(/(?<![a-zA-Z0-9])[A-Za-z]=(\w{1,3})0[2-9](?![a-zA-Z0-9])/g)) {
    const i = m.index + 2 + m[1].length;
    if (cs[i].confidence > 0.75) continue;
    for (const v of cs[i].candidates.slice(1))
      if (/^[a-z]$/.test(v) && other.includes(m[0].slice(0, -2) + v + m[0].at(-1))) change(i, v);
  }
  // A variable that occurs in both an equation and a formal declaration.
  for (const m of s.matchAll(/(?:[=(/×+−-])([A-Z][a-z])(?=[/×+−=)-])/g)) {
    const i = m.index + 2,
      t = cs[i].plain;
    if (/^[a-z]$/.test(t) && s.includes(m[1][0] + t) && !s.slice(m.index + 3).includes(m[1]))
      change(i, t);
  }
  // Distinguish an operator from a lower-case t in a two-variable sum.
  for (const m of s.matchAll(/\(([a-z])t([a-z])\)/g)) {
    if (s.includes(m[1] + '=') && s.includes(m[2] + '=')) change(m.index + 2, '+');
  }
  // A Latin symbol following a Japanese label. The original optical
  // decision must favour an uppercase letter before changing the case.
  for (const m of s.matchAll(/(?<![A-Za-z])[A-Z][a-z]{2,8}([a-z])(?=\d|[をのがはでに])/g)) {
    const i = m.index + m[0].length - 1,
      t = cs[i].plain;
    if (
      /^[A-Z]$/.test(t) &&
      cs[i].confidence < 0.7 &&
      (t === s[i].toUpperCase() || /\d/.test(s[i + 1]))
    )
      change(i, t);
  }
  for (const m of s.matchAll(/(?:[一-龯々]|[ァ-ヶー]{2})[×メ](?=[のをがはでに])/g)) {
    if (/(?:試料|検体|物質|薬|試験|実験|反応|濃度)/.test(s)) change(m.index + m[0].length - 1, 'X');
  }
  if (!changes.size) return page;
  const lines = page.lines.map((l) => {
    const characters = l.characters.map((c) => {
      const t = changes.get(c);
      return !t
        ? c
        : {
            ...c,
            text: t,
            candidates: [t, ...c.candidates.filter((x) => x !== t)].slice(0, 5),
            confidence: Math.min(0.65, c.confidence),
          };
    });
    return { ...l, characters, text: characters.map((c) => c.text).join('') };
  });
  return { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
