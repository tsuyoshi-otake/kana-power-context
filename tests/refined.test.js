import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { refine, restrictScript } from '../web/refine.js';
import { roughScores } from '../web/image.js';
import { verifiedEntries } from '../sdk/files.js';

const body = [
  [12, 9, 4, 45],
  [16, 50, 19, 4],
];
const dots = [
  [39, 8, 4, 12],
  [48, 7, 4, 12],
];
const ring = [
  [41, 8, 13, 2],
  [41, 8, 2, 13],
  [52, 8, 2, 13],
  [41, 19, 13, 2],
];
function ink(boxes) {
  const big = new Uint8Array(4096);
  for (const [x, y, w, h] of boxes)
    for (let row = y; row < y + h; row++) big.fill(255, row * 64 + x, row * 64 + x + w);
  return { big, small: new Uint8Array(1024) };
}

function check(boxes, labels, values, expected, calls, base = 0) {
  const pixels = ink(boxes),
    before = pixels.big.slice();
  let n = 0;
  const scores = refine(
    (big, small) => {
      assert.equal(big.length, 4096);
      assert.equal(small.length, 1024);
      if (++n === 1) return Float32Array.from(values);
      assert.ok(small.some(Boolean));
      return Float32Array.from(values, (_, i) => +(i === base));
    },
    [...labels],
    pixels,
  );
  assert.equal(n, calls);
  assert.deepEqual(pixels.big, before);
  assert.equal(labels[scores.indexOf(Math.max(...scores))], expected);
}

test('one extra scan for a pair, joined pair or ring, with both syllabaries', () => {
  check([...body, ...dots], 'はばぱ', [1, 0, 0], 'ば', 2);
  check([...body, ...ring], 'はばぱ', [1, 0, 0], 'ぱ', 2);
  check([...body, ...dots, [42, 17, 8, 2]], 'ハバパ', [1, 0, 0], 'バ', 2);
  check([...body, ...dots], 'いじし', [1, 0, 0], 'じ', 2, 2);
});
test('skip single strokes, specks and noise, protect strong or already accented readings', () => {
  check([], 'はばぱ', [1, 0, 0], 'は', 1);
  check([...body, dots[0], [48, 7, 1, 1]], 'はばぱ', [1, 0, 0], 'は', 1);
  check([...body, ...dots], 'はばぱ', [4, 0, 0], 'は', 2);
  check([...body, ...ring], 'はばぱ', [0, 1, 0], 'ば', 2);
  check([...body, ...dots], 'はばぱ', [0, 0, 1], 'ぱ', 2);
  check([...body, ...dots], 'いえお', [1, 0, 0], 'い', 2);
  check(
    [...body, ...dots, ...Array.from({ length: 12 }, (_, i) => [i * 5, 60, 2, 2])],
    'はばぱ',
    [1, 0, 0],
    'は',
    1,
  );
});
test('near ties require a visible loop or extra strokes', () => {
  const box = [
    [16, 8, 22, 3],
    [16, 8, 3, 44],
    [35, 8, 3, 44],
    [16, 49, 22, 3],
  ];
  check(box, 'クゆ', [0.25, 0], 'ゆ', 1);
  check(box.slice(1), 'クゆ', [0.25, 0], 'ク', 1);
  check(box, 'クゆ', [2, 0], 'ク', 1);
  check(
    [
      [39, 8, 5, 45],
      [10, 11, 10, 4],
      [23, 9, 9, 4],
    ],
    'ノツ',
    [1, 0],
    'ツ',
    1,
  );
  check(
    [
      [39, 8, 5, 45],
      [10, 11, 10, 4],
    ],
    'レン',
    [1, 0],
    'ン',
    1,
  );
  check(
    [
      [39, 8, 5, 45],
      [10, 11, 10, 4],
    ],
    'ノツ',
    [1, 0],
    'ノ',
    1,
  );
});
test('rough mode keeps the existing scorer and bypasses isolated-mark checks', () => {
  const pixels = ink([...body, ...dots]);
  const vision = () => Float32Array.of(2, 1, 0);
  assert.deepEqual(
    refine(vision, [...'はばぱ'], pixels, true),
    roughScores(vision, pixels.big, vision()),
  );
});
test('both new browser modules require the expected SHA256 before packing', async () => {
  const names = ['web/refine.js', 'web/single-worker.js'];
  const paths = await verifiedEntries(readFile, names, (p) => p);
  assert.deepEqual(
    paths.map(([p]) => p),
    names,
  );
  for (const bad of names)
    await assert.rejects(
      verifiedEntries(
        (p) => (p === bad ? Buffer.from('changed') : readFile(p)),
        names,
        (p) => p,
      ),
      /一致/,
    );
});

