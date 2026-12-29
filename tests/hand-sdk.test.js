import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assembleHand } from '../sdk/hand-files.js';
import { archive } from '../sdk/archive.js';
import { createHandwritingReader } from '../web/hand-sdk.mjs';

test('the downloadable hand SDK is self-contained and below 3 MB in both forms', async () => {
  const files = await assembleHand(readFile);
  assert.equal(files.length, 21);
  assert.ok(files.every(([name]) => name.startsWith('kana-power-hand/')));
  assert.equal(new Set(files.map(([name]) => name)).size, 21);
  const total = files.reduce((n, [, bytes]) => n + bytes.length, 0);
  assert.ok(total <= 3000000);
  assert.ok((await archive(files)).size <= 3000000);
  const { version } = JSON.parse(await readFile('package.json', 'utf8'));
  for (const page of ['hand.html', 'developer.html', 'README.md', 'releases/v' + version + '.md']) {
    assert.ok((await readFile(page, 'utf8')).includes(total.toLocaleString('en-US')), page);
  }
  const entries = new Map(files);
  const reader = await createHandwritingReader(async (path) => {
    const bytes = entries.get('kana-power-hand/' + path);
    assert.ok(bytes, path);
    return bytes;
  });
  const blank = new Uint8ClampedArray(128 * 64 * 4).fill(255);
  assert.deepEqual(reader(blank, 128, 64), { kind: 'text', vertical: false, text: '', lines: [] });
});

test('the hand SDK download fails on a mismatched reader', async () => {
  const read = (path) => (path === 'web/hand-sdk.mjs' ? new Uint8Array(0) : readFile(path));
  await assert.rejects(assembleHand(read), /web\/reader\.mjs/);
});
