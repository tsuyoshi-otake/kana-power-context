// Use the exact SDK JS/Wasm for the network stage. The second stage uses
// Chromium for font rendering, and receives neither file names nor labels.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const specs = {
  printed: 584,
  near: 320,
  mplus: 146,
  shippori: 146,
  size48: 584,
  size67: 584,
  size112: 584,
  omni: 1820,
  outside: 1000,
  tomoe: 3035,
  fresh: 920,
  extra: 3680,
  dev: 1200,
  test: 4459,
  lef: 48,
  kat144: 144,
};
const dest = 'cache/print/';
const common = 'cache/refined/';
const prior = 'cache/adapt/';
const base = pathToFileURL(resolve(dest + 'sdk/kana-single') + '/');
const { openSingle, openNPZ } = await import(new URL('web/models.js', base));
const { rank } = await import(new URL('web/vision.js', base));
const { shortlist } = await import(new URL('web/print-match.js', base));
const { loadRecheck, readSingle } = await import(new URL('web/recheck-single.js', base));
const model = await openSingle((path) => readFile(new URL(path, base)));
const main = await model.load('power_ascii');
const production = await loadRecheck(model);

async function heldOut(f) {
  const aux = await openNPZ(
    (p) =>
      readFile(
        p === 'web/compact.json'
          ? common + 'folds/manifest.json'
          : p.replace('models/compact/', common + 'folds/'),
      ),
    true,
  );
  const lo = await aux.load('fold' + f);
  lo.response = await readFile(prior + 'fold' + f + '.bin');
  const models = { power_ascii: main, fold5: lo, hi_5: await aux.load('hi_' + f) };
  return loadRecheck({ ...model, load: (k) => models[k] });
}
const requested = process.argv.slice(2);
for (const name of requested.length ? requested : Object.keys(specs)) {
  assert.ok(Object.hasOwn(specs, name));
  const input = ['omni', 'outside', 'tomoe', 'fresh', 'extra', 'printed'].includes(name)
    ? common
    : ['dev', 'test', 'lef', 'kat144'].includes(name)
      ? prior
      : dest;
  const [big, small] = await Promise.all(
    ['x', 'small'].map((s) => readFile(input + name + '.' + s)),
  );
  const n = specs[name];
  assert.equal(big.length, n * 4096);
  assert.equal(small.length, n * 1024);
  const results = new Array(n);
  for (const fold of name === 'omni' ? [0, 1, 2, 3, 4] : [5]) {
    const vision = fold === 5 ? production : await heldOut(fold);
    for (let i = 0; i < n; i++) {
      if (fold !== 5 && Math.floor((i % 20) / 4) !== fold) continue;
      const pixels = {
        big: big.subarray(i * 4096, (i + 1) * 4096),
        small: small.subarray(i * 1024, (i + 1) * 1024),
      };
      const z = readSingle(vision, model.labels, pixels);
      results[i] = shortlist(rank(z, model.profile), z, model.labels);
    }
  }
  assert.equal(results.filter(Boolean).length, n);
  await writeFile(dest + name + '.short', JSON.stringify(results));
  console.log(name, n);
}
