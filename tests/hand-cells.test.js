import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handCells } from '../ocr/hand-cells.js';
import { readHandLine } from '../ocr/hand-variants.js';

function sample(vertical = false) {
  const w = vertical ? 36 : 90;
  const h = vertical ? 90 : 36;
  const ink = new Uint8Array(w * h);
  function stroke(left, top, width, height) {
    for (let y = top; y < top + height; y++) {
      for (let x = left; x < left + width; x++) ink[vertical ? x * w + y : y * w + x] = 255;
    }
  }
  function frame(x, y, dx, dy) {
    stroke(x, y, dx, 1);
    stroke(x, y + dy - 1, dx, 1);
    stroke(x, y, 1, dy);
    stroke(x + dx - 1, y, 1, dy);
  }
  return { line: { ink, w, h, vertical }, stroke, frame };
}

test('blank crops do not invoke the recognizer', () => {
  const { line } = sample();
  assert.deepEqual(handCells(line), []);
  assert.deepEqual(
    readHandLine(line, () => assert.fail()),
    [],
  );
});

test('keep disconnected radicals together, apart from the next character', () => {
  const { line, frame } = sample();
  frame(3, 8, 7, 17);
  frame(12, 7, 11, 21);
  frame(32, 9, 18, 19);
  const source = line.ink.slice();
  assert.deepEqual(handCells(line), [
    { x: 3, y: 7, width: 20, height: 21 },
    { x: 32, y: 9, width: 18, height: 19 },
  ]);
  assert.deepEqual(line.ink, source);
});

test('a thin bridge between two characters can still be cut', () => {
  const { line, frame, stroke } = sample();
  frame(2, 8, 20, 20);
  frame(25, 8, 20, 20);
  stroke(22, 15, 3, 1);
  const [a, b] = handCells(line);
  assert.equal(a.x, 2);
  assert.equal(a.x + a.width, b.x);
  assert.ok(b.x >= 22 && b.x <= 25);
  assert.equal(b.x + b.width, 45);
});

for (const vertical of [true, false]) {
  test(
    (vertical ? 'vertical' : 'horizontal') + ' punctuation uses the original upright coordinates',
    () => {
      const { line, frame } = sample(vertical);
      frame(4, 6, 18, 20);
      frame(26, 21, 6, 6);
      const boxes = handCells(line);
      assert.deepEqual(
        boxes,
        vertical
          ? [
              { x: 6, y: 4, width: 20, height: 18 },
              { x: 21, y: 26, width: 6, height: 6, mark: '。' },
            ]
          : [
              { x: 4, y: 6, width: 18, height: 20 },
              { x: 26, y: 21, width: 6, height: 6, mark: '。' },
            ],
      );
    },
  );
}

test('a non-touching stop can share rows with the preceding vertical character', () => {
  const { line, frame } = sample(true);
  frame(4, 4, 20, 18);
  frame(21, 24, 6, 6);
  const source = line.ink.slice();
  assert.deepEqual(handCells(line), [
    { x: 4, y: 4, width: 18, height: 20 },
    { x: 24, y: 21, width: 6, height: 6, mark: '。' },
  ]);
  assert.deepEqual(line.ink, source);
});

test('visual evidence can choose either interpretation of two adjacent strokes', () => {
  const { line, frame } = sample();
  frame(3, 8, 10, 20);
  frame(15, 8, 10, 20);
  frame(45, 8, 18, 20);
  frame(71, 8, 18, 20);
  for (const merged of [true, false]) {
    const calls = [];
    const glyphs = readHandLine(line, (input, boxes, context = true) => {
      assert.equal(input, line);
      calls.push(context);
      return boxes.map(({ width }) => ({
        choices: ['字'],
        confidence: width === (merged ? 10 : 22) ? 0.07 : 0.98,
      }));
    });
    assert.deepEqual(calls, [false, true]);
    assert.deepEqual(
      glyphs.map((g) => g.width),
      merged ? [22, 18, 18] : [10, 10, 18, 18],
    );
    assert.ok(glyphs.every((g) => g.choices[0] === '字'));
  }
});

test('detached voicing marks stay with kana and a baseline comma gets its own box', () => {
  const { line, frame, stroke } = sample();
  frame(4, 8, 14, 19);
  stroke(19, 6, 2, 3);
  stroke(23, 6, 2, 3);
  frame(34, 7, 19, 20);
  for (let x = 0; x < 3; x++) stroke(60 + x, 23 + x, 2, 2);
  frame(69, 7, 18, 20);
  assert.deepEqual(handCells(line), [
    { x: 4, y: 6, width: 21, height: 21 },
    { x: 34, y: 7, width: 19, height: 20 },
    { x: 60, y: 23, width: 4, height: 4, mark: '、' },
    { x: 69, y: 7, width: 18, height: 20 },
  ]);
});

test('a fixed sample of sparse and noisy crops keeps all boxes on ink and in bounds', () => {
  let state = 12345;
  function next() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  }
  for (let t = 0; t < 100; t++) {
    const w = 1 + Math.floor(90 * next());
    const h = 1 + Math.floor(40 * next());
    const density = next() ** 4;
    const ink = Uint8Array.from({ length: w * h }, () => (next() < density ? 255 : 0));
    const source = ink.slice();
    const line = { w, h, ink, vertical: t % 2 === 0 };
    const glyphs = readHandLine(line, (_, boxes) => boxes.map(() => ({ confidence: next() })));
    for (const { x, y, width, height } of glyphs) {
      assert.ok(x >= 0 && width > 0 && x + width <= w);
      assert.ok(y >= 0 && height > 0 && y + height <= h);
      let found = false;
      for (let j = y; j < y + height; j++) {
        if (ink.subarray(j * w + x, j * w + x + width).some(Boolean)) found = true;
      }
      assert.ok(found);
    }
    assert.deepEqual(ink, source);
  }
});

test('the next character can help select a complete radical group', () => {
  const { line, frame } = sample();
  frame(3, 8, 10, 20);
  frame(15, 8, 10, 20);
  frame(45, 8, 18, 20);
  frame(71, 8, 18, 20);
  const reader = (_, boxes) =>
    boxes.map(({ x, width }) => {
      const plain =
        width === 10 ? (x === 3 ? '日' : '月') : width === 22 ? '明' : x === 45 ? '日' : '朝';
      return {
        plain,
        choices: [plain],
        scores: [{ id: 0, score: 9 }],
        confidence: width === 22 ? 0.42 : 0.88,
      };
    });
  const plain = () =>
    readHandLine(line, reader)
      .map((g) => g.plain)
      .join('');
  assert.equal(plain(), '日月日朝');
  reader.pair = (a, b) => (a === '明' && b === '日' ? 3 : 0);
  assert.equal(plain(), '明日朝');
  reader.pair = () => 0;
  assert.equal(plain(), '日月日朝');
});

test('a large gap between stacked parts can be reconsidered in a vertical column', () => {
  const { line, frame } = sample(true);
  frame(2, 5, 18, 20);
  frame(29, 5, 10, 20);
  frame(47, 5, 10, 20);
  frame(70, 5, 18, 20);
  assert.equal(handCells(line).length, 4);
  const heights = (partial) =>
    readHandLine(line, (_, boxes) =>
      boxes.map(({ height }) => ({
        plain: height === 28 ? '昌' : '日',
        confidence: height === 10 ? partial : 0.98,
      })),
    ).map((b) => b.height);
  assert.deepEqual(heights(0.22), [18, 28, 18]);
  assert.deepEqual(heights(0.95), [18, 10, 10, 18]);
});
