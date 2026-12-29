import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRows } from '../ocr/hand-context.js';
import { choosePaper } from '../ocr/hand-page.js';
import { strokeView } from '../ocr/hand-view.js';

function line(text, vertical = false) {
  return {
    text,
    characters: Array.from(text, (c, i) => ({
      text: c,
      plain: c,
      candidates: [c],
      confidence: 0.7,
      box: { x: vertical ? 20 : 24 * i, y: vertical ? 24 * i : 20, width: 18, height: 18 },
    })),
  };
}
const none = () => 0;
test('a small separated list dot can be excluded on either writing axis', () => {
  for (const vertical of [true, false]) {
    const l = line('の買い物', vertical);
    const marker = l.characters[0];
    assert.equal(cleanRows([l], vertical, none)[0].text, l.text);
    Object.assign(marker.box, { width: 4, height: 4 });
    const fixed = cleanRows([l], vertical, none)[0];
    assert.equal(fixed.text, '買い物');
    assert.deepEqual(fixed.characters[0].box, l.characters[1].box);
    assert.equal(l.characters.length, 4);
    marker.text = '。';
    assert.equal(cleanRows([l], vertical, none)[0].characters.length, 4);
  }
});

test('keep the geometry, original reading and ordered alternatives of a repaired character', () => {
  const l = line('入カ値');
  const pair = (a, b) => (a === '入' && b === '力' ? 3 : 0);
  assert.equal(cleanRows([l], false, none)[0].text, '入カ値');
  const r = cleanRows([l], false, pair)[0];
  assert.equal(r.text, '入力値');
  assert.equal(r.characters[1].plain, 'カ');
  assert.deepEqual(r.characters[1].candidates, ['力', 'カ']);
  assert.equal(cleanRows([line('カタカナ')], false, pair)[0].text, 'カタカナ');
  const plain = line('米かある');
  assert.equal(cleanRows([plain], false, pair)[0].text, plain.text);
  plain.characters[1].candidates.push('が');
  assert.equal(cleanRows([plain], false, pair)[0].text, '米がある');
});

test('handle a decimal point in a horizontal expression and leave vertical lists alone', () => {
  const expression = line('xニ2、5');
  assert.equal(cleanRows([expression], false, none)[0].text, 'x=2.5');
  assert.equal(cleanRows([expression], true, none)[0].text, 'xニ2、5');
  assert.equal(cleanRows([line('犬、猫')], false, none)[0].text, '犬、猫');
});

test('weak evidence cannot rotate a page and an empty alternative cannot erase it', () => {
  const page = { lines: [line('あ')], st: 0.41, vertical: false };
  const other = { lines: [line('な', true)], st: 0.43, vertical: true };
  assert.equal(choosePaper(page, other, none).text, 'あ');
  other.st = 0.62;
  const best = choosePaper(page, other, none);
  assert.equal(best.vertical, true);
  assert.equal(best.text, 'な');
  other.lines = [];
  assert.equal(choosePaper(page, other, none).text, 'あ');
});

test('a second view is optional for blank crops and does not modify the first image', () => {
  const image = new Uint8Array(4096);
  assert.equal(strokeView(image, 0), null);
  for (let i = 19; i < 45; i++) image.fill(255, i * 64 + 23, i * 64 + 31);
  const copy = image.slice();
  const view = strokeView(image, 5);
  assert.ok(view.big.some(Boolean));
  assert.deepEqual(image, copy);
});
