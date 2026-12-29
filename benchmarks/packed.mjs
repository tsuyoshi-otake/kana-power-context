// Compare top-1 predictions from the same Wasm inference code on each
// held-out sample. No deployment kana head (trained on all folds) is used.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openPrevious } from './previous.mjs';
import { pack } from '../src/pack.mjs';
import { openModels, openSingle, openNPZ, table } from '../web/models.js';
import { unpack } from '../web/packed.js';
import { loadLanguage } from '../web/language.js';
import { loadVision, rank } from '../web/vision.js';

const [x, small, truth] = await Promise.all(
  ['x', 'small', 'labels.json'].map((k) => readFile('cache/packed/' + k)),
);
const labels = JSON.parse(truth);
const single = process.argv.includes('--single');
const reference = single ? await openPrevious() : await openNPZ(readFile, true);
const current = single ? await openSingle(readFile) : await openModels(readFile, true);
const auxModels = await openNPZ((path) => {
  if (path === 'web/compact.json')
    return readFile(single ? 'cache/single/manifest.json' : 'cache/packed/folds.json');
  return readFile(
    path.replace('models/compact/', single ? 'cache/single/' : 'cache/compact_eval/'),
  );
}, true);
assert.deepEqual(reference.labels, current.labels);
const context = JSON.parse(await readFile('cache/packed/context.json'));
const rerank = await loadLanguage(current);
const before = await loadLanguage(reference);
function counts() {
  return { correct: 0, given: 0, hiragana: 0, katakana: 0, givenHiragana: 0, givenKatakana: 0 };
}

function evaluate(scores, language, i, stats, profile) {
  assert.equal(scores.length, 6541);
  assert.ok(scores.every(Number.isFinite));
  const top = rank(scores, profile);
  const match = +(top[0].id === labels[i]);
  const given = +(language(top, ...context[i])[0].id === labels[i]);
  stats.correct += match;
  stats.given += given;
  stats[i < 920 ? 'hiragana' : 'katakana'] += match;
  stats[i < 920 ? 'givenHiragana' : 'givenKatakana'] += given;
  return top[0].id;
}

const results = [];
for (let fold = 0; fold < 5; fold++) {
  const heads = {
    fold5: await auxModels.load('fold' + fold),
    hi_5: await auxModels.load('hi_' + fold),
  };
  const restored = {};
  for (const [name, arrays] of Object.entries(heads)) {
    restored[name] = await unpack(pack(arrays, single), table);
    assert.deepEqual(restored[name], arrays);
  }
  const network = (models, aux) =>
    loadVision({ ...models, load: (key) => (key === 'power_ascii' ? models.load(key) : aux[key]) });
  const ref = await network(reference, heads),
    packed = await network(current, restored);
  const row = {
    fold,
    images: 0,
    baseline: counts(),
    slim: counts(),
    changed: 0,
    gained: 0,
    lost: 0,
  };
  for (let i = 0; i < 1820; i++) {
    if (Math.floor((i % 20) / 4) !== fold) continue;
    const input = [x.subarray(i * 4096, (i + 1) * 4096), small.subarray(i * 1024, (i + 1) * 1024)];
    const a = evaluate(ref(...input), before, i, row.baseline, reference.profile);
    const b = evaluate(packed(...input), rerank, i, row.slim, current.profile);
    row.changed += +(a !== b);
    row.gained += +(a !== labels[i] && b === labels[i]);
    row.lost += +(a === labels[i] && b !== labels[i]);
    row.images++;
  }
  assert.equal(row.images, 364);
  results.push(row);
  console.error(JSON.stringify(row));
}

function sum(items) {
  return Object.fromEntries(
    Object.keys(items[0]).map((key) => [key, items.reduce((s, r) => s + r[key], 0)]),
  );
}
const totals = {
  classes: 6541,
  ...sum(results.map(({ images, changed, gained, lost }) => ({ images, changed, gained, lost }))),
  baseline: sum(results.map((r) => r.baseline)),
  slim: sum(results.map((r) => r.slim)),
};
console.log(JSON.stringify({ ...totals, folds: results }, null, 2));
assert.equal(totals.baseline.correct, single ? 1758 : 1755);
assert.equal(totals.baseline.given, single ? 1810 : 1809);
for (const k of Object.keys(totals.baseline)) assert.ok(totals.slim[k] >= totals.baseline[k], k);
