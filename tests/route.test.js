import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeLayout, routePage } from '../unified/route.js';
import { detectTables } from '../ocr/grid.js';
import { segment } from '../ocr/layout.js?v=8';

// Hold glyphs constant while changing direction, spacing and pen alignment.
function sample(cols, rows, dx, dy, jitter = 0) {
  const w = cols * dx + 48, h = rows * dy + 48;
  const pixels = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const l = 24 + dx * col, t = 24 + dy * row + (col % 2) * jitter;
      for (let y = 0; y < 44; y++)
        for (let x = 0; x < 44; x++) {
          if (x >= 3 && x < 41 && y >= 3 && y < 41 && y !== 18 && y !== 19) continue;
          const start = 4 * ((t + y) * w + l + x);
          pixels.fill(0, start, start + 3);
        }
    }
  return [pixels, w, h];
}

test('regular horizontal text including short rows goes to the A4 reader', () => {
  for (const args of [sample(5, 3, 50, 74), sample(4, 1, 50, 74)]) {
    assert.equal(routePage(...args), 'text');
    assert.equal(routeLayout(segment(...args)), 'text');
    assert.equal(routePage(...args, { rough: true, spacing: 1.4 }), 'text');
  }
});

test('vertical columns and irregular baselines go to Recheck 9, without changing input', () => {
  for (const args of [
    sample(1, 7, 80, 50),
    sample(3, 7, 80, 50),
    sample(5, 3, 50, 74, 11),
  ]) {
    for (let i = 0; i < 2; i++) {
      const before = args[0].slice();
      assert.equal(detectTables(...args), null);
      assert.deepEqual(args[0], before);
      assert.equal(routePage(...args), 'hand');
      assert.deepEqual(args[0], before);
      args[0] = args[0].map((v, p) => (p % 4 === 3 ? v : 255 - v));
    }
  }
});

test('empty input stays with the A4 blank-page handler', () => {
  assert.equal(routePage(new Uint8ClampedArray(64 * 64 * 4).fill(255), 64, 64), 'text');
  assert.throws(() => routePage(new Uint8Array(5), 64, 64), /画像の大きさ/);
});
