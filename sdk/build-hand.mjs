// From the repository root, install esbuild@0.28.2 then run this file.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import assert from 'node:assert/strict';
const esbuild = createRequire(import.meta.url)('esbuild');
const dir = resolve(process.argv[2] || 'run/hand-sdk');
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
  entryPoints: ['sdk/hand/reader.js'],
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
const total = bytes();
assert.ok(total <= 3000000, 'SDK exceeds three million uncompressed bytes, got ' + total);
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
