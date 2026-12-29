import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmPrint, fixedPitch, preferInk, rejoinPrint } from '../ocr/typeset.js';
import { checkFont } from '../ocr/font-check.js';

const regular = Array.from({ length: 3 }, (_, r) =>
  Array.from({ length: 6 }, (_, i) => ({ x: i * 32 + 4, y: r * 48, width: 27, height: 29 })),
);

test('print needs repeated advances and stable baselines, not a single neatly written word', () => {
  assert.equal(fixedPitch(regular), 32);
  assert.equal(fixedPitch([regular[0]]), 0);
  for (const axis of ['x', 'y']) {
    const shifted = regular.map((row) =>
      row.map((b, i) => ({ ...b, [axis]: b[axis] + (i % 2) * 7 })),
    );
    assert.equal(fixedPitch(shifted), 0);
  }
  const boxes = structuredClone(regular);
  checkFont({ pitch: 32, lines: boxes }, []);
  assert.deepEqual(boxes, regular);
});

test('broken printed glyphs can rejoin, without swallowing a stop or jumping a space', () => {
  const a = { x: 4, y: 6, width: 13, height: 24, mark: null };
  const b = { x: 23, y: 10, width: 10, height: 14, mark: null };
  assert.deepEqual(rejoinPrint([a, b], 35), [{ ...a, width: 29 }]);
  for (const other of [
    { ...b, mark: '。' },
    { ...b, x: 37 },
    { ...b, width: 24 },
  ])
    assert.deepEqual(rejoinPrint([a, other], 35), [a, other]);
});

test('a printed numeral retains its stroke count without forcing katakana into kanji', () => {
  const ink = new Uint8Array(32 * 32);
  const page = { ink, w: 32 };
  const box = { x: 2, y: 2, width: 28, height: 26 };
  const labels = ['ニ', '一', '二', '三'];
  const list = (...ids) => ids.map((id, i) => ({ id, score: 5 - i }));
  const choose = (ctx) => preferInk(page, box, ctx, list(0, 2, 1, 3), labels)[0].id;
  for (const y of [2, 3, 26, 27]) ink.fill(255, 32 * y + 2, 32 * y + 30);
  assert.equal(choose(list(1, 2, 3, 0)), 2);
  assert.equal(choose(list(0, 1, 2, 3)), 0);
  ink.fill(255, 32 * 15 + 4, 32 * 15 + 27);
  assert.equal(choose(list(2, 1, 3, 0)), 3);
  for (let y = 2; y < 28; y++) ink[y * 32 + 10] = 255;
  assert.equal(choose(list(1, 3, 0, 2)), 1);
});

test('print arbitration keeps alternatives and rejects weak and ambiguous font matches', () => {
  const choices = ['ロ', '口', '日', '甲', '田'];
  assert.equal(confirmPrint(null, choices), choices);
  assert.equal(confirmPrint({ a: '口', b: 'ロ', first: 0.95, second: 0.92 }, choices), choices);
  assert.equal(confirmPrint({ a: '目', b: '日', first: 0.86, second: 0.65 }, choices), choices);
  assert.deepEqual(confirmPrint({ a: '口', b: 'ロ', first: 0.998, second: 0.94 }, choices), [
    '口',
    'ロ',
    '日',
    '甲',
    '田',
  ]);
  assert.equal(choices[0], 'ロ');
});

test('strong printed voicing and a close kanji decision can preserve visual evidence', () => {
  const symbols = ['ガ', 'ダ', '松', '梅'];
  const visual = [
    { id: 0, score: 8 },
    { id: 1, score: 5 },
  ];
  const context = [
    { id: 1, score: 5 },
    { id: 0, score: 2 },
  ];
  assert.equal(preferInk({}, {}, context, visual, symbols)[0].id, 0);
  const a = [
    { id: 2, score: 9 },
    { id: 3, score: 6 },
  ];
  const b = [
    { id: 3, score: 7 },
    { id: 2, score: 6.8 },
  ];
  assert.equal(preferInk({}, {}, b, a, symbols)[0].id, 2);
  assert.equal(preferInk({}, {}, [{ id: 3, score: 9 }, b[1]], a, symbols)[0].id, 3);
});

test('a near tie cannot replace a supported reading with a kanji missing from all five candidates', () => {
  const current = ['末', '来', '木', '水', '求'];
  assert.equal(confirmPrint({ a: '未', b: '末', first: 0.97, second: 0.95 }, current), current);
});

test('a centered bar at a katakana word ending can precede a particle, without changing handwriting', async () => {
  const { kanaChoices } = await import('../ocr/kana-shape.js');
  const normal = { y: 0, width: 33, height: 35 };
  const bar = { y: 15, width: 31, height: 5 };
  const read = (s, box, printed) =>
    kanaChoices(
      [normal, normal, box, normal],
      [...s].map((c) => [c]),
      [...s],
      printed,
    )
      .map((c) => c[0])
      .join('');
  assert.equal(read('タワ上で', bar, true), 'タワーで');
  assert.equal(read('タワ上で', bar, false), 'タワ上で');
  assert.equal(read('ノト一冊', bar, true), 'ノト一冊');
  assert.equal(read('タワ上で', { ...bar, y: 1 }, true), 'タワ上で');
});

test('printed stem width disambiguates candidates only when both are supported', () => {
  const visual = [
    { id: 0, score: 8 },
    { id: 1, score: 5 },
  ];
  const symbols = ['入', '人', 'ヘ'];
  const ink = new Uint8Array(400);
  const box = { x: 0, y: 0, width: 20, height: 20 };
  const resolve = (ranked) => preferInk({ ink, w: 20 }, box, ranked, visual, symbols)[0].id;
  ink.fill(255, 8, 10);
  assert.equal(resolve(visual), 1);
  ink.fill(255, 3, 10);
  const wrong = [{ id: 2, score: 9 }, ...visual];
  assert.equal(resolve(wrong), 0);
  assert.equal(resolve([wrong[0], visual[1]]), 2);
});
