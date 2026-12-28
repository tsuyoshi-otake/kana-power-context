import test from 'node:test';
import assert from 'node:assert/strict';
import { checkAmounts, exportText } from '../ocr/amounts.js';

const table = (...rows) => [{ kind: 'table', rows: rows.map((row) => row.map((text) => ({ text }))) }];
test('verifies reordered yen columns, edited rows, subtotal and gross total', () => {
  const blocks = table(
    ['数量', '単価', '金額'],
    ['４', '￥３００', '1,200円'],
    ['1', '500', '500'],
    ['小計', '1,700'],
    ['消費税', '170'],
    ['合計', '1,870'],
  );
  const checks = () => checkAmounts(blocks).map((x) => x.ok);
  assert.deepEqual(checks(), [true, true, true, true]);
  blocks[0].rows[1][2].text = '1,201';
  assert.deepEqual(checks(), [false, true, false, true]);
  blocks[0].rows.at(-1)[1].text = '1,800';
  assert.deepEqual(checks(), [false, true, false, false]);
  assert.equal(checkAmounts(blocks).at(-1).expected, 1870);
});
test('unreadable amounts are never accepted as zero or rounded to a safe integer', () => {
  for (const x of ['', '0,00', '-1', '2.42', '1O', '9999999999999999999']) {
    const [result] = checkAmounts(table(['単価', '金額', '数量'], [x, '0', '0']));
    assert.equal(result.ok, false);
    assert.equal(result.expected, null);
  }
  assert.deepEqual(checkAmounts(table(['金額', '説明'], ['100', '備考'])), []);
});
test('preserves leading zeros and escapes spreadsheet formulas and quotes', () => {
  const blocks = table(['0012', ' A"4', '=@a'], ['a\tb', '  -3', '1,200']);
  assert.equal(exportText(blocks), "0012\t A\"4\t'=@a\na b\t'  -3\t1,200");
  assert.equal(exportText(blocks, true), '"0012"," A""4","\'=@a"\r\n"a b","\'  -3","1,200"');
});
test('merged totals remain aligned with their numeric column in both exports', () => {
  const cell = (text, x, width = 40) => ({ text, x, width });
  const blocks = [
    {
      kind: 'table',
      rows: [
        [cell('商品', 0), cell('数量', 40), cell('単価', 80), cell('金額', 120)],
        [cell('小計', 40, 80), cell('800', 120)],
      ],
    },
  ];
  assert.equal(exportText(blocks).split('\n').at(-1), '\t小計\t\t800');
  assert.equal(exportText(blocks, true).split('\n').at(-1), '"","小計","","800"');
});
test('unreadable tax prevents a successful gross total check', () => {
  const blocks = table(
    ['単価', '数量', '金額'],
    ['12', '1', '12'],
    ['小計', '12'],
    ['消費税', '□'],
    ['合計', '12'],
  );
  assert.equal(checkAmounts(blocks).at(-1).ok, false);
});
