import test from 'node:test';
import assert from 'node:assert/strict';
import { readLatin, readNumberSuffix, readDate } from '../ocr/latin.js';
import { latinCodes } from '../ocr/latin-data.js';

// Synthetic pen strokes on a 12 × 20 grid, separate from document fixtures.
const strokes = {
  0: [[6, 0, 10, 1, 12, 6, 12, 14, 10, 19, 4, 20, 1, 17, 0, 12, 1, 4, 3, 1, 6, 0]],
  1: [[7, 0, 5, 20]],
  2: [[0, 4, 3, 1, 7, 0, 11, 2, 12, 6, 10, 10, 0, 20, 12, 20]],
  4: [
    [9, 0, 0, 12, 12, 12],
    [9, 0, 9, 20],
  ],
  7: [[0, 0, 12, 0, 3, 20]],
  A: [
    [0, 20, 6, 0, 12, 20],
    [2, 13, 10, 13],
  ],
  T: [
    [0, 0, 12, 0],
    [6, 0, 6, 20],
  ],
  '¥': [
    [0, 0, 6, 10, 12, 0],
    [6, 10, 6, 20],
    [1, 11, 11, 11],
    [1, 14, 11, 14],
  ],
  '-': [[2, 10, 10, 10]],
  ':': [
    [6, 6, 6, 7],
    [6, 13, 6, 14],
  ],
  ',': [[5, 19, 4, 23]],
  '〒': [
    [2, 7, 11, 7],
    [2, 10, 11, 10],
    [6, 10, 6, 15],
  ],
  年: [
    [1, 10, 4, 6],
    [4, 7, 11, 7],
    [3, 13, 3, 10, 11, 10],
    [1, 13, 12, 13],
    [7, 7, 7, 17],
  ],
  月: [
    [1, 17, 3, 14, 3, 6, 11, 6, 11, 17, 10, 17],
    [3, 10, 11, 10],
    [3, 13, 11, 13],
  ],
  日: [
    [2, 17, 2, 6, 11, 6, 11, 17, 2, 17],
    [2, 11, 11, 11],
  ],
};

function field(text) {
  const w = 20 * text.length + 8,
    h = 32;
  const ink = new Uint8Array(w * h);
  for (const [n, c] of Array.from(text).entries()) {
    if (c === ' ') continue;
    for (const path of strokes[c]) {
      for (let j = 2; j < path.length; j += 2) {
        const dx = path[j] - path[j - 2],
          dy = path[j + 1] - path[j - 1],
          steps = Math.max(Math.abs(dx), Math.abs(dy));
        for (let p = 0; p <= steps; p++) {
          const x = n * 20 + 4 + Math.round(path[j - 2] + (dx * p) / steps),
            y = 4 + Math.round(path[j - 1] + (dy * p) / steps);
          for (const offset of [0, 1, w, w + 1]) ink[y * w + x + offset] = 255;
        }
      }
    }
  }
  return [ink, w, h, { x: 0, y: 0, width: w, height: h }];
}

test('power-coded Latin model stays compact and skips empty cells', () => {
  assert.equal(atob(latinCodes).length, 10466);
  assert.deepEqual(readLatin(...field(' ')), { text: '', confidence: 0 });
});
test('keeps leading zeros, punctuation and mixed-script identifiers', () => {
  for (const [text, mode] of [
    ['004-271', 'number'],
    ['2,410', 'mixed'],
    ['¥12,741', 'number'],
    ['AT047', 'code'],
  ]) {
    const result = readLatin(...field(text), mode);
    assert.equal(result.text, text);
    assert.ok(result.confidence > 0.5 && result.confidence <= 1);
  }
});
test('separates a smaller printed label and the number beside it', () => {
  const result = readNumberSuffix(...field('〒 072-1012'));
  assert.equal(result.text, '072-1012');
  assert.equal(result.prefixCount, 1);
  assert.ok(result.box.x >= 40);
  assert.equal(readNumberSuffix(...field('072-1012')).text, '');
  assert.equal(readNumberSuffix(...field('T:01-071')).text, '01-071');
});
test('dates require marker glyphs and a valid calendar date', () => {
  const date = '2024年2月12日';
  assert.equal(readDate(...field(date)).text, date);
  assert.equal(readDate(...field('2024年14月2日')).text, '');
  assert.equal(readDate(...field('20240212')).text, '');
  assert.equal(readDate(...field('2024年2月120')).text, '');
});
