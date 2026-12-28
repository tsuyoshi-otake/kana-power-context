import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPenCell, businessReading } from '../ocr/pen-cell.js';

function cell(width, height) {
  const ink = new Uint8Array(width * height);
  function stroke(x, y, dx, dy) {
    for (let j = y; j < y + dy; j++) ink.fill(255, j * width + x, j * width + x + dx);
  }
  return {
    ink,
    stroke,
    read: (reader) => readPenCell(ink, width, height, { x: 0, y: 0, width, height }, reader),
  };
}
function fake(ch) {
  return {
    choices: ['字', ch],
    scores: [
      { ch: '字', score: 5 },
      { ch, score: 4 },
    ],
  };
}

test('detached dakuten, small kana and a vowel mark belong to a single narrow cell', () => {
  const { ink, stroke, read } = cell(49, 20);
  stroke(0, 5, 8, 1);
  stroke(4, 3, 1, 17);
  stroke(9, 1, 1, 3);
  stroke(12, 0, 1, 3);
  stroke(16, 12, 7, 1);
  stroke(19, 9, 1, 10);
  stroke(28, 10, 10, 1);
  stroke(41, 4, 1, 16);
  stroke(41, 10, 8, 1);
  const source = ink.slice();
  let calls = 0;
  const text = read((page, line) => {
    calls++;
    assert.equal(page.count, 4);
    assert.equal(page.cellScores, true);
    assert.equal(line[2].mark, 'ー');
    return [...'シユート'].map(fake);
  });
  assert.equal(text, 'ジュート');
  assert.equal(calls, 1);
  assert.deepEqual(ink, source);
});

test('a short cell keeps the general Japanese reader and its context ranking', () => {
  const { stroke, read } = cell(19, 20);
  stroke(9, 0, 1, 20);
  stroke(0, 9, 19, 1);
  assert.equal(
    read((page, line) => line.map(() => fake('ソ'))),
    '字',
  );
});

test('empty cells and oversized input do not invoke the recognizer', () => {
  const { stroke, read } = cell(900, 15);
  const fail = () => assert.fail('unexpected inference');
  assert.equal(read(fail), '');
  for (let i = 0; i < 900; i += 2) stroke(i, 1, 1, 12);
  assert.equal(read(fail), '');
});

test('isolated katakana candidates in a sparse line do not force the script', () => {
  const { stroke, read } = cell(36, 19);
  for (const x of [0, 12, 24]) {
    stroke(x, 0, 9, 1);
    stroke(x, 0, 1, 19);
  }
  const text = read((page, line) => {
    assert.equal(line.length, 3);
    return ['は', 'ひ', 'ふ'].map((ch, i) => ({
      choices: [ch],
      scores: [
        { ch, score: 5 },
        { ch: i === 0 ? 'ハ' : 'へ', score: 2 },
      ],
    }));
  });
  assert.equal(text, 'はひふ');
});

test('a business suffix needs visual evidence and an appropriate field heading', () => {
  const letters = [
    { choices: ['丸'] },
    { choices: ['銀'], scores: [{ ch: '銀', score: 4 }] },
    {
      choices: ['衍'],
      scores: [
        { ch: '衍', score: 1 },
        { ch: '行', score: 0.7 },
      ],
    },
  ];
  assert.equal(businessReading(letters, '備考'), '丸銀衍');
  assert.equal(businessReading(letters, '銀行名'), '丸銀行');
  letters[2].scores[1].score = -4;
  assert.equal(businessReading(letters, '銀行名'), '丸銀衍');
  letters[2].scores.pop();
  assert.equal(businessReading(letters, '銀行名'), '丸銀衍');
});
