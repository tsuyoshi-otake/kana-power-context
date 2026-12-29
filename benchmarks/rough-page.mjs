import { generate, loadGlyphs } from '../src/page_fixture.mjs';
import { readFile } from 'node:fs/promises';
import { createReader } from '../ocr/reader.js';
import { segment } from '../ocr/layout.js';
import { measure } from './score.mjs';
const glyphs = await loadGlyphs(process.argv[2] || 'cache/all.tdic');
// The first page was used to develop the join filter. Score the rest separately.
const pages = [
  ['あしたは山に登る', '朝の光に目を覚ます', '手紙を書いて送る', '明日は晴れますように'],
  ['晴れた日には海へ行く', '昼休みに公園を歩く', '仕事の帰りに本を買う', '電車に乗り会社へ向かう'],
  [
    '駅の前に集まる',
    '日本語の手書き入力',
    '来週の予定を知らせる',
    '会議は午後三時から',
    '明日は図書館へ行く',
  ],
];
// Compose a page with a different shear and baseline for each character.
// On alternate boundaries, draw a stroke from the previous endpoint
// to the next start. The page reader receives only the final RGBA image.
function scribble(lines, linkWidth, seed) {
  const strokes = new Map(),
    links = new Map();
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32 - 0.5;
  const keys = lines.map((line, j) => {
    let last;
    return Array.from(line, (ch, i) => {
      const id = String.fromCharCode(0xe000 + strokes.size);
      const a = rand() * 0.87,
        b = rand() * 0.51,
        dx = rand() * 35,
        dy = rand() * 65;
      const shape = glyphs
        .get(ch)
        .map((path) =>
          path.map(([x, y]) => [
            x + (y - 160) * a + dx + rand() * 20,
            y + (x - 160) * b + dy + rand() * 20,
          ]),
        );
      strokes.set(id, shape);
      const start = shape[0][0];
      if (i && (i + j) % 2 === 1) links.set(id, [[[last[0] - 330, last[1]], start]]);
      else links.set(id, []);
      last = shape.at(-1).at(-1);
      return id;
    }).join('');
  });
  const size = { size: 64, pitch: 66, leading: 100, width: 860, height: 710 };
  const input = generate(strokes, keys, { ...size, weight: 3.1 });
  if (linkWidth) {
    const link = generate(links, keys, { ...size, weight: linkWidth });
    for (let i = 0; i < link.rgba.length; i++)
      input.rgba[i] = Math.min(input.rgba[i], link.rgba[i]);
  }
  return input;
}
const read = await createReader(readFile);

const data = [];
for (const [no, reference] of pages.entries())
  for (const linkWidth of [0, 1.45, 3.1]) {
    const { rgba, width, height } = scribble(reference, linkWidth, 79 + no);
    const answer = { development: no === 0, reference, linkWidth };
    for (const rough of [false, true]) {
      const page = segment(rgba, width, height, { rough });
      const lines = page.lines.map((row) =>
        read(page, row)
          .map((g) => g.choices[0])
          .join(''),
      );
      answer[rough ? 'rough' : 'base'] = { lines, ...measure(reference, lines) };
    }
    data.push(answer);
  }
console.log(JSON.stringify(data, null, 2));
