import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openSingle, project, table } from '../web/models.js';
import { loadVision } from '../web/vision.js';
import { loadLanguage } from '../web/language.js';
import { pack } from '../src/pack.mjs';
import { unpack } from '../web/packed.js';
import { assemble } from '../sdk/files.js';
import { archive } from '../sdk/archive.js';

test('1 MB includes all three models, vocabulary, manifest and SIMD kernel', async () => {
  const files = new Map();
  const model = await openSingle(async (path) => {
    const data = await readFile(path);
    files.set(path, data.length);
    return data;
  });
  assert.deepEqual(model.labels, JSON.parse(await readFile('data/KanjiDNN_v4_classes.json')));
  assert.equal(model.profile, 'single-v1');
  await loadVision(model);
  const keys = ['power_ascii', 'fold5', 'hi_5'];
  const paths = keys.map((k) => 'models/packed/single/' + k + '.kpc');
  assert.deepEqual([...files.keys()].sort(), [...paths, 'web/single.json', 'web/conv.wasm'].sort());
  assert.equal(
    paths.reduce((size, p) => size + files.get(p), 0),
    957533,
  );
  assert.ok([...files.values()].reduce((a, b) => a + b, 0) < 1_000_000);
  for (const key of keys) {
    const source = await model.load(key);
    assert.deepEqual(await unpack(pack(source, true), table), source);
    if (key === 'power_ascii') {
      assert.equal(source.readout.length, 655 * 768);
      assert.ok(source.readout.every((c) => c >= 32 && c <= 126));
      assert.equal(new Set(source.readout.subarray(0, 635 * 768)).size, 28);
    }
  }
  await loadLanguage(model);
  for (const key of ['cloze', 'language', 'long'])
    assert.ok(files.has('models/packed/' + key + '.kpc'));
});

test('signed low-64-bit projection agrees with scalar powers including the partial group', () => {
  const input = Float32Array.of(0.9, -0.25, 0.125, 2);
  const codes = Uint8Array.of(43, 32, 64, 126, 92, 77, 51, 90);
  const scores = project(input, codes, 13);
  for (let i = 0; i < 13; i++) {
    let sum = 0;
    for (let j = 0; j < input.length; j++) {
      const seed = BigInt(codes[Math.floor(i / 10) * input.length + j]);
      const power = BigInt.asIntN(64, seed ** BigInt(11 + (i % 10)));
      sum -= input[j] * (Number(power) / 2 ** 63);
    }
    assert.equal(scores[i], sum);
  }
});

test('single-only ZIP fits below one decimal megabyte, with no page or language weights', async () => {
  const files = await assemble(readFile, true);
  const paths = files.map(([p]) => p);
  assert.equal(paths.length, new Set(paths).size);
  for (const path of [
    'kana.js',
    'kana.d.ts',
    'example.html',
    'README.md',
    'web/conv.wasm',
    'web/single.json',
    'LICENSE.txt',
    'NOTICE.txt',
  ])
    assert.ok(paths.includes('kana-single/' + path));
  assert.equal(paths.filter((p) => p.endsWith('.kpc')).length, 3);
  assert.ok(paths.filter((p) => p.endsWith('.kpc')).every((p) => p.includes('/packed/single/')));
  assert.ok((await archive(files)).size < 1_000_000);
});

test('the two Wasm readers are compared on identical character sets', async () => {
  const old = JSON.parse(await readFile('results/glyphs.json'));
  const report = JSON.parse(await readFile('results/single-glyphs.json'));
  assert.deepEqual(Object.keys(report).sort(), [...Object.keys(old), 'notoBold'].sort());
  for (const [key, { baseline, slim, images, gained, lost, changed }] of Object.entries(report)) {
    if (old[key]) {
      assert.equal(old[key].slim, baseline, key);
      assert.equal(old[key].images, images, key);
      assert.ok(slim >= baseline, key);
    }
    assert.equal(baseline + gained - lost, slim, key);
    assert.ok(changed >= gained + lost && changed <= images, key);
  }
});
