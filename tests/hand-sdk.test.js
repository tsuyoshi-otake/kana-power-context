import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assembleHand } from '../sdk/hand-files.js';
import { archive } from '../sdk/archive.js';
import { createHandwritingReader } from '../web/hand-sdk.mjs';

test('the downloadable hand SDK is self-contained and within 4 MB in both forms', async () => {
  const files = await assembleHand(readFile);
  assert.equal(files.length, 25);
  assert.ok(files.every(([name]) => name.startsWith('kana-power-hand/')));
  assert.equal(new Set(files.map(([name]) => name)).size, 25);
  assert.deepEqual(
    files.filter(([name]) => name.endsWith('.bin') && name.includes('/pen/')).map(([name]) => name),
    ['kana-power-hand/models/pen/w0.bin'],
  );
  const total = files.reduce((n, [, bytes]) => n + bytes.length, 0);
  assert.ok(total <= 4000000);
  assert.ok((await archive(files)).size <= 4000000);
  const { version } = JSON.parse(await readFile('package.json', 'utf8'));
  for (const page of ['hand.html', 'developer.html', 'README.md', 'releases/v' + version + '.md']) {
    assert.ok((await readFile(page, 'utf8')).includes(total.toLocaleString('en-US')), page);
  }
  const entries = new Map(files);
  let modelBytes = files
    .filter(([name]) => name.includes('/models/') && !name.endsWith('.txt'))
    .reduce((total, [, bytes]) => total + bytes.length, 0);
  const bundle = new TextDecoder().decode(entries.get('kana-power-hand/web/reader.mjs'));
  for (const head of ['latin', 'position', 'strip']) {
    const { encoded } = await import('../ocr/hand-' + head + '-data.js');
    assert.ok(bundle.includes(encoded), head);
    modelBytes += Buffer.from(encoded, 'base64').length;
  }
  for (const path of [
    'sdk/hand/README.md',
    'releases/v' + version + '.md',
    'benchmarks/jawildtext/README.md',
  ]) {
    assert.ok((await readFile(path, 'utf8')).includes(modelBytes.toLocaleString('en-US')), path);
  }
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
