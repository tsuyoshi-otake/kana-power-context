// Run at the repository root. Only the page pixels go into the recognizer.
// Original images, reference text and legacy outputs stay outside the repo.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { recognizePixels } from '../../unified/engine.js';

const sha = (data) => createHash('sha256').update(data).digest('hex');
const normalize = (text) => Array.from(text.normalize('NFKC').replace(/\s+/gu, ''));
const json = async (path) => JSON.parse(await readFile(path));
const { KANA_LETTERS: root, KANA_BASELINE: baseline } = process.env;
assert.ok(root && baseline, 'Set KANA_LETTERS and KANA_BASELINE');
const refs = await json(root + '/private/reference.json');
const csv = (await readFile('results/recheck9/letters16/paired.csv', 'utf8'))
  .split(/\r?\n/).filter((s) => s.startsWith('recheck,')).map((s) => s.split(','));

function distance(source, target) {
  let prev = Array.from({ length: target.length + 1 }, (_, i) => i);
  for (let i = 0; i < source.length; i++) {
    const row = [i + 1];
    for (let j = 0; j < target.length; j++) {
      const cost = Number(source[i] !== target[j]);
      row.push(Math.min(prev[j + 1] + 1, row[j] + 1, prev[j] + cost));
    }
    prev = row;
  }
  return prev.at(-1);
}

const ids = process.argv.length > 2 ? process.argv.slice(2).map(Number) : csv.map((row) => +row[1]);
for (const id of ids) {
  const [, , kind, inputHash, outputHash, n, edits] = csv.find((row) => +row[1] === id);
  const [width, height] = await json(root + '/input/' + id + '.shape');
  const grey = await readFile(root + '/input/' + id + '.gray');
  const prior = await json(baseline + '/' + id + '.json');
  const expected = normalize(refs[id - 1]);
  const score = (text) => distance(expected, normalize(text));
  assert.equal(grey.length, width * height);
  assert.equal(sha(grey), inputHash);
  assert.equal(sha(normalize(prior.text).join('')), outputHash);
  assert.equal(expected.length, +n);
  assert.equal(score(prior.text), +edits);
  const data = new Uint8ClampedArray(4 * grey.length).fill(255);
  for (let i = 0; i < grey.length; i++) data[4*i] = data[4*i+1] = data[4*i+2] = grey[i];
  const digest = sha(data);
  const page = await recognizePixels({ data, width, height }, { mode: 'auto' }, readFile);
  assert.equal(sha(data), digest);
  assert.ok(!page.reviewFailed);
  const render = (use) => page.lines.map((line) =>
    line.characters.map((c) => (c.suggestion && use(c)) ? c.suggestion : c.text).join(''),
  ).join('\n');
  assert.equal(page.text, render(() => false));
  const errors = score(page.text);
  const candidates = page.lines.flatMap((line) => line.characters.filter((c) => c.suggestion));
  assert.equal(candidates.length, page.suggestions);
  const changes = candidates.map((c) => score(render((target) => target === c)) - errors);
  console.log(JSON.stringify({
    id, kind, n: +n, engine: page.engine, exact: page.text === prior.text, errors,
    reviewed: page.reviewed, suggestions: page.suggestions,
    improved: changes.filter((d) => d < 0).length,
    neutral: changes.filter((d) => !d).length,
    worse: changes.filter((d) => d > 0).length,
    allAppliedErrors: score(render(() => true)),
  }));
}
