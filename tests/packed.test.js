import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { openModels, openNPZ, table } from '../web/models.js';
import { unpack } from '../web/packed.js';
import { loadVision, rank } from '../web/vision.js';
import { loadLanguage } from '../web/language.js';

const names = ['power_ascii', 'fold5', 'hi_5', 'language', 'cloze', 'long'];
const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

test('KPC restores every inference array bit for bit, including Float32 and 64-bit block IDs', async () => {
  const ref = await openNPZ(readFile, true);
  const compact = await openModels(readFile, true);
  let arrays = 0;
  assert.deepEqual(compact.labels, ref.labels);
  for (const name of names) {
    const [expected, actual] = await Promise.all([ref.load(name), compact.load(name)]);
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort());
    for (const [key, a] of Object.entries(expected)) {
      assert.equal(actual[key].constructor, a.constructor);
      assert.ok(bytes(actual[key]).equals(bytes(a)), name + '/' + key);
      arrays++;
    }
    if (name === 'language') assert.ok(actual.block.at(-1) > 2 ** 32);
  }
  assert.equal(arrays, 125);
});

test('all 6,541 scores, top 48 and text-assisted scores survive lossless packing', async () => {
  const ref = await openNPZ(readFile, true);
  const compact = await openModels(readFile, true);
  const [before, after, context1, context2] = await Promise.all([
    loadVision(ref),
    loadVision(compact),
    loadLanguage(ref),
    loadLanguage(compact),
  ]);
  let seed = 2026;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 24;
  for (let i = 0; i < 4; i++) {
    const inputs = [
      Uint8Array.from({ length: 4096 }, rand),
      Uint8Array.from({ length: 1024 }, rand),
      !!(i % 2),
    ];
    const expected = before(...inputs),
      actual = after(...inputs);
    assert.equal(actual.length, 6541);
    assert.ok(bytes(actual).equals(bytes(expected)));
    const picks = rank(actual);
    assert.deepEqual(picks, rank(expected));
    assert.deepEqual(context1(picks, '晴れた', 'です。'), context2(picks, '晴れた', 'です。'));
  }
});

test('damaged, truncated and trailing data are rejected', async () => {
  const path = 'models/packed/fold5.kpc';
  const raw = await readFile(path);
  const corrupt = Buffer.from(raw);
  corrupt[corrupt.length - 1] ^= 1;
  const reader = await openModels(async (p) => (p === path ? corrupt : readFile(p)), true);
  await assert.rejects(reader.load('fold5'), /チェックサム/);
  await assert.rejects(unpack(raw.subarray(0, 7), table), /Invalid KPC/);
  await assert.rejects(unpack(raw.subarray(0, -1), table), /Invalid KPC/);
  await assert.rejects(unpack(Buffer.concat([raw, Buffer.of(0)]), table), /Invalid KPC/);
});
