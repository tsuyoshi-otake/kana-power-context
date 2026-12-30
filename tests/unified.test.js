import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { recognize } from '../unified/kana.js';
import { recognizePixels } from '../unified/engine.js';
import { addSuggestions } from '../unified/review.js';
import { assembleUnified } from '../sdk/unified-files.js';
import { archive } from '../sdk/archive.js';

function mountain() {
  const data = new Uint8ClampedArray(120 * 120 * 4).fill(255);
  for (let y = 14; y < 98; y++)
    for (let x = 22; x < 98; x++)
      if ((y < 93 && Math.abs(x - 59) < 3) || y > 91 || (y > 45 && (x < 28 || x > 91)))
        data.fill(0, 4 * (y * 120 + x), 4 * (y * 120 + x) + 3);
  return { width: 120, height: 120, data };
}

test('the standalone unified SDK reuses its assets and runs the same engine within 9 MB', async () => {
  const entries = await assembleUnified(readFile);
  assert.ok(entries.reduce((n, [, data]) => n + data.length, 0) <= 9_000_000);
  assert.ok((await archive(entries)).size <= 9_000_000);
  const files = new Map(entries.map(([name, data]) => [name.slice('kana-unified/'.length), data]));
  assert.equal(files.size, entries.length);
  for (const name of ['example.html', 'README.md', 'kana.js', 'kana.d.ts', 'LICENSE.txt',
    'NOTICE.txt', 'models/pen/NOTICE.txt', 'web/handwriting/LICENSE.txt', 'web/conv.wasm'])
    assert.ok(files.get(name)?.length, name);
  const packed = [...files.keys()].filter((name) => name.endsWith('.kpc'));
  assert.equal(packed.length, 6);
  assert.equal(new Set(packed.map((p) => p.split('/').at(-1))).size, 6);
  const binary = files.get('unified/engine.bin');
  const sha = createHash('sha256').update(binary).digest('hex');
  assert.ok(new TextDecoder().decode(files.get('unified/engine.js')).includes(sha));
  const offline = await import('data:text/javascript;base64,' + gunzipSync(binary).toString('base64'));
  const opts = { mode: 'single', left: '富士', right: 'に登る' };
  const expected = await recognizePixels(mountain(), opts, readFile);
  assert.equal(expected.text, '山');
  assert.equal(expected.context, true);
  const seen = new Set();
  const actual = await offline.recognizePixels(mountain(), opts, (path) => {
    assert.ok(files.has(path), path);
    assert.ok(!seen.has(path), 'duplicate read ' + path);
    seen.add(path);
    return files.get(path);
  });
  assert.deepEqual(actual, expected);
});

test('a second reading is optional and cannot silently edit the page or nearby context', async () => {
  const box = { x: 0, y: 0, width: 120, height: 120 };
  const make = (text) => ({ text, plain: text, confidence: 0.2, box, candidates: [text, '川'] });
  const page = { text: '山田2円\n山山', lines: ['山田2円', '山山'].map((text) =>
    ({ text, characters: [...text].map(make) })) };
  const calls = [];
  let loaded = 0;
  await addSuggestions(page, mountain(), async () => {
    loaded++;
    return (_, { left, right }) => {
      calls.push([left, right]);
      return { text: '川', plain: '川' };
    };
  });
  assert.equal(loaded, 1);
  assert.deepEqual(calls, [['', '田2円'], ['', '山'], ['山', '']]);
  assert.equal(page.reviewed, 3);
  assert.equal(page.suggestions, 3);
  assert.equal(page.text, '山田2円\n山山');
  assert.deepEqual(page.lines[0].characters[0].candidates, ['山', '川']);
  assert.equal(page.lines[0].characters[0].suggestion, '川');
  for (const ch of page.lines[0].characters.slice(1)) assert.equal(ch.suggestion, undefined);
  for (const line of page.lines) assert.equal(line.characters.map((c) => c.text).join(''), line.text);
});

test('skip blank pages, protect form mode and reject incompatible options before decoding', async () => {
  const blank = mountain();
  blank.data.fill(255);
  const empty = await recognizePixels(blank, {}, readFile);
  assert.equal(empty.engine, 'text');
  assert.equal(empty.text, '');
  assert.equal(empty.reviewed, 0);
  await assert.rejects(recognizePixels(blank, { mode: 'form' }, readFile), /罫線/);
  await assert.rejects(recognize(null, { mode: 'missing' }), RangeError);
  await assert.rejects(recognize(null, { mode: 'hand', left: '富士' }), TypeError);
  await assert.rejects(recognize(null, { signal: AbortSignal.abort() }), { name: 'AbortError' });
});

test('published auto checks distinguish routing from OCR and count only accepted text', async () => {
  const json = async (file) => JSON.parse(await readFile('results/' + file + '.json'));
  const routes = await json('unified/route');
  assert.equal(routes.pages.length, routes.total);
  assert.equal(routes.pages.filter((row) => row.expected === row.engine).length, routes.matches);
  assert.equal(routes.matches, 91);
  const { pages, summary } = await json('unified/print');
  const baselines = (await json('ocr-print-comparison')).pages.concat((await json('ocr-print')).pages);
  assert.equal(new Set(pages.map((page) => page.sha256)).size, 18);
  assert.equal(summary.characters, 2395);
  assert.equal(summary.edits, 0);
  for (const page of pages) {
    const old = baselines.find((b) => b.sha256 === page.sha256);
    assert.equal(page.engine, 'text');
    assert.equal(page.text, old.kana.join('\n'));
    assert.equal(page.edits, old.edits);
    assert.equal(page.characters, old.characters);
  }
  const hand = await json('unified/hand');
  const prior = (await readFile('results/recheck9/letters16/paired.csv', 'utf8'))
    .split(/\r?\n/).filter((s) => s.startsWith('recheck,')).map((s) => s.split(','));
  assert.equal(new Set(hand.pages.map((p) => p.id)).size, prior.length);
  const total = (field) => hand.pages.reduce((sum, p) => sum + Number(p[field]), 0);
  assert.equal(total('errors'), hand.summary.edits);
  assert.equal(total('n'), hand.summary.characters);
  assert.equal(total('exact'), hand.summary.exact);
  for (const field of ['reviewed', 'suggestions', 'improved', 'neutral', 'worse', 'allAppliedErrors'])
    assert.equal(total(field), hand.summary[field]);
  for (const page of hand.pages) {
    const old = prior.find((row) => +row[1] === page.id);
    assert.equal(page.engine, 'hand');
    assert.equal(page.exact, true);
    assert.equal(page.n, +old[5]);
    assert.equal(page.errors, +old[6]);
    assert.equal(page.improved + page.worse + page.neutral, page.suggestions);
    assert.ok(page.suggestions <= page.reviewed && page.reviewed <= 48);
  }
});

test('the release, README and developer guide advertise both SDKs with the correct sizes', async () => {
  const { version } = JSON.parse(await readFile('package.json', 'utf8'));
  const tag = 'v' + version;
  const files = await assembleUnified(readFile);
  const size = files.reduce((n, [, bytes]) => n + bytes.byteLength, 0).toLocaleString('en-US');
  const notes = 'releases/' + tag + '.md';
  const origin = 'https://github.com/tsuyoshi-otake/kana-power-context/releases/download/' + tag;
  for (const path of ['README.md', 'developer.html', notes]) {
    const text = await readFile(path, 'utf8');
    assert.ok(text.includes(size), path + ' unified byte count');
    for (const name of ['kana-single-print.zip', 'kana-unified.zip'])
      assert.ok(text.includes(origin + '/' + name), path + ' → ' + name);
  }
});
