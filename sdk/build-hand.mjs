// From the repository root, install esbuild@0.28.2 then run this file.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import assert from 'node:assert/strict';
const esbuild = createRequire(import.meta.url)('esbuild');
const dir = resolve(process.argv[2] || 'run/hand-sdk');
const japanese = process.argv[3] === '--japanese-ctc';
const experiment = process.argv[3] === '--line-refinement';
const pen = process.argv[3] === '--pen-paths';
const fold = Number(process.argv[4] ?? 0);
const files = new Map();
for (const path of [
  'LICENSE.txt',
  'NOTICE.txt',
  'data/TATOEBA-AUTHORS.txt',
  'web/conv.wasm',
  'data/MOZC-LICENSE.txt',
  'data/MOZC-DICTIONARY-NOTICE.txt',
  'web/handwriting/LICENSE.txt',
  'models/packed/terms.bin',
]) {
  files.set(path, await readFile(path));
}
let pin;
if (pen) {
  assert.ok(Number.isInteger(fold) && fold >= 0 && fold < 5, 'Choose fold 0 to 4');
  pin = JSON.parse(await readFile('models/pen/manifest.json'))[fold];
  const bytes = await readFile('models/pen/w' + fold + '.bin');
  assert.equal(createHash('sha256').update(bytes).digest('hex'), pin);
  files.set('models/packed/pen.bin', bytes);
}
if (japanese || pen) {
  const { config } = await import('../ocr/hand-ctc-config.js');
  for (const [name, expected] of [
    ['hand-ctc', config.line],
    ['hand-ink', config.mask],
  ]) {
    const path = 'models/packed/' + name + '.bin';
    const bytes = await readFile(path);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), expected);
    files.set(path, bytes);
  }
}
const manifest = JSON.parse(await readFile('web/packed.json'));
delete manifest.long;
files.set('web/packed.json', Buffer.from(JSON.stringify(manifest)));
for (const name of ['fold5', 'hi_5', 'power_ascii', 'language', 'cloze']) {
  const path = 'models/packed/' + name + '.kpc';
  const bytes = await readFile(path);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), manifest[name].sha256);
  files.set(path, bytes);
}
const labels = JSON.parse(await readFile('data/KanjiDNN_v4_classes.json'));
assert.equal(labels.pop(), 'REJECT');
assert.equal(labels.length, 6540);
const codes = [];
let prev = 0;
for (const ch of labels) {
  const point = ch.codePointAt(0);
  assert.equal(ch, String.fromCodePoint(point));
  assert.ok(point <= 0x10ffff);
  if (point > prev && point - prev <= 255) codes.push(point - prev);
  else codes.push(0, point >>> 16, (point >>> 8) & 255, point & 255);
  prev = point;
}
files.set('data/classes.bin', Buffer.from(codes));
const result = await esbuild.build({
  entryPoints: [
    pen
      ? 'sdk/hand/pen.js'
      : japanese
        ? 'sdk/hand/japanese.js'
        : experiment
          ? 'sdk/hand/experimental.js'
          : 'sdk/hand/reader.js',
  ],
  define: pen ? { PEN_DIGEST: JSON.stringify(pin) } : {},
  write: false,
  format: 'esm',
  target: 'es2022',
  bundle: true,
  minify: true,
  charset: 'utf8',
  legalComments: 'none',
  plugins: [
    {
      name: 'stable-imports',
      setup(build) {
        build.onResolve({ filter: /\.js\?v=\d+$/ }, (a) => ({
          path: resolve(a.resolveDir, a.path.split('?')[0]),
        }));
      },
    },
  ],
});
files.set('web/reader.mjs', result.outputFiles[0].contents);
const bytes = () => [...files.values()].reduce((n, b) => n + b.length, 0);
console.log('Model assets, reader and notices', bytes());
for (const name of ['index.html', 'worker.mjs', 'README.md', 'web/boxes.mjs', 'web/reader.d.mts']) {
  files.set(name, await readFile('sdk/hand/' + name));
}
if (experiment) {
  const doc = files.get('README.md').toString().replace('2,373,529', '2,559,885');
  files.set(
    'README.md',
    Buffer.from(
      '# 横書きの文字列を再判定する実験版\n\n英数字交じりの行を再判定します。追加のモデルは、英数字の認識器と同じ単文字データから合成した行で学習しました。以下の公開デモと評価条件のリンクは正式版です。\n\n' +
        doc,
    ),
  );
}
if (japanese) {
  const doc = files.get('README.md').toString().replace('2,373,529', '3,346,557');
  files.set(
    'README.md',
    Buffer.from(
      '# 日本語の行認識と筆跡抽出の実験版\n\n横書きの行を複数の倍率で読み、前後の文字と位置から候補を選びます。背景と筆跡が紛らわしい原稿では、筆跡を抽出し直します。薄い字や短い行が消える場合があります。以下の公開デモと評価条件のリンクは正式版です。\n\n' +
        doc,
    ),
  );
}
if (pen) {
  const modelBytes = [...files.entries()]
    .filter(([path]) => path.startsWith('models/'))
    .reduce((sum, [, data]) => sum + data.length, 0);
  // Three power-compressed heads are embedded in the JS bundle. Count their
  // decoded payloads alongside the files in models/packed.
  let embedded = 0;
  for (const name of ['latin', 'position', 'strip']) {
    const { encoded } = await import('../ocr/hand-' + name + '-data.js');
    embedded += Buffer.from(encoded, 'base64').length;
  }
  const doc = files
    .get('README.md')
    .toString()
    .replace('2,373,529', (modelBytes + embedded).toLocaleString('en-US'))
    .replace('JaWildTextの原稿と正解文は学習に使っていません。', '');
  files.set(
    'README.md',
    Buffer.from(
      '# 実筆の行認識と文字の分割・結合を学習した実験版（fold ' +
        fold +
        '）\n\nJaWildText のうち、評価する書き手を除いた原稿で学習しました。横書きと縦書きの候補を、文字の境界と一緒に選びます。評価値は5分割の予測を集めた全画像の平均で、このファイル単体の結果とは異なります。以下の公開デモへのリンクは正式版です。\n\n' +
        doc,
    ),
  );
  files.set(
    'NOTICE.txt',
    Buffer.concat([files.get('NOTICE.txt'), await readFile('models/pen/NOTICE.txt')]),
  );
}
const total = bytes();
assert.ok(
  total <= (japanese || pen ? 4000000 : 3000000),
  'SDK exceeds uncompressed budget, got ' + total,
);
// Never overwrite a caller-supplied directory or include stale files.
await mkdir(dirname(dir), { recursive: true });
await mkdir(dir);
for (const [name, data] of files) {
  const dest = join(dir, name);
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, data, { flag: 'wx' });
  console.log(data.length, name);
}
console.log('Total', total);
