import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encoded } from '../ocr/hand-strip-data.js';
import { encodeStrip, stripEvidence, spanGuide } from '../ocr/hand-strip.js';
import { refineLine, reconcile } from '../ocr/hand-refine.js';
import { choosePaper } from '../ocr/hand-page.js';

test('strip logits match independent NumPy signed powers and convolutions', () => {
  assert.equal(atob(encoded).length, 186356);
  const x = Float32Array.from({ length: 39 * 24 }, (_, i) => ((17 * i) % 43) / 42);
  const original = x.slice();
  const y = encodeStrip(x);
  assert.equal(y.length, 39 * 81);
  assert.deepEqual(x, original);
  const channels = [0, 1, 10, 36, 64, 76, 77, 78, 79, 80];
  const values = [
    -5.300670147, -5.717690945, -5.722106934, -3.737026691, -3.070913076, 7.380906582, -6.506680012,
    -3.634352207, -3.053539276, 0.126446843,
  ];
  for (const [i, v] of values.entries()) assert.ok(Math.abs(y[19 * 81 + channels[i]] - v) < 1e-5);
  assert.throws(() => encodeStrip(x.slice(1)), RangeError);
});

const cell = (c, x, width = 10, confidence = 0.5) => ({
  x,
  y: 0,
  width,
  height: 16,
  choices: [c],
  confidence,
});
const text = (a) => a.map((c) => c.choices[0]).join('');
test('revision joins at shared coordinates for both splits and merges', () => {
  const a = [cell('月', 0), cell('ロ', 10, 20), cell('回', 30)];
  const b = [cell('月', 0), cell('2', 10), cell('0', 20), cell('回', 30)];
  assert.deepEqual(reconcile(a, b), b);
  assert.deepEqual(reconcile(b, a), a);
  assert.equal(text(a), '月ロ回');
  assert.equal(text(b), '月20回');
  assert.equal(reconcile(a, b.slice(0, -1)), a);
  assert.equal(reconcile(a, []), a);
});

test('a word is protected from a spurious split, and either neighbour can support a digit', () => {
  const first = [cell('ビ', 0), cell('ル', 10, 20), cell('内', 30)];
  const next = [first[0], cell('I', 10), cell('L', 20), first[2]];
  assert.equal(text(reconcile(first, next)), 'ビル内');
  for (const [l, r] of [
    ['2', '日'],
    ['月', '3'],
    ['月', '日'],
  ]) {
    const a = [cell(l, 0), cell('ロ', 10), cell(r, 20)];
    const b = [a[0], cell('0', 10), a[2]];
    assert.equal(text(reconcile(a, b)), l + (l === '2' || r === '3' ? '0' : 'ロ') + r);
  }
});
test('vertical, tiny and pathological lines bypass the extra network', () => {
  const cells = [cell('文', 0)];
  for (const line of [
    { vertical: true, w: 20, h: 200 },
    { w: 4, h: 20 },
    { w: 4000, h: 20 },
  ]) {
    assert.equal(stripEvidence(line, cells), null);
    assert.equal(refineLine(line, cells, cells), cells);
  }
  const line = { w: 64, h: 20, ink: new Uint8Array(64 * 20) };
  const s = stripEvidence(line, cells);
  assert.equal(s.logits.length, 81 * s.n);
  for (const b of [cells[0], cell('文', 63, 1)]) assert.ok(Number.isFinite(spanGuide(s, b).margin));
});

test('only the selected line is revisited, and the result can be sent through a worker', () => {
  let invoked = 0;
  const characters = [
    {
      text: '雲',
      box: { x: 0, y: 0, width: 20, height: 20 },
      plain: '雲',
      candidates: ['雲'],
      confidence: 1,
    },
  ];
  const row = { text: '雲', characters };
  const page = {
    vertical: false,
    st: 0.1,
    lines: [{ ...row, revise: () => assert.fail('discarded source') }],
  };
  const better = {
    vertical: false,
    st: 0.9,
    lines: [
      {
        ...row,
        revise() {
          invoked++;
          return row;
        },
      },
    ],
  };
  const result = choosePaper(page, better, () => 0);
  assert.equal(invoked, 1);
  assert.deepEqual(structuredClone(result).lines, [row]);
});

test('published aggregates account for all pages, edits and the original reader', async () => {
  const get = async (name) =>
    JSON.parse(await readFile('benchmarks/jawildtext/' + name + '.json', 'utf8'));
  const base = (await get('expected')).hand;
  const report = await get('refinement');
  const { scores, diagnostics, positions, horizontal_fixed_cohort: groups } = report;
  const sum = (obj) => Object.values(obj).reduce((a, b) => a + b, 0);
  assert.equal(diagnostics.text_hashes[0], (await get('diagnostics')).text_hashes[1]);
  assert.equal(sum(diagnostics.pairwise), base.all.pages);
  assert.equal(sum(diagnostics.operations), scores.all.edits);
  assert.equal(
    sum(diagnostics.substitutions_and_deletions),
    scores.all.edits - diagnostics.operations.insert,
  );
  assert.equal(scores.all.length, base.all.length);
  assert.equal(scores.all.edits, scores.vertical.edits + scores.horizontal.edits);
  assert.deepEqual(scores.vertical, base.vertical);
  assert.equal(positions.score, scores.all.score);
  assert.ok(scores.all.score <= diagnostics.optimistic_fixed_top5);
  assert.ok(diagnostics.optimistic_fixed_top5 <= positions.fixed_line_lengths_max_score);
  for (const group of Object.values(groups)) {
    for (const key of ['original', 'refined']) {
      assert.equal(
        group[key + '_micro_cer'],
        Number((group[key + '_edits'] / group.length).toFixed(8)),
      );
      assert.ok(group[key + '_matching_length'] <= group.lines);
    }
  }
});
