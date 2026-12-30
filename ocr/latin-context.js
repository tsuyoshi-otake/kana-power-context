// Reconcile visually identical Latin letters and digits only within a line.
// Never introduce a symbol that is absent from the optical candidates.
function refineLine(line) {
  const cells = line.characters;
  const source = cells
    .map(({ text }) => {
      const value = text.normalize('NFKC');
      return value.length === 1 ? value : ' ';
    })
    .join('');
  let changed;
  function replace(changes) {
    const resolved = [];
    for (const [index, expected] of changes) {
      const cell = cells[index];
      if (cell.text.normalize('NFKC') === expected) continue;
      const choice = cell.candidates.slice(1, 4).find((c) => c.normalize('NFKC') === expected);
      if (!choice) return;
      resolved.push([index, choice]);
    }
    for (const [index, text] of resolved) {
      changed ??= cells.slice();
      const cell = cells[index];
      changed[index] = {
        ...cell,
        text,
        candidates: [text, ...cell.candidates.filter((c) => c !== text)].slice(0, 5),
      };
    }
  }
  // A numbered section or class can be labelled in Roman numerals.
  // Require an explicit label, a valid ascending range, and evidence for
  // V or X. In free text, '1V' can just as easily be a voltage.
  const roman = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  for (const match of source.matchAll(
    /(第|分類|複合体|区分|段階|クラス|タイプ|ステージ|章|節|級|型|群|相|表|図)([IVX1]{1,4})[〜~]([IVX1]{1,4})(?![A-Za-z0-9])/g,
  )) {
    const [, label, a, b] = match;
    if (!/[VX]/.test(a + b) || !/1/.test(a + b)) continue;
    const lower = roman.indexOf(a.replace(/1/g, 'I'));
    const upper = roman.indexOf(b.replace(/1/g, 'I'));
    if (lower < 1 || upper <= lower) continue;
    const at = match.index + label.length;
    const edits = [];
    for (let j = 0; j < a.length + b.length + 1; j++)
      if (source[at + j] === '1') edits.push([at + j, 'I']);
    replace(edits);
  }
  for (const { 0: word, index } of source.matchAll(/[A-Za-z0-9]+/g)) {
    if (word.length < 4 || word.length > 24 || !/[01oOlI]/.test(word)) continue;
    const left = source.slice(Math.max(0, index - 12), index);
    const right = source.slice(index + word.length, index + word.length + 10);
    // Preserve file names, identifiers, hyphenated part numbers and hex values.
    if (
      /([_#@:/+.-]|型番|品番|番号|口座|コード|型式|型名|ID|SKU|No)[\s:：]*$/i.test(left) ||
      /^[_@:/+.-]/.test(right) ||
      (/^[0-9a-f]+$/i.test(word) && word.length >= 6)
    )
      continue;

    // A single outlier surrounded by digits inside a measured quantity.
    if (
      /^\d+[oOlI]\d+$/.test(word) &&
      (/[¥￥$]$/.test(left) || /^(?:円|年|個|枚|件|人|時間|分|秒|回|%)/.test(right))
    ) {
      const j = word.search(/[oOlI]/);
      replace([[index + j, /[oO]/.test(word[j]) ? '0' : '1']]);
      continue;
    }

    // Inside an equation, require the entire operator to be recognizable.
    // This keeps ordinary quantities such as 10g and 10GHz unchanged.
    if (/[(=]$/.test(left) && /^\)/.test(right) && /^[A-Za-z]+[01a-z]+[A-Za-z]+$/.test(word)) {
      const match = /^([A-Za-z]+)(10g|1og|l0g|c0s|s1n|1im)([A-Za-z]+)$/.exec(word);
      if (match) {
        const [_, before, op] = match;
        const target = op === 's1n' ? 'sin' : op.replace(/0/g, 'o').replace(/1/g, 'l');
        replace(Array.from(target, (ch, j) => [index + before.length + j, ch]));
        continue;
      }
    }
    if (word.length < 5 || !/^[A-Za-z]+[01][A-Za-z]+$/.test(word)) continue;
    const j = word.search(/[01]/);
    const upper = /^[A-Z0-1]+$/.test(word);
    const lower = /^[A-Z]?[a-z0-1]+$/.test(word);
    const titlePart = /[A-Z]0[a-z]/.test(word) && /^[A-Z]+0[a-z]+$/.test(word);
    if (!upper && !lower && !titlePart) continue;
    if (word[j] === '1' && !upper) continue; // lowercase i vs l remains ambiguous
    replace([[index + j, word[j] === '1' ? 'I' : upper ? 'O' : 'o']]);
  }
  if (!changed) return line;
  return { ...line, text: changed.map((c) => c.text).join(''), characters: changed };
}

export function refineLatin(page) {
  const lines = page.lines.map(refineLine);
  return lines.every((l, i) => l === page.lines[i])
    ? page
    : { ...page, lines, text: lines.map((l) => l.text).join('\n') };
}
