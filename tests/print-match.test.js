import test from 'node:test';
import assert from 'node:assert/strict';
import { printed, shortlist } from '../web/print-match.js';
import { restrictScript } from '../web/refine.js';
import { rank } from '../web/vision.js';

const names = [...'大阪畑守毎竹すせそたちな'];
const samples = Float32Array.from(names, (_, i) => 100 - i);
const ink = new Uint8Array(1024).fill(255, 0, 400);
const faint = new Uint8Array(1024).fill(180, 0, 400);
const plain = names.slice(0, 5);

test('the print shortlist includes kana below the global leaders and respects script filters', () => {
  const all = shortlist(rank(samples, 'single-v2'), samples, names);
  assert.deepEqual(all, names);
  const limited = restrictScript(samples, names, 'hiragana');
  assert.deepEqual(shortlist(rank(limited, 'single-v2'), limited, names), names.slice(6));
  assert.deepEqual(new Set(all).size, all.length);
});

test('only a close unique image match can displace the winner', () => {
  const draw = (c) => (c === 'す' ? faint : undefined);
  assert.deepEqual(printed(ink, names, draw), ['す', ...plain.slice(0, 4)]);
  assert.deepEqual(
    printed(ink, names, (c) => (c === '守' ? faint : null)),
    [...'守大阪畑毎'],
  );
  assert.deepEqual(
    printed(ink, names, (c) => ('大す'.includes(c) ? faint : null)),
    plain,
  );
  assert.deepEqual(
    printed(ink, names, () => new Uint8Array(1024)),
    plain,
  );
  assert.deepEqual(
    printed(ink, names, () => ink.map((x) => 255 - x)),
    plain,
  );
  assert.deepEqual(
    printed(ink, names, () => {
      throw Error('no canvas');
    }),
    plain,
  );
  assert.deepEqual(printed(ink, names), plain);
});

test('the font check compares competing classes, not scales or duplicate font faces', () => {
  let draws = 0;
  const before = names.slice();
  const answer = printed(ink, names, (c, face, size) => {
    draws++;
    if (c !== 'す') return null;
    return size === 96 ? ink.map((v, i) => (i < 40 ? 0 : v)) : ink;
  });
  assert.equal(answer[0], 'す');
  assert.ok(draws > 4 * names.length);
  assert.deepEqual(names, before);
  assert.ok(answer.every((c) => names.includes(c)));
});

test('weak ink never triggers a scale search and reject is never drawn', () => {
  let calls = 0;
  const result = printed(ink, [...names, 'REJECT'], (c, f, s) => {
    assert.equal(c.length, 1);
    assert.equal(s, 96);
    calls++;
    return null;
  });
  assert.deepEqual(result, plain);
  assert.equal(calls, names.length * 4);
});
