import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { openModels, openNPZ, table } from '../web/models.js';
import { unpack } from '../web/packed.js';
import { pack } from '../src/pack.mjs';
import { filter, loadVision, rank } from '../web/vision.js';
import { loadLanguage } from '../web/language.js';

const names = ['power_ascii', 'fold5', 'hi_5', 'language', 'cloze', 'long'];
const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

function roundtrip(ref) {
  return { ...ref, load: async (key) => unpack(pack(await ref.load(key)), table) };
}

test('KPC restores every inference array bit for bit, including Float32 and 64-bit block IDs', async () => {
  const ref = await openNPZ(readFile, true);
  const compact = roundtrip(ref);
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
  const compact = roundtrip(ref);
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

test('slim assets repack exactly and keep all ASCII output weights and both kana heads', async () => {
  const ref = await openNPZ(readFile, true);
  const current = await openModels(readFile, true);
  assert.equal(current.profile, 'dct-v1');
  let arrays = 0;
  for (const name of names) {
    const model = await current.load(name);
    arrays += Object.keys(model).length;
    assert.deepEqual(await unpack(pack(model), table), model);
    if (name === 'power_ascii') {
      const old = await ref.load(name);
      assert.equal(model.readout.length, 503040);
      assert.deepEqual(bytes(model.readout), bytes(old.readout));
      for (const [layer, ci, co] of [
        ['3.0', 128, 256],
        ['3.3', 256, 256],
        ['4.0', 256, 384],
        ['4.3', 384, 384],
      ]) {
        const k = 'features.' + layer;
        assert.ok(!(k + '.weight.seed' in model));
        const { w, rows, cols, bias } = filter(model, k);
        assert.deepEqual([rows, cols, bias.length], [co, ci * 9, co]);
        assert.ok(w.every(Number.isFinite));
      }
    } else if (name === 'fold5' || name === 'hi_5') {
      const expected = await ref.load(name);
      for (const [k, v] of Object.entries(expected)) assert.deepEqual(bytes(model[k]), bytes(v));
    }
  }
  assert.equal(arrays, 191);
});

test('one power seed generates a DC filter and an AC band of opposite signs', () => {
  const model = { 'features.3.0.bias': new Float32Array(1) };
  for (const band of [0, 1]) {
    model['b30_' + band + 'q'] = Uint8Array.of(79);
    model['b30_' + band + 'g'] = Float32Array.of(1);
    model['b30_' + band + 's'] = Float32Array.of(1);
  }
  const { w } = filter(model, 'features.3.0');
  const base = Number(BigInt.asIntN(64, 79n ** 11n)) / 2 ** 63;
  for (let i = 0; i < 9; i++)
    assert.ok(Math.abs(w[i] - base * (1 / 3 + (1 - (i % 3)) / Math.sqrt(6))) < 1e-6);
  model.b30_1q = Uint8Array.of(1, 2);
  assert.throws(() => filter(model, 'features.3.0'), /Invalid DCT shape/);
});
