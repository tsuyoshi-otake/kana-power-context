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
const pen = !process.argv[3] || process.argv[3] === '--pen-paths';
assert.ok(japanese || experiment || pen, 'Choose --pen-paths, --japanese-ctc or --line-refinement');
const sync = process.argv[2] === '--sync';
if (sync) assert.equal(process.argv.length, 3, 'Use --sync alone to refresh the published reader');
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
const penPath = 'models/pen/w' + fold + '.bin';
let pin;
if (pen) {
  assert.ok(Number.isInteger(fold) && fold >= 0 && fold < 5, 'Choose fold 0 to 4');
  pin = JSON.parse(await readFile('models/pen/manifest.json'))[fold];
  const bytes = await readFile(penPath);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), pin);
  files.set(penPath, bytes);
  files.set('models/pen/NOTICE.txt', await readFile('models/pen/NOTICE.txt'));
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
  define: pen ? { PEN_DIGEST: JSON.stringify(pin), PEN_PATH: JSON.stringify(penPath) } : {},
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
if (!pen || fold !== 0) {
  // Reference builds are for reproduction, not the published fold 0 distribution.
  const name = pen ? '書き手分離評価の組 ' + fold : japanese ? '日本語CTC' : '英数字の再認識';
  files.set(
    'README.md',
    Buffer.from(
      '# 比較用ビルド（' +
        name +
        '）\n\n再現手順はリポジトリの benchmarks/jawildtext/README.md を参照してください。\n',
    ),
  );
}
const total = bytes();
assert.ok(
  total <= (japanese || pen ? 4000000 : 3000000),
  'SDK exceeds uncompressed budget, got ' + total,
);
// Keep Pages, downloaded ZIPs and the independently built SDK byte-identical.
if (sync) {
  const digests = [...files.keys()]
    .sort()
    .map((path) => createHash('sha256').update(files.get(path)).digest('hex') + '  ' + path + '\n');
  await writeFile('web/hand-sdk.mjs', files.get('web/reader.mjs'));
  await writeFile('data/classes.bin', files.get('data/classes.bin'));
  await writeFile('benchmarks/jawildtext/sdk-sha256.txt', digests.join(''));
  console.log('Published reader, class table and checksums refreshed locally', total);
} else {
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
}
