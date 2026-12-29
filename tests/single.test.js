import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openSingle, project, table } from '../web/models.js';
import { loadVision, normalizeStrokes } from '../web/vision.js';
import { loadLanguage } from '../web/language.js';
import { pack } from '../src/pack.mjs';
import { unpack } from '../web/packed.js';
import { assemble } from '../sdk/files.js';
import { archive } from '../sdk/archive.js';

test('900 kB includes all three models, vocabulary, manifest and SIMD kernel', async () => {
  const files = new Map();
  const model = await openSingle(async (path) => {
    const data = await readFile(path);
    files.set(path, data.length);
    return data;
  });
  assert.deepEqual(model.labels, JSON.parse(await readFile('data/KanjiDNN_v4_classes.json')));
  assert.equal(model.profile, 'single-v2');
  await loadVision(model);
  const keys = ['power_ascii', 'fold5', 'hi_5'];
  const paths = keys.map((k) => 'models/packed/single/' + k + '.kpc');
  assert.deepEqual([...files.keys()].sort(), [...paths, 'web/single.json', 'web/conv.wasm'].sort());
  assert.equal(
    paths.reduce((size, p) => size + files.get(p), 0),
    886795,
  );
  assert.ok([...files.values()].reduce((a, b) => a + b, 0) < 900_000);
  for (const key of keys) {
    const source = await model.load(key);
    assert.deepEqual(await unpack(pack(source, true), table), source);
    if (key === 'power_ascii') {
      assert.equal(source.readout.length, 655 * 768);
      assert.ok(source.readout.every((c) => c >= 32 && c <= 126));
      assert.equal(source.offset.length, 635 * 3);
      assert.ok(source.offset.every((c) => c >= 32 && c <= 126));
      assert.equal(source.offset_gain.length, 3);
      const correction = project(source.offset_gain, source.offset, 6350);
      assert.ok(correction.every(Number.isFinite));
      assert.ok(correction.some((v) => v < 0) && correction.some((v) => v > 0));
      const head = source.readout.subarray(0, 635 * 768);
      const palettes = new Set();
      for (let col = 0; col < 64; col++) {
        const symbols = new Set();
        for (let j = col; j < head.length; j += 64) symbols.add(head[j]);
        assert.equal(symbols.size, 12);
        palettes.add([...symbols].sort().join(','));
      }
      assert.equal(palettes.size, 61); // Three groups converge to an existing set.
      assert.equal(new Set(source.readout.subarray(head.length)).size, 95);
    }
  }
  await loadLanguage(model);
  for (const key of ['cloze', 'language', 'long'])
    assert.ok(files.has('models/packed/' + key + '.kpc'));
});

test('class correction preserves the group peak and leaves the remaining scores alone', async () => {
  const model = await openSingle(readFile);
  const [power_ascii, fold5, hi_5] = await Promise.all(
    ['power_ascii', 'fold5', 'hi_5'].map(model.load),
  );
  const make = (offset) =>
    loadVision({
      ...model,
      load: (name) => ({ power_ascii: { ...power_ascii, offset }, fold5, hi_5 })[name],
    });
  const calibrated = await make(power_ascii.offset);
  // Every signed power of '@' vanishes starting at exponent 11.
  const uncorrected = await make(power_ascii.offset.slice().fill(64));
  const head = 6350;
  const small = new Uint8Array(1024);
  for (const thickness of [1, 4, 8]) {
    const big = new Uint8Array(4096);
    for (let y = 6; y < 58; y++)
      for (let x = 6; x < 58; x++)
        if (x % 16 < thickness || y % 16 < thickness) big[y * 64 + x] = 255;
    const a = calibrated(big, small),
      b = uncorrected(big, small);
    assert.deepEqual(a.subarray(head), b.subarray(head));
    assert.ok(
      Math.abs(Math.max(...a.subarray(0, head)) - Math.max(...b.subarray(0, head))) < 1e-10,
    );
    assert.ok(a.some((v, i) => Math.abs(v - b[i]) > 0.01));
  }
});

test('stroke correction preserves sparse inputs and thins only dense contours', () => {
  const blank = new Uint8Array(64 * 64);
  assert.equal(normalizeStrokes(blank).width, 0);
  const thin = blank.slice();
  for (let i = 0; i < 64; i += 3) thin.fill(255, i * 64, (i + 1) * 64);
  assert.equal(normalizeStrokes(thin).input, thin);
  const sparse = blank.slice();
  for (let y = 16; y < 36; y++) sparse.fill(255, y * 64 + 12, y * 64 + 32);
  assert.equal(normalizeStrokes(sparse).input, sparse);
  const bold = blank.slice();
  for (let y = 8; y < 56; y++) bold.fill(255, y * 64 + 8, y * 64 + 56);
  const source = bold.slice();
  const { input, width } = normalizeStrokes(bold);
  assert.equal(width, 24);
  assert.deepEqual(bold, source);
  assert.equal(input[9 * 64 + 9], 255);
  assert.ok(input[8 * 64 + 8] > 0 && input[8 * 64 + 8] < 255);
  assert.ok(input.every((v, i) => v <= bold[i]));
  assert.equal(normalizeStrokes(bold.map((v) => v / 2)).width, width);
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

test('entire single SDK fits below one decimal megabyte even after unzipping', async () => {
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
  assert.ok((await archive(files)).size < 920_000);
  assert.ok(files.reduce((n, [, bytes]) => n + bytes.byteLength, 0) < 1_000_000);
});

test('the two Wasm readers are compared on identical character sets', async () => {
  const old = JSON.parse(await readFile('results/single-glyphs.json'));
  const report = JSON.parse(await readFile('results/v4-glyphs.json'));
  assert.deepEqual(
    Object.keys(report).sort(),
    [...Object.keys(old), 'zenBold', 'shippori', 'bizMincho'].sort(),
  );
  assert.equal(report.zenBold.images, 6534);
  assert.equal(report.shippori.images, 6540);
  assert.equal(report.bizMincho.images, 6540);
  for (const [key, { baseline, slim, images, gained, lost, changed }] of Object.entries(report)) {
    if (old[key]) {
      assert.equal(old[key].slim, baseline, key);
      assert.equal(old[key].images, images, key);
    }
    assert.ok(slim >= baseline && slim <= images, key);
    assert.equal(baseline + gained - lost, slim, key);
    assert.ok(changed >= gained + lost && changed <= images, key);
  }
});
