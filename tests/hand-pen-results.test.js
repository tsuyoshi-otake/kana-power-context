import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const dir = new URL('../benchmarks/jawildtext/', import.meta.url);
const load = async (name) => JSON.parse(await readFile(new URL(name + '.json', dir), 'utf8'));

// Recompute the reported paired scores without requiring transcripts or model downloads.
test('every page has one excluded fold and three measurements in the comparison', async () => {
  const [groups, results, pen] = await Promise.all(['folds', 'paired', 'pen'].map(load));
  const csv = await readFile(new URL('paired.csv', dir), 'utf8');
  const [head, ...lines] = csv.trimEnd().split('\n');
  assert.equal(head, 'index,fold,vertical,length,ctc_edits,pen_edits,yomi_edits');
  assert.equal(lines.length, 1065);
  const rows = lines.map((line) => line.split(',').map(Number));
  assert.deepEqual(
    groups.flat().sort((a, b) => a - b),
    rows.map((row, k) => k),
  );
  for (const [i, [index, fold, vertical, len, ...edits]] of rows.entries()) {
    assert.equal(index, i);
    assert.ok(groups[fold].includes(i));
    assert.ok(vertical === 0 || vertical === 1);
    assert.ok(len > 0 && Number.isInteger(len));
    assert.equal(edits.length, 3);
    assert.ok(edits.every((x) => x >= 0 && Number.isInteger(x)));
  }
  const value = (row, col) => Math.max(0, 1 - row[col] / row[3]);
  const verify = (selection, group) => {
    for (const [i, tag] of ['ctc', 'pen', 'yomi'].entries()) {
      const summary = group[tag];
      assert.equal(selection.length, summary.pages);
      const sum = (fn) => selection.reduce((s, q) => s + fn(q), 0);
      assert.equal(
        sum((q) => q[i + 4]),
        summary.edits,
      );
      assert.equal(
        sum((q) => q[3]),
        summary.length,
      );
      assert.equal(summary.insert + summary.delete + summary.replace, summary.edits);
      const avg = sum((q) => value(q, i + 4)) / selection.length;
      assert.ok(Math.abs(avg - summary.score) < 5.1e-9);
    }
    const count = (sign) =>
      selection.filter((q) => Math.sign(value(q, 5) - value(q, 6)) === sign).length;
    assert.equal(count(1), group.pen_better);
    assert.equal(count(-1), group.yomi_better);
    assert.equal(count(0), group.tie);
  };
  verify(rows, results.groups.all);
  verify(
    rows.filter((row) => !row[2]),
    results.groups.horizontal,
  );
  verify(
    rows.filter((row) => row[2]),
    results.groups.vertical,
  );
  for (const [f, ids] of groups.entries())
    verify(
      ids.map((k) => rows[k]),
      results.folds[f],
    );
  assert.equal(results.groups.all.pen.score, pen.scores.all.score);
  assert.equal(results.text_sha256.pen, pen.diagnostics.text_hashes[1]);
  assert.equal(results.text_sha256.ctc, pen.diagnostics.text_hashes[0]);
});
