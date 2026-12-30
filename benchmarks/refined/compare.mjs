// Run on the files extracted from the opt-in ZIP. No labels or script hints
// are passed to a classifier. Omniglot always uses the held-out fold heads.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [name, shard = '0', count = '1'] = process.argv.slice(2);
const dir = 'cache/refined/';
const sdk = pathToFileURL(resolve(dir, 'strokes/kana-single') + '/');
const read = (p) => readFile(new URL(p, sdk));
const { openSingle, openNPZ } = await import(new URL('web/models.js', sdk));
const { loadVision, rank } = await import(new URL('web/vision.js', sdk));
const { refine, restrictScript } = await import(new URL('web/refine.js', sdk));
const { refine: reference } = await import(
  new URL('../../baseline/kana-single/web/refine.js', sdk)
);
const sizes = { omni: 1820, outside: 1000, tomoe: 3035, fresh: 920, extra: 3680, printed: 584 };
assert.ok(Object.hasOwn(sizes, name));
assert.ok(Number.isInteger(+shard) && +shard >= 0 && Number.isInteger(+count) && +shard < +count);

const [x, y, g] = await Promise.all(
  ['x', 'small', 'json'].map((s) => readFile(dir + name + '.' + s)),
);
const truth = JSON.parse(g);
assert.equal(truth.length, sizes[name]);
assert.equal(x.length, 4096 * truth.length);
assert.equal(y.length, 1024 * truth.length);
const models = await openSingle(read);
const base = await models.load('power_ascii');
const rows = [];
const ranked = (scores) =>
  rank(scores, models.profile)
    .slice(0, 5)
    .map((c) => c.id);

async function makeModel(fold) {
  if (fold === 5) return loadVision(models);
  const aux = await openNPZ(
    (p) =>
      readFile(
        p === 'web/compact.json'
          ? dir + 'folds/manifest.json'
          : p.replace('models/compact/', dir + 'folds/'),
      ),
    true,
  );
  const heads = {
    power_ascii: base,
    fold5: await aux.load('fold' + fold),
    hi_5: await aux.load('hi_' + fold),
  };
  return loadVision({ ...models, load: (k) => heads[k] });
}

for (const f of name === 'omni' ? [0, 1, 2, 3, 4] : [5]) {
  const scan = await makeModel(f);
  for (let i = +shard; i < truth.length; i += +count) {
    if (f !== 5 && Math.floor((i % 20) / 4) !== f) continue;
    const pixels = {
      big: x.subarray(i * 4096, (i + 1) * 4096),
      small: y.subarray(i * 1024, (i + 1) * 1024),
    };
    let raw,
      calls = 0;
    const scores = refine(
      (a, b) => {
        const z = scan(a, b);
        if (calls++ === 0) raw = z.slice();
        return z;
      },
      models.labels,
      pixels,
    );
    assert.ok(calls === 1 || calls === 2);
    const dev = name === 'tomoe' ? i % 5 < 2 : ['omni', 'outside'].includes(name) && i % 20 < 8;
    const options = {};
    if (name === 'omni' || name === 'outside' || name === 'fresh' || name === 'extra') {
      for (const script of ['kana', 'hiragana', 'katakana']) {
        const allowed = restrictScript(scores, models.labels, script);
        options[script] = allowed.indexOf(Math.max(...allowed));
      }
    }
    rows.push({
      ...options,
      i,
      t: truth[i],
      dev,
      before: ranked(
        reference((a, b) => (a === pixels.big ? raw : scan(a, b)), models.labels, pixels),
      ),
      after: ranked(scores),
      calls,
    });
  }
}
await writeFile(dir + 'strokes/eval-' + name + shard + '.json', JSON.stringify(rows));
const score = (k) => rows.filter((r) => r[k][0] === r.t).length;
console.log(name, shard, rows.length, score('before'), score('after'));
