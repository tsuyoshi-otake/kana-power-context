// Use integer yen only. Unknown costs and malformed separators must never
// be silently coerced to zero or interpreted as valid amounts.
function yen(raw) {
  const s = raw
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .replace(/^[¥￥]/, '')
    .replace(/円$/, '');
  if (!/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(s)) return null;
  const number = Number(s.replaceAll(',', ''));
  return Number.isSafeInteger(number) ? number : null;
}

export function checkAmounts(blocks) {
  const results = [];
  for (const block of blocks) {
    if (block.kind !== 'table') continue;
    let indices,
      subtotal,
      tax,
      detail = [],
      label = 0;
    const compare = (name, actual, calc) => {
      const valid = Number.isSafeInteger(calc) && actual !== null;
      results.push({ name, ok: valid && actual === calc, expected: valid ? calc : null });
    };
    for (const row of block.rows) {
      const fields = row.map((c) => c.text.normalize('NFKC').replace(/\s/g, ''));
      const cols = ['単価', '数量', '金額'].map((name) => fields.indexOf(name));
      if (cols.every((i) => i >= 0)) {
        indices = cols;
        detail = [];
        subtotal = tax = undefined;
        continue;
      }
      if (!indices) continue;
      if (row.length > Math.max(...indices)) {
        const [unit, count, amount] = indices.map((i) => yen(fields[i]));
        compare('明細' + ++label, amount, unit === null || count === null ? null : unit * count);
        detail.push(amount);
      } else if (row.length === 2) {
        const [name, price] = fields;
        if (name === '小計') {
          subtotal = yen(price);
          if (detail.length)
            compare('小計', subtotal, detail.includes(null) ? null : detail.reduce((a, b) => a + b, 0));
        } else if (/^消費税/.test(name)) tax = yen(price);
        else if (/^合計/.test(name) && subtotal !== undefined && tax !== undefined)
          compare('税込合計', yen(price), subtotal === null || tax === null ? null : subtotal + tax);
      }
    }
  }
  return results;
}

// Locate short rows against the widest row. Keep totals in the amount
// column and leave space for cells that began in an earlier row.
export function alignRows(block) {
  const width = Math.max(...block.rows.map((r) => r.length));
  const layout = block.rows.find((r) => r.length === width);
  return block.rows.map((row) => {
    const simple = () => row.map((cell) => ({ cell, span: 1 }));
    if (block.kind !== 'table' || row.length === width) return simple();
    const result = [];
    let col = 0;
    for (const cell of row) {
      const matches = [];
      for (const [i, ref] of layout.entries()) {
        const center = ref.x + ref.width / 2;
        if (center >= cell.x - 2 && center <= cell.x + cell.width + 2) matches.push(i);
      }
      if (!matches.length || matches[0] < col) return simple();
      if (matches[0] > col) result.push({ span: matches[0] - col });
      result.push({ cell, span: matches.length });
      col = matches.at(-1) + 1;
    }
    if (col < width) result.push({ span: width - col });
    return result;
  });
}

export function exportText(blocks, csv = false) {
  function quote(value) {
    const clean = value.replace(/[\r\n\t]/g, ' ');
    const safe = /^\s*[=+@-]/.test(clean.normalize('NFKC')) ? "'" + clean : clean;
    return csv ? '"' + safe.replaceAll('"', '""') + '"' : safe;
  }
  return blocks
    .flatMap((block) =>
      alignRows(block).map((row) =>
        row
          .flatMap(({ cell, span }) =>
            Array.from({ length: span }, (_, i) => quote(!i && cell ? cell.text : '')),
          )
          .join(csv ? ',' : '\t'),
      ),
    )
    .join(csv ? '\r\n' : '\n');
}
