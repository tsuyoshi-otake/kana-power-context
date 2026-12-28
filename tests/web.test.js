import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openModels, table } from '../web/models.js';
import { loadLanguage } from '../web/language.js';
import { loadVision, rank } from '../web/vision.js';
import { normalize, photoMask } from '../web/image.js';

test('signed powers and zero codes', () => {
  assert.equal(table[790], Number(-8322696494570687377n) / 2 ** 63);
  assert.equal(table[321], 0.125);
  assert.ok(table.slice(322, 330).every((x) => x === 0));
  assert.ok(table.slice(640, 650).every((x) => x === 0));
});

for (const compact of [false, true])
  test('single-character drawing, simulated photo and context (compact=' + compact + ')', async () => {
    const models = await openModels(readFile, compact);
    const classify = await loadVision(models);
    const rerank = await loadLanguage(models);
    assert.equal(normalize(new Uint8Array(14400), 120, 120), null);
    const ink = new Uint8Array(14400),
      photo = new Uint8ClampedArray(14400 * 4);
    for (let i = 0; i < ink.length; i++) {
      const x = i % 120,
        y = Math.floor(i / 120);
      const on =
        (Math.abs(x - 59) <= 2 && y >= 15 && y < 92) ||
        ((Math.abs(x - 24) <= 2 || Math.abs(x - 95) <= 2) && y >= 43 && y < 99) ||
        (x >= 23 && x <= 96 && Math.abs(y - 92) <= 2);
      ink[i] = on ? 255 : 0;
      const v = on ? 28 : 246 - Math.round(x / 3);
      photo.set([v, v, v, 255], i * 4);
    }
    for (const mask of [ink, photoMask(photo, 120, 120)]) {
      const { big, small } = normalize(mask, 120, 120);
      const scores = classify(big, small);
      assert.equal(scores.length, 6541);
      assert.ok(scores.every(Number.isFinite));
      const top = rank(scores);
      assert.equal(models.labels[top[0].id], '山');
      const predicted = rerank(top, '富士', 'に登る');
      assert.equal(models.labels[predicted[0].id], '山');
      assert.equal(predicted.length, 48);
      assert.notEqual(predicted[0].score, top[0].score);
    }
  });
