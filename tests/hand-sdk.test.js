import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { assembleHand, handSource } from '../sdk/hand-files.js';
import { archive } from '../sdk/archive.js';
import { createHandwritingReader as openSite } from '../web/hand-sdk.mjs';
import { createHandwritingReader as openDownload } from '../sdk/hand/web/reader.mjs';
import { installInk, latin, position, review, strip } from '../ocr/ink-bundle.js';
import { opticalHead } from '../ocr/hand-review-data.js';

const files = await assembleHand(readFile);
const entries = new Map(files.map(([name, bytes]) => [name.slice('kana-power-hand/'.length), bytes]));
const total = files.reduce((n, [, bytes]) => n + bytes.length, 0);

test('the Recheck 9 ZIP keeps all required files and both 9 MB size limits', async () => {
  assert.equal(files.length, 37);
  assert.ok(files.every(([name]) => name.startsWith('kana-power-hand/')));
  assert.equal(entries.size, files.length);
  assert.equal(new Set([...entries.keys()].map(handSource)).size, files.length);
  assert.ok(total <= 9_000_000);
  assert.ok((await archive(files)).size <= 9_000_000);
  for (const path of [
    'LICENSE.txt', 'NOTICE.txt', 'data/TATOEBA-AUTHORS.txt', 'data/MOZC-LICENSE.txt',
    'data/MOZC-DICTIONARY-NOTICE.txt', 'web/handwriting/LICENSE.txt', 'models/pen/NOTICE.txt',
  ]) assert.ok(entries.get(path)?.length, path);
});

test('the shipped reader and inference files match the measured Recheck 9 build', async () => {
  const sums = await readFile('results/recheck9/sdk.sha256', 'utf8');
  const installed = new Map(entries);
  for (const line of sums.trim().split(/\r?\n/)) {
    const path = line.slice(68);
    assert.ok(installed.has(path), path);
    // Current documentation, example UI and attribution text may change.
    if (!['README.md', 'index.html', 'NOTICE.txt', 'models/pen/NOTICE.txt'].includes(path)) {
      const hash = createHash('sha256').update(installed.get(path)).digest('hex');
      assert.equal(hash, line.slice(0, 64), path);
    }
    installed.delete(path);
  }
  assert.equal(installed.size, 0);
  installInk(gunzipSync(entries.get('models/packed/ink-base.bin.gz')));
  assert.equal(review, opticalHead);
  for (const [head, bundled] of Object.entries({ latin, position, strip })) {
    const { encoded } = await import('../ocr/hand-' + head + '-data.js');
    assert.equal(bundled, encoded, head);
  }
});

test('published size and CER match the release and the 16-page test', async () => {
  // The standalone hand archive is retained in v1.1.0 for existing applications.
  const { metrics } = JSON.parse(await readFile('results/recheck9/letters16/summary.json', 'utf8'));
  const cer = (100 * metrics.recheck.edits / metrics.recheck.length).toFixed(2) + '%';
  for (const page of ['hand.html', 'developer.html', 'README.md', 'releases/v1.1.0.md']) {
    const text = await readFile(page, 'utf8');
    assert.ok(text.includes(total.toLocaleString('en-US')), page + ' byte count');
    assert.ok(text.includes(cer), page + ' CER');
  }
  for (const name of ['index.html', 'README.md']) {
    const text = new TextDecoder().decode(entries.get(name));
    assert.ok(text.includes((total / 1e6).toFixed(2) + ' MB'), name);
    assert.ok(text.includes(cer), name);
  }
});

// Each reader expands its own inference buffers. Release the reference
// after each case, especially on memory-constrained runners.
async function readMember(path) {
  const bytes = entries.get(path);
  assert.ok(bytes, path);
  return bytes;
}
const blank = new Uint8ClampedArray(128 * 64 * 4).fill(255);
const expected = { kind: 'text', vertical: false, text: '', lines: [] };

test('the Recheck 9 ZIP is self-contained for pages and vertical lines', async () => {
  const reader = await openDownload(readMember);
  assert.deepEqual(reader(blank, 128, 64), expected);
  assert.deepEqual(reader.line(blank, 64, 128, true), { ...expected, vertical: true });
});

test('the Pages worker resolves the same handwriting assets', async () => {
  const site = await openSite(readFile);
  assert.deepEqual(site(blank, 128, 64), expected);
});

test('the standalone hand SDK supports direct line inference', async () => {
  const direct = await openDownload(readMember, { mode: 'direct' });
  assert.deepEqual(direct.line(blank, 128, 64), expected);
});

test('the hand SDK download rejects a mismatched reader or compressed model', async () => {
  for (const path of ['web/reader.mjs', 'models/pen/focus0.bin', 'models/packed/lexicon.bin.gz']) {
    const read = (file) => file === handSource(path) ? new Uint8Array(0) : readFile(file);
    await assert.rejects(assembleHand(read), (err) => err.message.includes(path));
  }
});
