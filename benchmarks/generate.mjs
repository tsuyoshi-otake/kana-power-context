import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { generate, loadGlyphs } from '../src/page_fixture.mjs';

// Additional original strokes in the same 320 x 320 coordinate system.
// Tomoe's all.tdic has very few katakana and lacks most voiced syllables.
const paths = {
  ヤ: '30,145 258,83 209,166 / 91,38 154,277',
  ミ: '76,42 155,56 233,86 / 82,130 157,147 215,178 / 60,221 163,243 248,287',
  ム: '156,32 113,127 45,249 246,222 / 195,153 258,237 275,274',
  レ: '85,40 86,268 196,205 270,119',
  ハ: '105,94 89,167 49,238 / 191,77 236,143 273,229',
  ヒ: '78,53 79,225 91,249 149,258 255,248 / 83,143 172,121 241,90',
  ー: '36,158 124,162 282,150',
  マ: '29,85 281,67 247,116 161,204 / 109,157 174,214 211,272',
  フ: '48,73 257,57 237,139 205,199 164,236 90,274',
  ロ: '48,70 64,262 / 51,75 263,59 244,240 / 66,249 245,238',
  ツ: '45,88 78,163 / 133,68 154,141 / 260,65 232,158 185,221 108,266',
  コ: '55,81 252,65 241,246 / 44,250 241,238',
  リ: '96,51 95,169 / 225,36 225,153 205,219 145,275',
  チ: '218,41 158,66 61,83 / 29,154 286,129 / 168,67 161,173 138,225 88,273',
  ス: '61,72 238,53 176,155 103,222 36,266 / 171,157 222,198 275,264',
  ヨ: '48,72 247,51 243,252 / 63,158 245,144 / 45,250 242,239',
  ク: '131,36 101,98 43,160 / 116,78 263,62 223,152 169,222 99,269',
  ル: '112,69 103,168 79,226 34,262 / 172,44 171,257 225,219 283,143',
  ト: '115,33 113,278 / 114,124 181,146 245,181',
  ナ: '34,134 130,122 281,112 / 175,36 170,164 143,224 85,276',
  タ: '128,36 91,106 36,161 / 112,76 265,54 216,158 153,228 73,277 / 104,143 185,191',
};
const glyphs = await loadGlyphs(process.argv[2] || 'cache/all.tdic');
for (const [ch, d] of Object.entries(paths))
  glyphs.set(
    ch,
    d.split(' / ').map((stroke) => stroke.split(' ').map((point) => point.split(',').map(Number))),
  );
const specs = JSON.parse(
  await readFile(
    process.argv.includes('--holdout') ? 'benchmarks/holdout.json' : 'benchmarks/pages.json',
    'utf8',
  ),
);
for (const ch of new Set(specs.flatMap((s) => [...s.lines.join('')]))) {
  if (glyphs.has(ch)) continue;
  const [base, mark] = ch.normalize('NFD');
  const small = 'ゃゅょっッャョ'.indexOf(base);
  const source = glyphs.get(small < 0 ? base : 'やゆよつツヤヨ'[small]);
  if (!source) throw new Error('Missing glyph: ' + ch);
  const strokes = source.map((s) =>
    s.map(([x, y]) => (small >= 0 ? [x * 0.69 + 55, y * 0.69 + 76] : [x * 0.84, y * 0.89 + 31])),
  );
  if (mark === '\u3099')
    strokes.push(
      [
        [217, 38],
        [241, 73],
      ],
      [
        [256, 23],
        [281, 57],
      ],
    );
  else if (mark === '\u309a')
    strokes.push([
      [232, 47],
      [240, 27],
      [261, 24],
      [276, 40],
      [273, 61],
      [253, 69],
      [235, 59],
      [232, 47],
    ]);
  else if (small < 0) throw new Error('Missing mark: ' + ch);
  glyphs.set(ch, strokes);
}
await mkdir('cache/comparison', { recursive: true });
for (const { id, lines, options } of specs) {
  const { rgba } = generate(glyphs, lines, {
    width: 800,
    height: 1132,
    size: 41,
    pitch: 43,
    leading: 78,
    ...options,
  });
  await writeFile('cache/comparison/' + id + '-pen.rgba', rgba);
}
