import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encoded } from '../ocr/hand-position-data.js';
import { predictPositions, positionMap } from '../ocr/hand-position.js';
import { hit, locateCharacters } from '../sdk/hand/web/boxes.mjs';

test('packed line network matches independent NumPy convolutions with signed powers', () => {
  assert.equal(atob(encoded).length, 113680);
  const x = Float32Array.from({ length: 41 * 26 }, (_, i) => ((i * 37) % 17) / 16);
  const original = x.slice();
  const logits = predictPositions(x);
  const reference = [
    -3.01661038, -1.47719204, 8.1350832, 5.12362909, -7.9528389, -9.93173504, -10.47553253,
    -7.89278841,
  ];
  assert.equal(logits.length, 41 * 8);
  for (const [i, expected] of reference.entries())
    assert.ok(Math.abs(logits[20 * 8 + i] - expected) < 1e-5);
  assert.deepEqual(x, original);
});

test('extreme aspect ratios fall back before allocating a feature map', () => {
  assert.equal(positionMap({ w: 1, vertical: false }, { side: 20 }), null);
  assert.equal(positionMap({ h: 90000, vertical: true }, { side: 20 }), null);
});

test('map boxes to UTF-16 offsets, line breaks and overlapping hits', () => {
  const box = { x: 22, y: 9, width: 10, height: 15 };
  const items = locateCharacters([
    {
      characters: [
        { text: '𠮷', box },
        { text: '野', box: { ...box, y: 21 } },
      ],
    },
    { characters: [{ text: 'あ', box: { ...box, x: 3 } }] },
  ]);
  const text = '𠮷野\nあ';
  for (const item of items) assert.equal(text.slice(item.start, item.end), item.text);
  assert.equal(hit(items, 22, 9), items[0]);
  assert.equal(hit(items, 22, 21), items[0]);
  assert.equal(hit(items, 22, 23), items[1]);
  assert.equal(hit(items, 32, 9), undefined);
  assert.equal(hit(items, 3, 11), items[2]);
  assert.equal(hit(items, 3, 24), undefined);
  assert.equal(hit([], 5, 5), undefined);
});
