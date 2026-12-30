// Use the extracted SDK. In the five Omniglot folds the model files and
// the channel calibration exclude exactly the same held-out examples.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [name, shard = '0', count = '1'] = process.argv.slice(2);
const dir = 'cache/adapt/',
  common = 'cache/refined/';
const base = pathToFileURL(resolve('cache/final/kana-single') + '/');
const read = (p) => readFile(new URL(p, base));
const { openSingle, openNPZ } = await import(new URL('web/models.js', base));
const { rank } = await import(new URL('web/vision.js', base));
const { refine, restrictScript } = await import(new URL('web/refine.js', base));
const { loadRecheck, readSingle } = await import(new URL('web/recheck-single.js', base));
const m = await openSingle(read);
const main = await m.load('power_ascii');
const sizes = {
  omni: 1820,
  outside: 1000,
  tomoe: 3035,
  fresh: 920,
  extra: 3680,
  printed: 584,
  dev: 1200,
  test: 4459,
  lef: 48,
  kat144: 144,
};
assert.ok(Object.hasOwn(sizes, name));
assert(+shard >= 0 && +shard < +count && Number.isInteger(+shard) && Number.isInteger(+count));
const data = ['dev', 'test', 'lef', 'kat144'].includes(name) ? dir : common;
const [x, y, g] = await Promise.all(
  ['x', 'small', 'json'].map((s) => readFile(data + name + '.' + s)),
);
const truth = JSON.parse(g);
assert.equal(truth.length, sizes[name]);
assert.equal(x.length, 4096 * truth.length);
assert.equal(y.length, 1024 * truth.length);
async function open(f) {
  if (f === 5) return loadRecheck(m);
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
  lo.response = await readFile(dir + 'fold' + f + '.bin');
  const models = { power_ascii: main, fold5: lo, hi_5: await aux.load('hi_' + f) };
  return loadRecheck({ ...m, load: (k) => models[k] });
}
const ranked = (z) =>
  rank(z, m.profile)
    .slice(0, 5)
    .map((x) => x.id);
const rows = [];
const replay = process.argv.includes('--check');
const known = replay ? JSON.parse(await readFile(dir + 'result-' + name + '.json')) : null;
for (const f of name === 'omni' ? [0, 1, 2, 3, 4] : [5]) {
  const vision = await open(f);
  for (let i = +shard; i < truth.length; i += +count) {
    if (f !== 5 && Math.floor((i % 20) / 4) !== f) continue;
    const pixels = {
      big: x.subarray(i * 4096, (i + 1) * 4096),
      small: y.subarray(i * 1024, (i + 1) * 1024),
    };
    if (replay) {
      const r = known[i];
      assert.equal(r.i, i);
      assert.equal(r.t, truth[i]);
      if (i % 71 !== 0 && r.before[0] === r.firstTrial[0]) continue;
      assert.deepEqual(ranked(readSingle(vision, m.labels, pixels)), r.after);
      assert.deepEqual(ranked(readSingle(vision, m.labels, pixels, false, true)), r.firstTrial);
      assert.deepEqual(ranked(refine(vision.first, m.labels, pixels)), r.before);
      rows.push(i);
      continue;
    }
    // Compute all three results with the shipped code. No ground truth or
    // data source identifier is given to either image network.
    const a = refine(vision.first, m.labels, pixels);
    const b = readSingle(vision, m.labels, pixels, false, true);
    const c = readSingle(vision, m.labels, pixels);
    const row = { i, t: truth[i], before: ranked(a), firstTrial: ranked(b), after: ranked(c) };
    if (name === 'omni') {
      for (const s of ['kana', 'hiragana', 'katakana']) {
        const z = restrictScript(c, m.labels, s);
        row[s] = z.indexOf(Math.max(...z));
      }
    }
    rows.push(row);
  }
}
if (!replay) {
  assert.equal(+count, 1);
  await writeFile(dir + 'result-' + name + '.json', JSON.stringify(rows));
}
console.log(name, rows.length, replay ? 'verified' : 'scored');
