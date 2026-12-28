import { readFile } from 'node:fs/promises';
import { segment } from '../ocr/layout.js';
import { createReader } from '../ocr/reader.js';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { paperMask } from '../ocr/contrast.js';

// Supply a local copy of Tomoe's all.tdic. Only the RGBA pixels produced by
// generate() cross the boundary into the page recognizer.
const txt = await readFile(process.argv[2] || 'cache/all.tdic', 'utf8');
assert.equal(
  createHash('sha256').update(txt).digest('hex'),
  '41d50c6ae4df24bac0c53f9ddc8a3d1eb96e436c4ab544b8c5b9b61dc267e8f4',
);
const glyphs = new Map(
  txt
    .trim()
    .split(/\r?\n\r?\n/)
    .map((block) => {
      const [ch, , ...strokes] = block.split(/\r?\n/);
      return [
        ch,
        strokes.map((s) => Array.from(s.matchAll(/\((-?\d+) (-?\d+)\)/g), (m) => [+m[1], +m[2]])),
      ];
    }),
);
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
function generate(
  lines,
  {
    size = 48,
    pitch = 53,
    leading = 70,
    tilt = 0,
    jitter = 0,
    width = 1100,
    height = 1556,
    weight = 2.6,
  } = {},
) {
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
  let seed = 7;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32 - 0.5;
  };
  for (const [j, line] of lines.entries()) {
    for (const [i, ch] of Array.from(line).entries()) {
      const x = 80 + i * pitch + rand() * jitter * size,
        y = 90 + j * leading + rand() * jitter * size;
      const strokes = glyphs.get(ch);
      assert.ok(strokes, 'Missing stroke data: ' + ch);
      const scale = (size / 320) * (1 + rand() * jitter);
      for (const pts of strokes)
        for (let p = 1; p < pts.length; p++) {
          const [x0, y0] = pts[p - 1],
            [x1, y1] = pts[p];
          const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * scale * 2) || 1;
          for (let k = 0; k <= n; k++) {
            const a = (x0 + ((x1 - x0) * k) / n) * scale + x,
              b = (y0 + ((y1 - y0) * k) / n) * scale + y + (a - width / 2) * tilt;
            for (let l = Math.floor(b - weight); l <= b + weight; l++)
              for (let r = Math.floor(a - weight); r <= a + weight; r++) {
                if ((l - b) ** 2 + (r - a) ** 2 > (weight * weight) / 4) continue;
                const t = (l * width + r) * 4;
                rgba[t] = rgba[t + 1] = rgba[t + 2] = 24;
              }
          }
        }
    }
  }
  return { rgba, width, height };
}
function distance(s, t) {
  const a = Array.from(s),
    b = Array.from(t);
  let cost = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const x of a) {
    const next = [cost[0] + 1];
    for (let i = 0; i < b.length; i++) {
      next.push(Math.min(next[i] + 1, cost[i + 1] + 1, cost[i] + Number(x !== b[i])));
    }
    cost = next;
  }
  return cost[b.length];
}
const read = await createReader(readFile);
const expected = lines.join('');
const result = { lines, characters: Array.from(expected).length, pages: [] };
for (const options of [{}, { tilt: 0.04, jitter: 0.11 }, { tilt: -0.08, jitter: 0.22, pitch: 43 }]) {
  const { rgba, width, height } = generate(lines, options);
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
