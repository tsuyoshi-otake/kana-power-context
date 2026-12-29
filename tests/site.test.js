import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
