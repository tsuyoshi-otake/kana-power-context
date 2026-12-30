import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { characters } from '../web/sentence.js';
import { openSingle } from '../web/models.js';
import { assemble } from '../sdk/files.js';

const source = (path) => readFile(path, 'utf8');

test('the sentence editor treats composed kana and supplementary kanji as single characters', () => {
  assert.deepEqual(characters('あの山。\n𠮷は\u3099'), [
    'あ',
    'の',
    '山',
    '。',
    '\n',
    '𠮷',
    'は\u3099',
  ]);
});

test('the interactive example starts at the actual first byte of the single readout', async () => {
  const html = await source('index.html');
  const models = await openSingle(readFile);
  const first = (await models.load('power_ascii')).readout[0];
  assert.ok(
    html.includes('data-byte="' + first + '" aria-pressed="true">' + String.fromCharCode(first)),
  );
  assert.ok(html.includes('上位64候補'));
  const png = await readFile('docs/ocr-single.png');
  assert.equal(png.readUInt32BE(16), 1600);
  assert.ok((await source('README.md')).includes('](docs/ocr-single.png)'));
});

test('the live guide and README quote the size of both extracted SDKs', async () => {
  const pages = await Promise.all(['developer.html', 'README.md'].map(source));
  for (const single of [true, false]) {
    const files = await assemble(readFile, single);
    const size = files.reduce((total, [, data]) => total + data.length, 0);
    for (const page of pages) assert.ok(page.includes(size.toLocaleString('en-US')));
  }
});

test('the four main pages expose the installed release, the same links and one current section', async () => {
  const { version } = JSON.parse(await source('package.json'));
  for (const path of ['./', 'hand.html', 'a4.html', 'developer.html']) {
    const html = await source(path === './' ? 'index.html' : path);
    const nav = html.split('<nav ')[1].split('</nav>')[0];
    assert.ok(nav.includes('/releases/tag/v' + version));
    assert.equal(nav.match(/aria-current="page"/g).length, 1);
    assert.ok(nav.includes('aria-current="page" href="' + path + '"'));
    for (const label of ['1文字認識', '手書き原稿', 'A4全文OCR', '開発ガイド', 'GitHub'])
      assert.ok(nav.includes(label));
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
    assert.equal(ids.length, new Set(ids).size, path);
  }
});

test('demo and SDK guides link to current README sections and releases', async () => {
  const readme = await source('README.md');
  const headings = new Set(
    [...readme.matchAll(/^## (.+)$/gm)].map((m) => m[1].toLowerCase().replaceAll(' ', '-')),
  );
  const { version } = JSON.parse(await source('package.json'));
  const guides = [
    'index.html',
    'hand.html',
    'a4.html',
    'developer.html',
    'sdk/README.md',
    'sdk/hand/README.md',
  ];
  for (const path of guides) {
    const page = await source(path);
    for (const [, section] of page.matchAll(
      /github\.com\/tsuyoshi-otake\/kana-power-context#([^")\s]+)/g,
    ))
      assert.ok(headings.has(section), path + ' → #' + section);
    for (const [, tag] of page.matchAll(/\/releases\/(?:tag|download)\/v([\d.]+)/g))
      assert.equal(tag, version, path);
  }
  for (const path of ['README.md', 'docs/recognition.md']) {
    const markdown = await source(path);
    for (const [, link] of markdown.matchAll(/\]\(([^\s#)]+)(?:#[^)]*)?\)/g))
      if (!link.includes('://')) await access(resolve(dirname(path), link));
  }
});

test('release pages report the paired external handwriting set, separate from development folds', async () => {
  const { metrics, subsets } = JSON.parse(await source('results/recheck9/letters16/summary.json'));
  const { version } = JSON.parse(await source('package.json'));
  const cer = (record) => ((100 * record.edits) / record.length).toFixed(2) + '%';
  const count = (n) => n.toLocaleString('en-US');
  for (const path of [
    'index.html',
    'hand.html',
    'developer.html',
    'README.md',
    'sdk/hand/README.md',
    'releases/v' + version + '.md',
  ]) {
    const page = await source(path);
    assert.ok(page.includes('Recheck 9'), path);
    assert.ok(page.includes(cer(metrics.recheck)), path);
    assert.ok(page.includes(count(metrics.recheck.length)), path);
    assert.ok(page.includes(count(metrics.recheck.pages) + '枚'), path);
  }
  const hand = await source('hand.html');
  assert.ok(hand.includes(cer(metrics.yomi)));
  for (const { metrics: m } of Object.values(subsets)) assert.ok(hand.includes(cer(m.recheck)));
  const records = (await source('benchmarks/jawildtext/recheck9/paired.csv'))
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(',').map(Number));
  const total = (rows, col) => rows.reduce((acc, row) => acc + row[col], 0);
  const dev = hand.split('<details class="research">')[1].split('</details>')[0];
  for (const rows of [records, records.filter((row) => row[1] === 0)]) {
    assert.ok(dev.includes(count(rows.length) + '枚'));
    assert.ok(dev.includes(cer({ edits: total(rows, 4), length: total(rows, 3) })));
  }
  assert.ok(dev.includes(cer({ edits: total(records, 5), length: total(records, 3) })));
  assert.ok(dev.includes('開発') && dev.includes('5分割'));
});
