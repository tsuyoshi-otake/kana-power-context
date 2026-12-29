import test from 'node:test';
import assert from 'node:assert/strict';
import { voicedBase, splitRing } from '../ocr/dakuten.js';
import { thinView } from '../ocr/ink-views.js';
import { kanaChoices } from '../ocr/kana-shape.js';
import { normalize } from '../web/image.js';

function draw() {
  const ink = new Uint8Array(4096);
  const line = (x, y, dx, dy, weight = 2) => {
    const n = Math.max(Math.abs(dx), Math.abs(dy));
    for (let j = 0; j <= n; j++) {
      const p = (y + Math.round((j * dy) / n)) * 64 + x + Math.round((j * dx) / n);
      for (let r = 0; r < weight; r++) ink.fill(255, p + r * 64, p + r * 64 + weight);
    }
  };
  return { ink, line };
}

test('two accents can be separated from a split base without modifying its strokes', () => {
  const { ink, line } = draw();
  line(17, 17, -7, 36);
  line(32, 16, 10, 37);
  const expected = normalize(ink, 64, 64);
  assert.equal(voicedBase(ink), undefined);
  line(41, 11, 5, 10);
  assert.equal(voicedBase(ink), undefined);
  line(51, 7, 5, 10);
  const before = ink.slice();
  const result = voicedBase(ink);
  assert.equal(result.legs, true);
  assert.deepEqual(result.base, expected);
  assert.deepEqual(ink, before);
});

test('a ring is not dakuten and a crossbar can touch just one accent', () => {
  const { ink, line } = draw();
  line(16, 19, 0, 32);
  line(10, 19, 36, 0);
  const body = ink.slice();
  line(45, 6, 9, 0);
  line(45, 6, 0, 8);
  line(54, 6, 0, 8);
  line(45, 14, 9, 0);
  assert.equal(voicedBase(ink), undefined);
  ink.set(body);
  line(35, 10, 4, 8);
  line(46, 8, 4, 8);
  assert.deepEqual(voicedBase(ink), { base: normalize(body, 64, 64), legs: false });
});

test('thinning skips fine strokes and leaves the source unchanged', () => {
  const { ink, line } = draw();
  line(16, 12, 0, 40, 1);
  assert.equal(thinView(ink), null);
  line(14, 12, 0, 40, 5);
  const before = ink.slice();
  assert.ok(thinView(ink));
  assert.deepEqual(ink, before);
});

test('geometry disambiguates small kana and prolonged sound marks only with local support', () => {
  const large = { y: 0, width: 36, height: 40 };
  const small = { y: 14, width: 25, height: 26 };
  const bar = { y: 18, width: 34, height: 3 };
  const result = (s, boxes) =>
    kanaChoices(
      boxes,
      [...s].map((ch) => [ch]),
      [...s],
    )
      .map((row) => row[0])
      .join('');
  assert.equal(result('ちや', [large, small]), 'ちゃ');
  assert.equal(result('ちや', [large, large]), 'ちや');
  assert.equal(result('はや', [large, small]), 'はや');
  assert.equal(result('きつて', [large, small, large]), 'きって');
  assert.equal(result('ケ一キ', [large, bar, large]), 'ケーキ');
  assert.equal(result('第一区', [large, bar, large]), '第一区');
});

test('a hollow ring can reunite two legs, unlike a filled dot or ordinary dakuten', () => {
  const { ink, line } = draw();
  line(15, 23, -8, 32);
  line(31, 22, 12, 34);
  assert.equal(splitRing(ink), false);
  for (let y = 5; y <= 19; y++)
    for (let x = 43; x <= 57; x++) {
      const r = Math.hypot(y - 12, x - 50);
      if (r <= 7 && r >= 4) ink[64 * y + x] = 255;
    }
  const snapshot = ink.slice();
  assert.equal(splitRing(ink), true);
  assert.deepEqual(ink, snapshot);
  assert.equal(voicedBase(ink), undefined);
  line(47, 9, 1, 0, 7);
  assert.equal(splitRing(ink), false);
});
