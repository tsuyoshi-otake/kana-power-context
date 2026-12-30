import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inflateRawSync } from 'node:zlib';
import { posix } from 'node:path';
import { archive } from '../sdk/archive.js';
import { assemble, files } from '../sdk/files.js';
import { recognize } from '../kana.js';

test('SDK contains dependencies, compact models and notices, without evaluation files', async () => {
  const entries = await assemble(readFile);
  const paths = new Set(entries.map(([name]) => name));
  assert.equal(paths.size, entries.length);
  for (const name of [
    'kana.js',
    'kana.d.ts',
    'README.md',
    'example.html',
    'web/conv.wasm',
    'web/packed.json',
    'data/TATOEBA-AUTHORS.txt',
    'LICENSE.txt',
    'NOTICE.txt',
    'data/KanjiDNN_v4_classes.json',
  ])
    assert.ok(paths.has('kana-ocr/' + name), name);
  for (const path of files) {
    assert.doesNotMatch(
      path,
      /^(?:results|tests|benchmarks|cache|src)\/|^models\/(?!packed\/)|^data\/long_test/,
    );
    if (!/\.(js|html)$/.test(path)) continue;
    const source = await readFile(path, 'utf8');
    for (const match of source.matchAll(/(?:from\s+|import\(|new URL\()['"](\.{1,2}\/[^'"?]+)/g)) {
      if (match[1] === '../') continue;
      const dep = posix.join(posix.dirname(path), match[1]);
      assert.ok(files.includes(dep), path + ' requires ' + dep);
    }
  }
  for (const key of ['power_ascii', 'hi_5', 'fold5', 'cloze', 'language', 'long'])
    assert.ok(files.includes('models/packed/' + key + '.kpc'));
  const blob = await archive(entries);
  assert.equal(blob.type, 'application/zip');
  assert.equal((blob.size / 1e6).toFixed(2), '3.02');
  const zip = Buffer.from(await blob.arrayBuffer());
  assert.equal(zip.readUInt32LE(zip.length - 22), 0x06054b50);
  assert.equal(zip.readUInt16LE(zip.length - 12), paths.size);
  let index = zip.readUInt32LE(zip.length - 6);
  for (const [path, bytes] of entries) {
    assert.equal(zip.readUInt32LE(index), 0x02014b50);
    const local = zip.readUInt32LE(index + 42);
    assert.equal(zip.readUInt32LE(local), 0x04034b50);
    const start = local + 30 + zip.readUInt16LE(local + 26);
    assert.equal(zip.toString('utf8', local + 30, start), path);
    assert.equal(zip.readUInt32LE(index + 24), bytes.length);
    const method = zip.readUInt16LE(index + 10);
    const size = zip.readUInt32LE(index + 20);
    assert.equal(zip.readUInt16LE(local + 8), method);
    assert.equal(zip.readUInt32LE(local + 18), size);
    assert.ok(method === 8 || method === 0);
    if (path.endsWith('.kpc')) assert.equal(method, 0);
    if (path.endsWith('kana.js')) assert.equal(method, 8);
    const payload = zip.subarray(start, start + size);
    assert.deepEqual(method === 8 ? inflateRawSync(payload) : payload, bytes);
    index += 46 + zip.readUInt16LE(index + 28);
  }
  assert.equal(index, zip.length - 22);
});
test('SDK build rejects inconsistent deployment data', async () => {
  await assert.rejects(
    assemble((path) => (path === 'kana.js' ? Buffer.from('unexpected') : readFile(path))),
    /kana\.js/,
  );
  const bytes = Buffer.from(
    await (await archive([['test', new TextEncoder().encode('123456789')]])).arrayBuffer(),
  );
  assert.equal(bytes.readUInt32LE(14), 0xcbf43926);
});
test('invalid modes, options and cancellation fail before decoding or starting a worker', async () => {
  for (const options of [
    { mode: 'typo' },
    { spacing: 0 },
    { threshold: 255 },
    { threshold: 0 },
    { threshold: 2.3 },
  ])
    await assert.rejects(recognize(null, options), RangeError);
  for (const options of [
    { left: '富士' },
    { deskew: 1 },
    { onProgress: 1 },
    { mode: 'text', invert: true },
  ])
    await assert.rejects(recognize(null, options), TypeError);
  await assert.rejects(recognize(null, { signal: AbortSignal.abort() }), { name: 'AbortError' });
});
test('both demos link to the live guide and the guide uses the public recognition API', async () => {
  for (const name of ['index.html', 'a4.html', 'README.md'])
    assert.match(await readFile(name, 'utf8'), /developer\.html/);
  for (const name of ['example.html', 'sdk/guide.js']) {
    const source = await readFile(name, 'utf8');
    const api = name === 'sdk/guide.js' ? '../unified/kana.js' : './kana.js';
    assert.ok(source.includes("import { recognize } from '" + api + "'"), name);
    assert.match(source, /await recognize\(/);
  }
});
