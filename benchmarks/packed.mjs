// Compare every score emitted by the same Wasm inference code, on each
// held-out sample. No deployment kana head (trained on all folds) is used.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pack } from '../src/pack.mjs';
import { openModels, openNPZ, table } from '../web/models.js';
import { unpack } from '../web/packed.js';
import { loadLanguage } from '../web/language.js';
import { loadVision, rank } from '../web/vision.js';

const [x, small, truth] = await Promise.all(
  ['x', 'small', 'labels.json'].map((k) => readFile('cache/packed/' + k)),
);
const labels = JSON.parse(truth);
const reference = await openNPZ(readFile, true);
const current = await openModels(readFile, true);
const folds = await openNPZ(
  (path) =>
    readFile(
      path === 'web/compact.json'
        ? 'cache/packed/folds.json'
        : path.replace('models/compact/', 'cache/compact_eval/'),
    ),
  true,
);
const context = JSON.parse(await readFile('cache/packed/context.json'));
const rerank = await loadLanguage(current);
const before = await loadLanguage(reference);
const results = [];
let correct = 0;
for (let fold = 0; fold < 5; fold++) {
  const heads = { fold5: await folds.load('fold' + fold), hi_5: await folds.load('hi_' + fold) };
  const restored = {};
  for (const [name, arrays] of Object.entries(heads)) {
    restored[name] = await unpack(pack(arrays), table);
    assert.deepEqual(restored[name], arrays);
  }
  const network = (models, aux) =>
    loadVision({ ...models, load: (key) => (key === 'power_ascii' ? models.load(key) : aux[key]) });
  const ref = await network(reference, heads),
    packed = await network(current, restored);
  let matched = 0,
    hits = 0,
    given = 0;
  for (let i = 0; i < 1820; i++) {
    if (Math.floor((i % 20) / 4) !== fold) continue;
    const input = [x.subarray(i * 4096, (i + 1) * 4096), small.subarray(i * 1024, (i + 1) * 1024)];
    const scores = ref(...input),
      result = packed(...input);
    assert.equal(result.length, 6541);
    assert.deepEqual(result, scores, 'Scores differ at image ' + i);
    hits += Number(result.indexOf(Math.max(...result)) === labels[i]);
    const top = rank(result);
    const withText = rerank(top, ...context[i]);
    assert.deepEqual(withText, before(top, ...context[i]), 'Text scores differ at ' + i);
    given += Number(withText[0].id === labels[i]);
    matched++;
  }
  assert.equal(matched, 364);
  results.push({ fold, matched, correct: hits, given });
  correct += hits;
  console.error('fold', fold, 'verified');
}
const given = results.reduce((sum, r) => sum + r.given, 0);
assert.equal(correct, 1755);
assert.equal(given, 1809);
console.log(
  JSON.stringify(
    {
      images: 1820,
      classes: 6541,
      identicalScores: 1820 * 6541,
      correct,
      given,
      identicalContextScores: 1820 * 48,
      folds: results,
    },
    null,
    2,
  ),
);
