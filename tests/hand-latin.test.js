import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mixedLine } from '../ocr/hand-script.js';
import { encoded } from '../ocr/hand-latin-data.js';

// Synthetic strokes independent of benchmark labels. Optionally coalesce
// adjacent characters to simulate the boundaries of Japanese cells.
const strokes = {
  0: [[6, 0, 10, 1, 12, 6, 12, 14, 10, 19, 4, 20, 1, 17, 0, 12, 1, 4, 3, 1, 6, 0]],
  1: [[7, 0, 5, 20]],
  2: [[0, 4, 3, 1, 7, 0, 11, 2, 12, 6, 10, 10, 0, 20, 12, 20]],
  4: [
    [9, 0, 0, 12, 12, 12],
    [9, 0, 9, 20],
  ],
  7: [[0, 0, 12, 0, 3, 20]],
  E: [
    [12, 0, 0, 0, 0, 20, 12, 20],
    [0, 10, 10, 10],
  ],
  H: [
    [0, 0, 0, 20],
    [12, 0, 12, 20],
    [0, 10, 12, 10],
  ],
  '=': [
    [0, 7, 12, 7],
    [0, 13, 12, 13],
  ],
  A: [
    [0, 20, 6, 0, 12, 20],
    [2, 13, 10, 13],
  ],
  T: [
    [0, 0, 12, 0],
    [6, 0, 6, 20],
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

function read(text, m = 1, confidence = 0.25, original = 'ん') {
  const [ink, w, h] = field(text);
  const cells = [];
  for (let i = 0; i < text.length; i += m)
    cells.push({
      x: 4 + 20 * i,
      width: 14 + 20 * (Math.min(m, text.length - i) - 1),
      y: 4,
      height: 22,
      confidence,
      plain: original,
      choices: [original],
    });
  return mixedLine({ ink, w, h, vertical: false }, cells);
}

test('power-coded mixed-script reader recovers merged digits and uppercase runs', () => {
  assert.equal(atob(encoded).length, 98080);
  for (const text of ['0012', '02417', 'TEA', 'H=2', 'AT047']) {
    for (const merged of [1, 2]) {
      const out = read(text, merged);
      assert.equal(out.map((q) => q.choices[0]).join(''), text);
      for (const [i, letter] of out.entries()) {
        assert.ok(letter.confidence >= 0 && letter.confidence <= 1);
        assert.ok(letter.choices.length <= 5);
        if (i) assert.ok(out[i - 1].x + out[i - 1].width <= letter.x);
      }
    }
  }
});
test('protect confident Japanese cells even in a row of narrow strokes', () => {
  assert.equal(
    read('1111', 2, 0.99, '小')
      .map((q) => q.choices[0])
      .join(''),
    '小小',
  );
});

// None of the proposed cells has the right width for its glyph.
function offgrid(text, shift) {
  const [ink, w, h] = field(text);
  const cuts = [4, ...Array.from({ length: text.length }, (_, i) => 4 + 20 * i + shift), w - 10];
  const cells = cuts.slice(1).map((end, i) => ({
    x: cuts[i],
    width: end - cuts[i],
    y: 4,
    height: 22,
    confidence: 0.22,
    plain: 'ん',
    choices: ['ん'],
  }));
  return mixedLine({ ink, w, h, vertical: false }, cells);
}
test('recover glyphs crossing tentative cell boundaries and report tight boxes', () => {
  for (const text of ['TEA', '0247', 'AT047']) {
    for (const shift of [5, 7, 9]) {
      const out = offgrid(text, shift);
      assert.equal(out.map((b) => b.choices[0]).join(''), text);
      for (const [i, b] of out.entries()) {
        assert.equal(b.x, 4 + i * 20);
        assert.equal(b.width, 14);
        assert.equal(b.y, 4);
        assert.equal(b.height, 22);
      }
    }
  }
});
test('preserve a run longer than twelve connected components', () => {
  const text = '024170241702417';
  assert.equal(
    read(text, text.length)
      .map((b) => b.choices[0])
      .join(''),
    text,
  );
});
