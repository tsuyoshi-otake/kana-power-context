// Opt-in evaluation build. The release SDK, online demo and full-page OCR do
// not depend on the minifier or the new worker.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pack } from '../src/pack.mjs';
import { table } from '../web/models.js';
import { unpack as original } from '../web/packed.js';
import { unpack } from './refined-unpack.js';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { singleFiles, singlePath, verifiedEntries } from './files.js';
import { archive } from './archive.js';

const swap = new Map([
  ['sdk/single.js', 'sdk/strokes.js'],
  ['sdk/single.d.ts', 'sdk/strokes.d.ts'],
  ['sdk/single.html', 'sdk/refined.html'],
  ['web/worker.js', 'web/single-worker.js'],
  ['sdk/single.md', 'sdk/refined.md'],
]);
const sources = [
  ...singleFiles.filter((p) => p !== 'web/character.js').map((p) => swap.get(p) ?? p),
  'web/refine.js',
  'web/recheck-single.js',
];
const outputs = new Map([...swap].map(([a, b]) => [b, a]));
const root = new URL('../', import.meta.url);

export async function assembleRefined(read) {
  const entries = await verifiedEntries(read, sources, (p) => singlePath(outputs.get(p) ?? p));
  const [[, adapter], [, channels]] = await verifiedEntries(
    read,
    ['sdk/refined-unpack.js', 'sdk/channels.bin'],
    (p) => p,
  );
  assert.equal(channels.length, 2416);
  // Recode only the verified image assets. Older bundles and the ordinary
  // packer keep their original probability tables and byte layout.
  const manifest = entries.find(([path]) => path.endsWith('/web/single.json'));
  const meta = JSON.parse(new TextDecoder().decode(manifest[1]));
  const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
  for (const entry of entries) {
    const key = entry[0].match(/\/single\/(\w+)\.kpc$/)?.[1];
    if (!key) continue;
    assert.equal(digest(entry[1]), meta[key].sha256);
    const weights = await original(entry[1], table);
    if (key === 'fold5') weights.response = new Uint8Array(channels);
    const recoded = pack(weights, true, 'floats');
    const decoded = await unpack(recoded, table);
    assert.deepEqual(decoded, weights);
    for (const [k, v] of Object.entries(weights)) {
      const raw = (x) => Buffer.from(x.buffer, x.byteOffset, x.byteLength);
      assert.deepEqual(raw(decoded[k]), raw(v));
    }
    entry[1] = recoded;
    meta[key].sha256 = digest(recoded);
  }
  manifest[1] = Buffer.from(JSON.stringify(meta));
  const esbuild = createRequire(import.meta.url)('esbuild');
  if (esbuild.version !== '0.28.2') throw Error('Use esbuild@0.28.2');
  // Keep the baseline decoder unchanged. Only the optional ZIP links it
  // with the bit-exact float adapter, both verified above.
  const packed = entries.find(([path]) => path.endsWith('/web/packed.js'));
  const { outputFiles } = await esbuild.build({
    stdin: { contents: adapter, sourcefile: 'sdk/refined-unpack.js' },
    plugins: [
      {
        name: 'verified-codec',
        setup(build) {
          build.onResolve({ filter: /^\.\.\/web\/packed\.js$/ }, () => ({
            path: 'packed.js',
            namespace: 'verified',
          }));
          build.onLoad({ filter: /.*/, namespace: 'verified' }, () => ({ contents: packed[1] }));
        },
      },
    ],
    bundle: true,
    format: 'esm',
    write: false,
    target: 'es2022',
  });
  packed[1] = outputFiles[0].contents;
  return Promise.all(
    entries.map(async ([path, bytes]) => {
      if (!path.endsWith('.js')) return [path, bytes];
      const { code } = await esbuild.transform(bytes, {
        charset: 'utf8',
        format: 'esm',
        minify: true,
        legalComments: 'inline',
        target: 'es2022',
      });
      return [path, Buffer.from(code)];
    }),
  );
}

export async function buildRefined(folder) {
  const entries = await assembleRefined((path) => readFile(new URL(path, root)));
  const sum = (files) => files.reduce((n, [, bytes]) => n + bytes.byteLength, 0);
  const model = sum(entries.filter(([path]) => path.endsWith('.kpc')));
  const unpacked = sum(entries);
  const zip = await archive(entries);
  if (model > 884197 || unpacked > 940975 || zip.size > 914517)
    throw Error('Single-character size budget exceeded');
  await mkdir(folder, { recursive: true });
  await writeFile(
    resolve(folder, 'kana-single-retrained.zip'),
    new Uint8Array(await zip.arrayBuffer()),
  );
  return { model, unpacked, zip: zip.size };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  console.log(await buildRefined(process.argv[2] || 'run'));
