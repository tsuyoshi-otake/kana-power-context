// Rebuild the self-contained worker used inside the downloadable SDK.
// Pages uses the unbundled ES modules in unified/ directly.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const esbuild = createRequire(import.meta.url)('esbuild');
assert.equal(esbuild.version, '0.28.2');

const build = await esbuild.build({
  entryPoints: ['unified/engine.js'], write: false, bundle: true, minify: true,
  charset: 'utf8', format: 'esm', target: 'es2022', legalComments: 'inline',
  plugins: [{
    name: 'same-module',
    setup(build) {
      build.onResolve({ filter: /\.js\?v=\d+$/ }, (a) => ({
        path: resolve(a.resolveDir, a.path.split('?')[0]),
      }));
    },
  }],
});
const bytes = build.outputFiles[0].contents;
const packed = gzipSync(bytes, { level: 9 });
if (process.argv.includes('--check'))
  assert.deepEqual(await readFile('unified/engine.bin'), packed);
else await writeFile('unified/engine.bin', packed);
console.log('Engine', bytes.length, 'bytes, packed', packed.length);
