// Synthetic geometry diagnostic only. No photographs, page detector or language model.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { grid, development } from './fixtures.mjs';
import { mixedLine as v7 } from './versions/v0.7.0.mjs';
import { mixedLine as initial } from './versions/initial.mjs';
import { mixedLine as tight } from './versions/tight.mjs';

const readers = { 'v0.7.0': v7, initial, tight };
const names = Object.keys(readers);
const path = (name) => new URL(name, import.meta.url);
const checksum = (data) =>
  createHash('sha256').update(data.toString().replace(/\r\n/g, '\n')).digest('hex');
const sources = {};
for (const key of names) {
  // Reverse the two import-path substitutions to identify the original source.
  const src = readFileSync(path('versions/' + key + '.mjs'), 'utf8')
    .replace("from './weights.mjs'", "from '../web/models.js?v=4'")
    .replace("from './weights.mjs'", "from './hand-latin-data.js'");
  sources[key] = checksum(src);
}
for (const file of ['web/models.js', 'ocr/hand-latin-data.js'])
  sources[file] = checksum(readFileSync(file));

const coords = ['x', 'y', 'width', 'height'];
function matches(truth, out, tolerance = 0, withText = true) {
  // Maximum cardinality in reading order. A prediction can be used once.
  const scores = new Uint16Array(out.length + 1);
  for (const g of truth) {
    let diag = 0;
    for (let j = 1; j <= out.length; j++) {
      const p = out[j - 1];
      const hit =
        (!withText || p.choices[0] === g.c) &&
        coords.every((k) => Math.abs(g[k] - p[k]) <= tolerance);
      const here = scores[j];
      scores[j] = Math.max(here, scores[j - 1], diag + Number(hit));
      diag = here;
    }
  }
  return scores[out.length];
}

function selfTest() {
  const g = { x: 0, y: 1, width: 5, height: 7, c: '1' };
  const p = { ...g, choices: ['1'] };
  assert.equal(matches([g, g], [p]), 1);
  assert.equal(matches([g], [p, p]), 1);
  assert.equal(matches([g], [{ ...p, choices: ['I'] }]), 0);
  assert.equal(matches([g], [{ ...p, choices: ['I'] }], 0, false), 1);
  for (const k of coords) {
    const near = { ...p, [k]: p[k] + 1 };
    assert.equal(matches([g], [near]), 0);
    assert.equal(matches([g], [near], 1), 1);
    assert.equal(matches([g], [{ ...p, [k]: p[k] + 2 }], 1), 0);
  }
  assert.equal(matches([g, { ...g, x: 9 }], [{ ...p, x: 9 }, p]), 1);
}
selfTest();

function counter() {
  return {
    lines: 0,
    truth: 0,
    predicted: 0,
    box: 0,
    exact: 0,
    within1: 0,
    textLines: 0,
    exactLines: 0,
  };
}
function evaluate(make, read) {
  const all = counter(),
    groups = new Map();
  for (const { text, truth, line, cells, gap } of make()) {
    // Regenerate the input per variant so a reader cannot affect the next run.
    const out = read(line, cells);
    for (const b of out) {
      assert.ok(b.choices.length);
      assert.ok(coords.every((k) => Number.isInteger(b[k])));
      assert.ok(b.width > 0 && b.height > 0 && b.x >= 0 && b.y >= 0);
      assert.ok(b.x + b.width <= line.w && b.y + b.height <= line.h);
    }
    const box = matches(truth, out, 0, false);
    const exact = matches(truth, out);
    const within1 = matches(truth, out, 1);
    const textLines = Number(out.map((b) => b.choices[0]).join('') === text);
    const exactLines = Number(exact === truth.length && out.length === truth.length);
    assert.ok(exact <= box && exact <= within1 && exactLines <= textLines);
    if (!groups.has(gap)) groups.set(gap, counter());
    const one = {
      lines: 1,
      truth: truth.length,
      predicted: out.length,
      box,
      exact,
      within1,
      textLines,
      exactLines,
    };
    for (const row of [all, groups.get(gap)]) for (const k in one) row[k] += one[k];
  }
  return { all, byGap: [...groups].map(([gap, row]) => ({ gap, ...row })) };
}

const suites = { grid, development };
const result = { sources };
for (const [name, make] of Object.entries(suites)) {
  result[name] = {};
  for (const [key, read] of Object.entries(readers)) result[name][key] = evaluate(make, read);
}
if (process.argv.includes('--verify')) {
  const expected = JSON.parse(readFileSync(path('counts.json'), 'utf8'));
  assert.deepEqual(result, expected);
  console.error('Verified synthetic geometry counts and source hashes.');
}
if (process.argv.includes('--live')) {
  const source = resolve('ocr/hand-script.js');
  const { mixedLine } = await import(pathToFileURL(source));
  sources.live = checksum(readFileSync(source));
  const snapshot = names.find((k) => sources[k] === sources.live);
  for (const [name, make] of Object.entries(suites)) {
    result[name].live = evaluate(make, mixedLine);
    if (snapshot) assert.deepEqual(result[name].live, result[name][snapshot]);
  }
  names.push('live');
  console.error('Current ocr/hand-script.js matches snapshot', snapshot || '(none)');
}
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log('Synthetic strokes and artificial cell boundaries. Not a document OCR score.');
  for (const name of Object.keys(suites)) {
    console.log(name);
    console.table(
      names.flatMap((variant) => {
        const { all, byGap } = result[name][variant];
        return [{ variant, gap: 'all', ...all }, ...byGap.map((row) => ({ variant, ...row }))];
      }),
    );
  }
}
