import { readFile } from 'node:fs/promises';
import { segment } from '../ocr/layout.js';
import { createReader } from '../ocr/reader.js';
import { loadGlyphs, generate, distance } from './page_fixture.mjs';
import assert from 'node:assert/strict';
import { paperMask } from '../ocr/contrast.js';

const glyphs = await loadGlyphs(process.argv[2] || 'cache/all.tdic');
const lines = [
  '昨日の夜から雨は降り続いている',
  '今日は近くの図書館に行きました',
  '入口には季節の花も咲いていました',
  '古い地図と世界の歴史の本を借りる',
  '午後には駅の前に友達を迎えに行く',
  '駅前の店の中には長い列もありました',
  '母と兄は明日の朝に出発する予定',
  '次の会議は水曜日の午前十時から',
  '先月の売上と今月の予算を確認する',
  '新しい製品の開発には時間も必要',
  '来年の春には小学校に入学します',
  '京都と奈良の町には古い寺も多い',
  '赤い屋根の家の庭には大きな木',
  '夜になると月と星の光も見えます',
  '今週の金曜日は午後から休みます',
  '病院の受付と薬局の場所を教えて',
  '海の近くに小さな公園もあります',
  '犬と猫はいつも一緒に庭を走る',
  '東京駅から港に向かう急行列車',
  '細い道を右に進み橋を渡ります',
];
const read = await createReader(readFile);
const expected = lines.join('');
const result = { lines, characters: Array.from(expected).length, pages: [] };
for (const options of [{}, { tilt: 0.04, jitter: 0.11 }, { tilt: -0.08, jitter: 0.22, pitch: 43 }]) {
  const { rgba, width, height } = generate(glyphs, lines, options);
  const page = segment(rgba, width, height);
  const original = paperMask(rgba, width, height);
  const neg = rgba.map((v, i) => (i % 4 === 3 ? v : 255 - v));
  assert.deepEqual(paperMask(neg, width, height), original);
  const rows = page.lines.map((boxes) => read(page, boxes));
  const plain = rows.map((row) => row.map((c) => c.plain).join(''));
  const context = rows.map((row) => row.map((c) => c.choices[0]).join(''));
  const summarize = (output) => {
    const edits = distance(expected, output.join(''));
    return { edits, cer: edits / result.characters, output };
  };
  result.pages.push({
    options,
    detectedLines: rows.length,
    detectedCharacters: page.count,
    plain: summarize(plain),
    context: summarize(context),
  });
}
console.log(JSON.stringify(result, null, 2));
