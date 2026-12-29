import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openTerms } from '../ocr/hand-terms.js';

const labels = JSON.parse(await readFile('data/KanjiDNN_v4_classes.json', 'utf8'));
const terms = await readFile('models/packed/terms.bin');
const decode = openTerms(terms, labels);

function line(text, vertical = false) {
  return Array.from(text, (c, i) => {
    const side = c === '、' ? 5 : 20;
    return {
      x: vertical ? 0 : 23 * i,
      y: vertical ? 23 * i : 0,
      width: side,
      height: side,
      choices: [c],
      plain: c,
      confidence: 0.55,
      scores: [{ id: labels.indexOf(c), score: 1 }],
      ...(c === '、' ? { mark: c } : {}),
    };
  });
}
const sentence = (cells) => cells.map((c) => c.choices[0]).join('');

test('word context can restore small kana and voicing in both directions', () => {
  for (const vertical of [false, true]) {
    for (const [typo, expected] of [
      ['シヨツピング', 'ショッピング'],
      ['ハンハーガー', 'ハンバーガー'],
      ['コーヒ一', 'コーヒー'],
    ]) {
      const src = line(typo, vertical);
      const result = decode(src, vertical);
      assert.equal(sentence(src), typo);
      assert.equal(sentence(result), expected);
      assert.deepEqual(
        result.map((c) => c.plain),
        Array.from(typo),
      );
      assert.ok(result.every((c) => c.choices.length <= 5 && c.choices.includes(c.plain)));
    }
  }
});
test('only a tiny internal speck can be omitted from a word', () => {
  assert.equal(sentence(decode(line('シヨツ、ピング'), false)), 'ショッピング');
  for (const text of ['', '東', '五七五', '東京、神戸', 'トマトとレタス', 'ABC123']) {
    assert.equal(sentence(decode(line(text), false)), text);
  }
  const original = line('シヨツ、ピング');
  original[3].width = 20;
  assert.equal(decode(original, false).length, original.length);
});
test('compound terms require adjacent kanji and a matching vocabulary', () => {
  assert.ok(decode.pair('日', '本') > 0);
  assert.equal(decode.pair('日', '?'), 0);
  assert.throws(() => openTerms(terms.slice(0, 7), labels), /辞書/);
});
