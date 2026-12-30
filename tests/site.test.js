import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, readdir, readFile } from 'node:fs/promises';
import { basename, dirname, relative, resolve, sep } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { characters } from '../web/sentence.js';
import { openSingle } from '../sdk/print/web/models.js';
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
  const models = await openSingle((path) => readFile('sdk/print/' + path));
  const first = (await models.load('power_ascii')).readout[0];
  assert.ok(
    html.includes('data-byte="' + first + '" aria-pressed="true">' + String.fromCharCode(first)),
  );
  assert.ok(html.includes('上位64候補'));
  const readme = await source('README.md');
  for (const path of ['docs/ocr-single.png', 'docs/ocr-print.png']) {
    const png = await readFile(path);
    assert.equal(png.readUInt32BE(16), 1600);
    assert.ok(readme.includes('](' + path + ')'));
  }
});

test('the print SDK download matches the demo files, their digests and advertised sizes', async () => {
  const name = 'kana-single-print.zip';
  const url = 'downloads/' + name;
  const zip = await readFile(url);
  const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
  assert.equal((await source(url + '.sha256')).trim(), sha256(zip) + '  ' + name);
  assert.equal(zip.length, 909157);

  const root = 'sdk/print';
  const manifest = JSON.parse(await source(root + '/web/single.json'));
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const paths = new Set(
    entries
      .filter((entry) => entry.isFile())
      .map((entry) => relative(root, resolve(entry.parentPath, entry.name)).split(sep).join('/')),
  );
  assert.equal(zip.readUInt16LE(zip.length - 12), paths.size);
  let offset = 0;
  let extracted = 0;
  while (zip.readUInt32LE(offset) === 0x04034b50) {
    const method = zip.readUInt16LE(offset + 8);
    const end = offset + 30 + zip.readUInt16LE(offset + 26);
    const member = zip.toString('utf8', offset + 30, end);
    assert.ok(member.startsWith('kana-single/'));
    const path = member.slice('kana-single/'.length);
    assert.ok(paths.delete(path), path);
    const bytes = await readFile(root + '/' + path);
    if (path.endsWith('.kpc')) assert.equal(sha256(bytes), manifest[basename(path, '.kpc')].sha256);
    const start = end + zip.readUInt16LE(offset + 28);
    const payload = zip.subarray(start, start + zip.readUInt32LE(offset + 18));
    assert.ok(method === 8 || method === 0);
    assert.deepEqual(method === 8 ? inflateRawSync(payload) : payload, bytes, path);
    extracted += bytes.length;
    offset = start + payload.length;
  }
  assert.equal(paths.size, 0);
  assert.equal(extracted, 935304);
  for (const page of ['index.html', 'developer.html', 'README.md']) {
    const content = await source(page);
    assert.ok(content.includes(url), page);
    assert.ok(content.includes(extracted.toLocaleString('en-US')), page);
    if (page !== 'index.html') assert.ok(content.includes(zip.length.toLocaleString('en-US')), page);
  }
});

test('the live guide and README retain the sizes of both released SDKs', async () => {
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
    const active = path === 'hand.html' ? 'a4.html' : path;
    assert.ok(nav.includes('aria-current="page" href="' + active + '"'));
    assert.equal(nav.includes('href="hand.html"'), false);
    for (const label of ['1文字認識', '全文OCR', '開発ガイド', 'GitHub'])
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
    for (const [link, tag] of page.matchAll(/\/releases\/(?:tag|download)\/v([\d.]+)/g)) {
      if (path === 'developer.html' && link === '/releases/tag/v1.1.0') {
        assert.ok(page.includes(link + '">旧版の配布先'));
      } else assert.equal(tag, version, path);
    }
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
