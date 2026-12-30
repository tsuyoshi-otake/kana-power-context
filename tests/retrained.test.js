import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { adjusted, keepReading, loadRecheck, readSingle, recheck } from '../web/recheck-single.js';
import { openSingle } from '../web/models.js';
import { pack } from '../src/pack.mjs';
import { unpack } from '../sdk/refined-unpack.js';
import { table } from '../web/models.js';

const labels = ['木', 'す', 'ツ', '月'];
const small = new Uint8Array(1024),
  big = new Uint8Array(4096);
big.fill(255, 600, 648);
const run = (a, b) => {
  const first = () => Float32Array.from(a);
  const scan = recheck(first, () => Float32Array.from(b), labels);
  return [false, true].map((paper) => {
    const z = readSingle({ first, scan }, labels, { big, small }, false, paper);
    return labels[z.indexOf(Math.max(...z))];
  });
};
test('preserve a kana including voiced marks when the paper model disagrees', () => {
  for (const c of ['あ', 'が', 'パ', 'ッ', 'ー']) assert.equal(keepReading(c, 'き'), true);
  assert.equal(keepReading('林', '杉'), true);
  assert.equal(keepReading('林', 'キ'), false);
  assert.deepEqual(run([0, 4, 3.9, 0], [0, 1, 4, 0]), ['す', 'ツ']);
  assert.deepEqual(run([3, 2, 1, 0], [2, 1, 4, 0]), ['ツ', 'ツ']);
  assert.deepEqual(run([3, 2, 1, 0], [2, 1, 2.9, 0]), ['木', '木']);
});
test('large gaps skip recalibration and close kana calls use the old answer by default', () => {
  let attempts = 0;
  for (const raw of [
    [4, 1, 0, 0],
    [5, 2, 1, 4.8],
    [1, 3, 2.8, 0],
  ]) {
    const first = () => Float32Array.from(raw);
    const scan = recheck(
      first,
      () => {
        attempts++;
        return Float32Array.of(0, 0, 3, 0);
      },
      labels,
    );
    readSingle({ first, scan }, labels, { big, small });
  }
  assert.equal(attempts, 0);
});
test('pre-ReLU scale and bias updates respect signed byte order and retain the seeds', () => {
  const m = { '0s': Float32Array.of(2), '0b': Float32Array.of(1), seed: Uint8Array.of(43) };
  const v = adjusted(m, Uint8Array.of(56, 200));
  assert.equal(v['0s'][0], 2.25);
  assert.equal(v['0b'][0], 1);
  assert.equal(m['0s'][0], 2);
  assert.equal(m.seed, v.seed);
  assert.throws(() => adjusted(m, new Uint8Array(1)), /response/);
});
test('compact tables restore all three power-coded networks and trained corrections exactly', async () => {
  const model = await openSingle(readFile);
  const channels = new Uint8Array(await readFile('sdk/channels.bin'));
  assert.equal(channels.length, 2416);
  let total = 0;
  for (const key of ['power_ascii', 'fold5', 'hi_5']) {
    const a = await model.load(key);
    if (key === 'fold5') a.response = channels;
    const compressed = pack(a, true, 'floats');
    total += compressed.length;
    const b = await unpack(compressed, table);
    assert.deepEqual(b, a);
  }
  assert.ok(total <= 884197);
});
test('retrained and base paths share no mutable logits', async () => {
  const m = await openSingle(readFile);
  const models = {};
  for (const key of ['power_ascii', 'fold5', 'hi_5']) models[key] = await m.load(key);
  models.fold5.response = await readFile('sdk/channels.bin');
  const v = await loadRecheck({ ...m, load: (k) => models[k] });
  const a = v.first(big, small).slice();
  for (const paper of [true, false]) {
    const scores = readSingle(v, m.labels, { big, small }, false, paper);
    assert.equal(scores.length, 6541);
    assert.ok(scores.every(Number.isFinite));
    scores.fill(0);
    assert.deepEqual(v.first(big, small), a);
  }
});
