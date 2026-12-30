import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compactLabels } from '../sdk/build-refined.mjs';
import { jis, openSingle, openNPZ } from '../sdk/refined-labels.js';
import { openSingle as original, openNPZ as readNPZ } from '../web/models.js';

test('Shift_JIS fallback decodes the same 6,355 JIS Kanji in order', () => {
  class NoEUC extends TextDecoder {
    constructor(label, options) {
      if (label === 'euc-jp') throw new RangeError('EUC-JP unavailable');
      assert.equal(label, 'shift_jis');
      super(label, options);
    }
  }
  const chars = jis();
  assert.equal(new Set(chars).size, 6355);
  assert.equal(jis(NoEUC), chars);
});

test('compact and legacy manifests recover all labels and preserve the reader', async () => {
  const bytes = await readFile('web/single.json');
  const expected = await original(readFile);
  const manifest = await compactLabels(bytes);
  assert.ok(manifest.length < bytes.length - 7000);
  for (const source of [bytes, manifest]) {
    const read = (path) => {
      assert.equal(path, 'web/single.json');
      return source;
    };
    const result = await openSingle(read);
    assert.deepEqual(result.labels, expected.labels);
    assert.equal(result.read, read);
    assert.equal(result.profile, expected.profile);
  }
  assert.equal(openNPZ, readNPZ);
});

test('changing one priority bit is rejected even with the correct class count', async () => {
  const m = JSON.parse(await compactLabels(await readFile('web/single.json')));
  const bits = Buffer.from(m.mask, 'base64');
  bits[0] ^= 1;
  m.mask = bits.toString('base64');
  await assert.rejects(
    openSingle(() => Buffer.from(JSON.stringify(m))),
    /Invalid single-character labels/,
  );
});
