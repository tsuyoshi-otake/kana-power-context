// Run after sdk/build-hand.mjs. Export only the layers used by the direct path.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { restoreWords, restorePhrases } from './hand/restore-tables.js';
import { gzipSync, gunzipSync } from 'node:zlib';
import assert from 'node:assert/strict';
const esbuild = createRequire(import.meta.url)('esbuild');
if (process.argv.length < 4)
  throw Error('node sdk/build-direct.mjs FULL_SDK_DIR OUTPUT_DIR [FOLD]');
const [full, out] = process.argv.slice(2, 4).map((x) => resolve(x));
const fold = Number(process.argv[4] ?? 0);
assert(Number.isInteger(fold) && fold >= 0 && fold < 5);
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const from = (path) => readFile(join(full, path));
const files = new Map();
const visionPath = 'models/pen/vision' + fold + '.bin';
const ctxPath = 'models/pen/context' + fold + '.bin';
const phrases = 'models/pen/ng' + fold + '.bin';
const seq = 'models/pen/seq' + fold + '.bin';
for (const name of [
  'web/conv.wasm',
  'models/packed/power_ascii.kpc',
  'data/classes.bin',
  'models/packed/terms.bin.gz',
  'models/packed/lexicon.bin.gz',
  'models/packed/hand-ctc.bin.gz',
  seq,
  ctxPath,
  visionPath,
  phrases + '.gz',
])
  files.set(name, await from(name));
const w = await readFile('models/pen/w' + fold + '.bin'),
  t = await readFile('models/pen/tune' + fold + '.bin');
assert.equal(sha(w), JSON.parse(await readFile('models/pen/manifest.json'))[fold]);
assert.equal(sha(t), JSON.parse(await readFile('models/pen/tune' + fold + '.json')).sha);
assert.equal(
  sha(gunzipSync(files.get(seq))),
  JSON.parse(await readFile('models/pen/seq' + fold + '.json')).sha,
);
const originalPhrases = await readFile(phrases + '.gz');
assert.equal(
  sha(originalPhrases),
  JSON.parse(await readFile('models/pen/ng' + fold + '.json')).sha,
);
assert(gunzipSync(originalPhrases).equals(restorePhrases(gunzipSync(files.get(phrases + '.gz')))));
assert.equal(
  sha(restoreWords(gunzipSync(files.get('models/packed/lexicon.bin.gz')))),
  'c7659df9de1147df938719e1c0b926af318367e0cfe1675bab74ed8d845bbe6c',
);
assert.equal(
  sha(gunzipSync(files.get(visionPath))),
  JSON.parse(await readFile(visionPath.slice(0, -4) + '.json')).sha,
);
assert.equal(
  sha(gunzipSync(files.get(ctxPath))),
  JSON.parse(await readFile(ctxPath.slice(0, -4) + '.json')).sha,
);
assert.equal(w.readUInt32LE(4), 257344);
assert.equal(w.readUInt32LE(8), 39000);
assert.equal(t.length, 380892);
const direct = Buffer.concat([
  w.subarray(12, 12 + 257344 + 39000),
  t.subarray(4, 1084 + 215912),
  t.subarray(364692),
]);
assert.equal(direct.length, 529536);
files.set('models/pen/line.bin.gz', gzipSync(direct, { level: 9 }));
const assets = Object.fromEntries([...files].map(([k, v]) => [k, sha(v)]));
const build = await esbuild.build({
  entryPoints: ['sdk/hand/direct.js'],
  define: {
    VISION_PATH: JSON.stringify(visionPath),
    CTX_PATH: JSON.stringify(ctxPath),
    PHRASES_PATH: JSON.stringify(phrases),
    ASSET_HASHES: JSON.stringify(assets),
    SEQUENCE_PATH: JSON.stringify(seq),
  },
  write: false,
  format: 'esm',
  target: 'es2022',
  bundle: true,
  minify: true,
  charset: 'utf8',
  legalComments: 'none',
  plugins: [
    {
      name: 'direct-dependencies',
      setup(build) {
        build.onResolve({ filter: /\.js(\?v=\d+)?$/ }, (a) => ({
          path: resolve(a.resolveDir, a.path.split('?')[0]),
          sideEffects: false,
        }));
      },
    },
  ],
});
files.set('web/reader.mjs', build.outputFiles[0].contents);
for (const name of [
  'LICENSE.txt',
  'NOTICE.txt',
  'data/TATOEBA-AUTHORS.txt',
  'data/MOZC-LICENSE.txt',
  'data/MOZC-DICTIONARY-NOTICE.txt',
  'web/handwriting/LICENSE.txt',
  'models/pen/NOTICE.txt',
  'web/boxes.mjs',
])
  files.set(name, await from(name));
let html = (await from('index.html'))
  .toString()
  .replace(/<option value="(hybrid|previous)">.*<\/option>\n/g, '')
  .replace('<option value="direct">', '<option selected value="direct">')
  .replace('併用版 約8.91 MB · 全文スコア 91.39%', '行認識版 約5.22 MB · 全文スコア 82.49%')
  .replace('<h1>手書き原稿の読み取り</h1>', '<h1>手書き原稿の行認識</h1>');
assert(!html.includes('option value="hybrid"') && html.includes('selected value="direct"'));
files.set('index.html', Buffer.from(html));
files.set(
  'worker.mjs',
  Buffer.from((await from('worker.mjs')).toString().replace("mode = 'hybrid'", "mode = 'direct'")),
);
files.set(
  'web/reader.d.mts',
  Buffer.from(
    (await from('web/reader.d.mts')).toString().replace(/options\?: \{[^}]+}/, "options?: { rescore?: boolean; mode?: 'direct' }"),
  ),
);
files.set('README.md', await readFile('sdk/hand/DIRECT.md'));
const bytes = [...files.values()].reduce((n, b) => n + b.length, 0);
assert(bytes <= 8000000);
await mkdir(out);
for (const [name, data] of files) {
  const dest = join(out, name);
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, data, { flag: 'wx' });
  console.log(data.length, name);
}
console.log('Total', bytes);