test('nearby candidates need the matching stroke pattern, not just a short margin', () => {
  const bars = [
    [10, 9, 42, 3],
    [10, 21, 42, 3],
    [31, 5, 3, 38],
  ];
  check(bars, 'をき', [2, 0], 'き', 1);
  check(bars, 'をき', [5, 0], 'を', 1);
  check(bars.slice(1), 'をき', [1, 0], 'を', 1);
  const sweep = [
    [8, 39, 46, 4],
    [50, 22, 4, 17],
  ];
  check([...sweep, [7, 8, 9, 4], [7, 20, 10, 4]], 'ツシ', [2, 0], 'シ', 1);
  check([...sweep, [7, 8, 4, 9], [21, 8, 4, 9]], 'ツシ', [2, 0], 'ツ', 1);
  check([...sweep, [11, 10, 12, 5]], 'ソン', [2, 0], 'ン', 1);
  check([...sweep, [11, 10, 12, 5]], 'ソン', [4, 0], 'ソ', 1);
});
test('extra runs below a bar and crossings distinguish stroke structures', () => {
  check(
    [
      [6, 7, 45, 4],
      [47, 11, 4, 24],
      [26, 11, 4, 38],
    ],
    'フア',
    [1, 0],
    'ア',
    1,
  );
  check(
    [
      [6, 7, 45, 4],
      [47, 11, 4, 24],
    ],
    'フア',
    [1, 0],
    'フ',
    1,
  );
  check(
    [
      [7, 9, 40, 4],
      [20, 18, 6, 40],
    ],
    'アフ',
    [1, 0],
    'フ',
    1,
  );
  check(
    [
      [7, 7, 44, 3],
      [14, 10, 3, 34],
      [34, 10, 3, 45],
    ],
    'ホオ',
    [1, 0],
    'オ',
    1,
  );
  check(
    [
      [7, 7, 44, 3],
      [14, 10, 3, 34],
      [45, 10, 3, 45],
    ],
    'ホオ',
    [1, 0],
    'ホ',
    1,
  );
  check(
    [
      [17, 5, 15, 4],
      [17, 24, 22, 4],
      [12, 28, 32, 4],
      [40, 31, 4, 19],
    ],
    'ラう',
    [1, 0],
    'う',
    1,
  );
});
test('near-identical kana retain the model order, including a left-of-centre peak', () => {
  const peak = [
    [13, 9, 4, 23],
    [17, 28, 39, 4],
  ];
  check(peak, 'へヘ', [1, 0], 'へ', 1);
  check(peak, 'へヘ', [0, 1], 'ヘ', 1);
});

test('script filters precede top-k and are never implicit', () => {
  const scores = Float64Array.of(9, 8, 7, 6, 5, 4, 3, 2, 1, 0.5);
  const labels = ['工', '二', '力', '口', 'REJECT', '朴', 'ヘ', 'へ', 'ー', 'ピ'];
  const best = (s) => labels[s.indexOf(Math.max(...s))];
  assert.equal(restrictScript(scores, labels), scores);
  assert.equal(best(restrictScript(scores, labels, 'all')), '工');
  assert.equal(best(restrictScript(scores, labels, 'kana')), 'ヘ');
  assert.equal(best(restrictScript(scores, labels, 'katakana')), 'ヘ');
  assert.equal(best(restrictScript(scores, labels, 'hiragana')), 'へ');
  for (const tag of ['hiragana', 'katakana', 'kana'])
    assert.equal(restrictScript(scores, labels, tag)[8], 1);
  assert.equal(restrictScript(scores, labels, 'hiragana')[9], -Infinity);
  assert.equal(scores[0], 9);
});
