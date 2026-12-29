import { latinAlternatives } from './latin.js';

const kana = (c) => /^[ァ-ヺー]$/u.test(c);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// Score a run as a whole. An isolated "1" can also be a vertical stroke
// of a kanji. Require support from neighbouring, baseline-aligned glyphs.
function latinRuns(cells, side, pieces, origin = 2.15, bias = -0.05, protect = 1) {
  const path = [0],
    prev = [];
  for (let i = 0; i < cells.length; i++) {
    path[i + 1] = path[i];
    let high = 0,
      low = Infinity,
      maxBottom = -Infinity,
      minBottom = Infinity;
    let score = -origin,
      count = 0;
    for (let j = i; j >= 0 && i - j < 15; j--) {
      const b = cells[j],
        parts = pieces[j];
      if (!parts?.length || parts.length > 4 || b.mark || b.height < 0.32 * side) break;
      if (j < i && cells[j + 1].x - (b.x + b.width) > side * 0.63) break;
      const isKanji = /^\p{Script=Han}$/u.test(b.choices[0]);
      score -= protect * (Math.max(0, b.confidence - 0.42) * 3.2 + (isKanji ? 0.38 : 0));
      for (const p of parts) {
        high = Math.max(high, p.height);
        low = Math.min(low, p.height);
        maxBottom = Math.max(maxBottom, p.y + p.height);
        minBottom = Math.min(minBottom, p.y + p.height);
        const a = p.alternatives.reduce((x, y) => (y.score > x.score ? y : x));
        const fit = clamp((0.81 - p.width / p.height) * 3.2, -1.9, 0.8);
        score += bias + fit + 1.8 * (a.quality - 0.64) + clamp((a.score - 11) * 0.045, -0.55, 0.45);
        count++;
      }
      if (low < 0.48 * high || maxBottom - minBottom > 0.55 * high) break;
      if (count < 2) continue;
      const val =
        path[j] +
        score -
        Math.max(0, 0.85 - low / high) * 3 -
        Math.max(0, (maxBottom - minBottom) / high - 0.2) * 2;
      if (val > path[i + 1]) {
        path[i + 1] = val;
        prev[i + 1] = j;
      }
    }
  }
  const result = cells.slice();
  for (let i = cells.length; i;) {
    const start = prev[i];
    if (start === undefined) {
      i--;
      continue;
    }
    const steps = pieces.slice(start, i).flat();
    const digits = steps.filter((p) => p.alternatives[0].score >= p.alternatives[1].score).length;
    const numeral = digits >= steps.length * 0.5;
    const run = steps.map((p) => {
      const [d, l] = p.alternatives;
      const pick = d.score + (numeral ? 3 : -3) >= l.score ? d : l;
      const choices = [pick.c, pick === d ? l.c : d.c];
      return {
        x: p.x,
        y: p.y,
        width: p.width,
        height: p.height,
        plain: pick.c,
        choices,
        confidence: pick.quality,
      };
    });
    result.splice(start, i - start, ...run);
    i = start;
  }
  return result;
}

export function mixedLine(line, cells) {
  if (cells.length < 2) return cells;
  const vert = line.vertical;
  const sizes = cells.map((b) => (vert ? b.width : b.height)).sort((a, b) => a - b);
  const side = sizes[Math.floor(sizes.length * 0.7)];
  const first = cells.map((b) => b.choices[0]);
  const adjusted = cells.map((b, i) => {
    if (!i || b.mark || first[i] === 'ー') return b;
    const before = kana(first[i - 1]) || kana(cells[i - 1].plain);
    const after = kana(first[i + 1]) || kana(cells[i + 1]?.plain);
    if (!before || (!after && !kana(first[i - 2]) && i + 1 < cells.length)) return b;
    const along = vert ? b.height : b.width,
      thickness = vert ? b.width : b.height;
    if (along < side * 0.45 || thickness > side * 0.35 || along < 2.7 * thickness) return b;
    return { ...b, choices: ['ー', ...b.choices.filter((c) => c !== 'ー')].slice(0, 5) };
  });
  if (vert) return adjusted;
  const parts = cells.map((b) =>
    b.mark || b.height < 0.32 * side ? [] : latinAlternatives(line, b),
  );
  return latinRuns(adjusted, side, parts);
}
