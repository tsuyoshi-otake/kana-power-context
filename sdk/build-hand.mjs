import { handSource } from './hand-files.js';
import { packInk, inkModules } from './pack-ink.mjs';
import { packWords, packPhrases } from './pack-tables.mjs';
import { gzipSync, gunzipSync } from 'node:zlib';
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
let pin, inkPin, tunePin, sequencePin, phrasesPin;
const extraPins = {};
const visionPath = 'models/pen/vision' + fold + '.bin';
const focusPath = 'models/pen/focus' + fold + '.bin';
const gapPath = 'models/pen/gap' + fold + '.bin';
const ctxPath = 'models/pen/context' + fold + '.bin';
const detailPath = 'models/pen/detail' + fold + '.bin';
const phrasesPath = 'models/pen/ng' + fold + '.bin';
const sequencePath = 'models/pen/seq' + fold + '.bin';
const tunePath = 'models/pen/tune' + fold + '.bin';
const inkPath = 'models/pen/ink' + fold + '.bin';
if (pen) {
  assert.ok(Number.isInteger(fold) && fold >= 0 && fold < 5, 'Choose fold 0 to 4');
  pin = JSON.parse(await readFile('models/pen/manifest.json'))[fold];
  const bytes = await readFile(penPath);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), pin);
  const lexicon = await readFile('models/packed/lexicon.bin');
  assert.equal(
    createHash('sha256').update(lexicon).digest('hex'),
    'c7659df9de1147df938719e1c0b926af318367e0cfe1675bab74ed8d845bbe6c',
  );
  files.set('models/packed/lexicon.bin.gz', packWords(lexicon));
  tunePin = JSON.parse(await readFile('models/pen/tune' + fold + '.json')).sha;
  const tuning = await readFile(tunePath);
  assert.equal(createHash('sha256').update(tuning).digest('hex'), tunePin);
  for (const path of [ctxPath, detailPath, visionPath]) {
    const data = await readFile(path);
    const digest = JSON.parse(await readFile(path.slice(0, -4) + '.json')).sha;
    assert.equal(createHash('sha256').update(data).digest('hex'), digest);
    extraPins[path] = digest;
    files.set(path, gzipSync(data, { level: 9 }));
  }
  const focus = await readFile(focusPath);
  extraPins[focusPath] = JSON.parse(await readFile(focusPath.slice(0, -4) + '.json')).sha256;
  assert.equal(createHash('sha256').update(focus).digest('hex'), extraPins[focusPath]);
  files.set(focusPath, gzipSync(focus, { level: 9 }));
  const gap = await readFile(gapPath);
  extraPins[gapPath] = JSON.parse(await readFile(gapPath.slice(0, -4) + '.json')).sha;
  assert.equal(createHash('sha256').update(gap).digest('hex'), extraPins[gapPath]);
  files.set(gapPath, gzipSync(gap, { level: 9 }));
  const sequence = await readFile(sequencePath);
  sequencePin = JSON.parse(await readFile('models/pen/seq' + fold + '.json')).sha;
  assert.equal(createHash('sha256').update(sequence).digest('hex'), sequencePin);
  const codedSequence = gzipSync(sequence, { level: 9 });
  extraPins[sequencePath] = createHash('sha256').update(codedSequence).digest('hex');
  files.set(sequencePath, codedSequence);
  const phrases = await readFile(phrasesPath + '.gz');
  phrasesPin = JSON.parse(await readFile('models/pen/ng' + fold + '.json')).sha;
  assert.equal(createHash('sha256').update(phrases).digest('hex'), phrasesPin);
  const compactPhrases = packPhrases(gunzipSync(phrases));
  phrasesPin = createHash('sha256').update(compactPhrases).digest('hex');
  files.set(phrasesPath + '.gz', compactPhrases);
  files.set(tunePath + '.gz', gzipSync(tuning, { level: 9 }));
  files.set(penPath + '.gz', gzipSync(bytes, { level: 9 }));
  const terms = 'models/packed/terms.bin';
  files.set(terms + '.gz', gzipSync(files.get(terms), { level: 9 }));
  files.delete(terms);
  inkPin = JSON.parse(await readFile('models/pen/ink.json'))[fold].sha;
  const extra = await readFile(inkPath);
  assert.equal(createHash('sha256').update(extra).digest('hex'), inkPin);
  files.set(inkPath, gzipSync(extra, { level: 9 }));
  const entry = 'data/related.txt.gz';
  const dictionary = gzipSync(await readFile('data/related.txt'), { level: 9 });
  files.set(entry, dictionary);
  extraPins[entry] = createHash('sha256').update(dictionary).digest('hex');
  packInk(files, extraPins);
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
    if (pen) files.set(path + '.gz', gzipSync(bytes, { level: 9 }));
    else files.set(path, bytes);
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
  define: pen
    ? {
        FOCUS_PATH: JSON.stringify(focusPath),
        GAP_PATH: JSON.stringify(gapPath),
        EXTRA_PINS: JSON.stringify(extraPins),
        VISION_PATH: JSON.stringify(visionPath),
        CTX_PATH: JSON.stringify(ctxPath),
        DETAIL_PATH: JSON.stringify(detailPath),
        PHRASES_DIGEST: JSON.stringify(phrasesPin),
        PHRASES_PATH: JSON.stringify(phrasesPath),
        SEQUENCE_DIGEST: JSON.stringify(sequencePin),
        SEQUENCE_PATH: JSON.stringify(sequencePath),
        TUNE_DIGEST: JSON.stringify(tunePin),
        TUNE_PATH: JSON.stringify(tunePath),
        INK_DIGEST: JSON.stringify(inkPin),
        INK_PATH: JSON.stringify(inkPath),
        PEN_DIGEST: JSON.stringify(pin),
        PEN_PATH: JSON.stringify(penPath),
      }
    : {},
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
        if (pen) inkModules(build);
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
  total <= (pen ? 9000000 : japanese ? 5000000 : 3000000),
  'SDK exceeds uncompressed budget, got ' + total,
);
// Keep Pages, downloaded ZIPs and the independently built SDK byte-identical.
if (sync) {
  const digests = [...files.keys()]
    .sort()
    .map((path) => createHash('sha256').update(files.get(path)).digest('hex') + '  ' + path + '\n');
  const targets = new Set();
  for (const [path, data] of files) {
    const dest = handSource(path);
    assert.ok(!targets.has(dest), 'Duplicate asset: ' + dest);
    targets.add(dest);
    if (dest.startsWith('models/recheck9/') || path === 'web/reader.mjs' || path === 'data/classes.bin') {
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, data);
    }
  }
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
