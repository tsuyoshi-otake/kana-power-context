import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handLines } from '../ocr/hand-lines.js';

// Distinct line lengths make the reading order observable. The asymmetric
// glyphs let us check every pixel after inverting the per-line shear.
function fixture(vertical) {
  const w = vertical ? 260 : 420,
    h = vertical ? 420 : 260;
  const ink = new Uint8Array(w * h);
  const counts = [9, 7, 5];
  for (const [i, n] of counts.entries()) {
    const baseline = vertical ? 185 - 62 * i : 35 + 62 * i;
    for (let j = 0; j < n; j++) {
      for (let y = 0; y < 23; y++)
        for (let x = 0; x < 18; x++) {
          if (x >= 2 && !(y < 2 || (y >= 10 && y < 12 && x < 14))) continue;
          const u = 26 + 39 * j + (vertical ? y : x);
          const v = baseline + (vertical ? x : y) + Math.round(u * 0.082);
          ink[vertical ? u * w + v : v * w + u] = 255;
        }
    }
  }
  const rgba = Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) =>
    i % 4 === 3 ? 255 : ink[i >> 2] ? 16 : 112,
  );
  return { w, h, ink, rgba };
}

for (const vertical of [false, true]) {
  test(
    'handwritten lines preserve ink, reading order and skew coordinates in ' +
      (vertical ? 'vertical' : 'horizontal') +
      ' text',
    () => {
      const { w, h, rgba, ink } = fixture(vertical);
      const page = handLines(rgba, w, h);
      assert.equal(page.vertical, vertical);
      assert.equal(page.lines.length, 3);
      const restored = new Uint8Array(w * h);
      let previous = Infinity;
      for (const line of page.lines) {
        assert.equal(line.vertical, vertical);
        const length = vertical ? line.h : line.w;
        assert.ok(length < previous);
        previous = length;
        assert.ok(Math.abs(line.slope - 0.082) < 0.018);
        for (let i = 0; i < line.ink.length; i++)
          if (line.ink[i]) {
            const x = i % line.w,
              y = Math.floor(i / line.w);
            const u = line.origin + (vertical ? y : x),
              v = line.cross + (vertical ? x : y) + Math.round(line.slope * u);
            const pixel = vertical ? u * w + v : v * w + u;
            assert.equal(restored[pixel], 0);
            restored[pixel] = line.ink[i];
          }
      }
      assert.deepEqual(restored, ink);
      for (const [scale, bias] of [
        [1, 50],
        [2, 5],
        [-1, 255],
        [-0.5, 136],
      ]) {
        const changed = rgba.map((value, i) => (i % 4 === 3 ? 255 : value * scale + bias));
        assert.deepEqual(handLines(changed, w, h), page);
      }
    },
  );
}

test('blank, malformed and over-segmented pages have bounded output', () => {
  assert.throws(() => handLines(new Uint8Array(16), 8, 8));
  assert.throws(() => handLines(new Uint8Array(16), 100000, 100000));
  assert.deepEqual(handLines(new Uint8Array(8 * 8 * 4), 8, 8).lines, []);
  const w = 800,
    h = 800,
    rgba = new Uint8Array(w * h * 4).fill(255);
  // 40,000 disjoint spots. Early rejection keeps line fitting bounded.
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (x % 4 < 2 && y % 4 < 2) {
        const k = 4 * (y * w + x);
        rgba[k] = rgba[k + 1] = rgba[k + 2] = 0;
      }
    }
  assert.deepEqual(handLines(rgba, w, h).lines, []);
});
