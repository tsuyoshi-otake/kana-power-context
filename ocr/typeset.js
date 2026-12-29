// Square CJK type has both a regular advance and a stable vertical centre.
// Require evidence from the page, not just one short, neatly written word.
export function fixedPitch(lines) {
  const steps = [],
    offsets = [],
    heights = [];
  const quantile = (a, q) => a.sort((x, y) => x - y)[Math.floor((a.length - 1) * q)];
  for (const line of lines) {
    if (line.length < 2) continue;
    const centre = (b) => b.y + b.height / 2;
    const row = line.filter((b) => !b.mark);
    if (row.length < 2) continue;
    const mid = quantile(row.map(centre), 0.5);
    for (const [i, b] of line.entries()) {
      if (b.mark) continue;
      const a = line[i - 1];
      if (a && !a.mark) steps.push(b.x - a.x + (b.width - a.width) / 2);
      offsets.push(Math.abs(centre(b) - mid));
      heights.push(b.height);
    }
  }
  if (steps.length < 10) return 0;
  const pitch = quantile(steps, 0.5);
  return pitch >= 12 &&
    quantile(heights, 0.8) >= pitch * 0.8 &&
    quantile(offsets, 0.85) <= Math.max(1, pitch * 0.05) &&
    quantile(
      steps.map((x) => Math.abs(x - pitch)),
      0.8,
    ) <=
      pitch * 0.09
    ? pitch
    : 0;
}

// Reconnect radicals that are both narrower than a character and together
// fit one printed advance. Do not absorb punctuation or cross a word space.
export function rejoinPrint(line, pitch) {
  const out = [];
  for (const b of line) {
    const a = out.at(-1);
    if (a && !a.mark && !b.mark && a.width < pitch * 0.67 && b.width < pitch * 0.67) {
      const width = b.x + b.width - a.x;
      const y = Math.min(a.y, b.y);
      const height = Math.max(a.y + a.height, b.y + b.height) - y;
      if (width <= pitch && width >= pitch * 0.55 && height >= pitch * 0.55) {
        out[out.length - 1] = { x: a.x, y, width, height, mark: null };
        continue;
      }
    }
    out.push(b);
  }
  return out;
}

// Count long, clearly separated ink bands. Reject vertical joins, curved
// ends and isolated flecks. A single bar can also be a long vowel mark.
function bars({ ink, w }, { x, y, width, height }) {
  if (width < 10 || height < width * 0.45 || height > width * 1.2) return 0;
  let count = 0,
    depth = 0,
    span = 0;
  for (let j = 0; j <= height; j++) {
    let n = 0;
    if (j < height) {
      const start = (y + j) * w + x;
      for (let i = 0; i < width; i++) if (ink[start + i]) n++;
    }
    if (n) {
      depth++;
      span = Math.max(span, n);
    } else if (depth) {
      if (span < width * 0.55 || depth > height * 0.28) return 0;
      count++;
      span = depth = 0;
    }
  }
  return count;
}

// Only arbitrate disagreements. Retain the entire candidate list for edits.
export function preferInk(page, box, ranked, visual, symbols) {
  const [best, next] = visual;
  if (!next) return ranked;
  const first = symbols[best.id],
    winner = symbols[ranked[0].id];
  let target;
  // In square type the upper stroke of 入 extends to the left. 人
  // begins with a narrow stem. Require both visual and layout evidence.
  if (
    first === '入' &&
    /^[人入ヘ]$/.test(winner) &&
    box.width >= 16 &&
    box.height >= 16 &&
    box.width <= 1.3 * box.height
  ) {
    let extent = 0;
    for (let y = 0; y < Math.ceil(box.height * 0.15); y++) {
      const start = (box.y + y) * page.w + box.x;
      let n = 0;
      for (let x = 0; x < box.width; x++) if (page.ink[start + x]) n++;
      extent = Math.max(extent, n / box.width);
    }
    if (extent > 0.26) target = '入';
    if (extent < 0.17 && symbols[next.id] === '人') target = '人';
  }
  if (!target && best.id === ranked[0].id) return ranked;
  if (/^[一二三ニ]$/.test(winner) && /^[一二三ニ]$/.test(first)) {
    const n = bars(page, box);
    // Keep ニ available for katakana words. The decoder decides between
    // the two visually equivalent readings when the number of bars agrees.
    if (n === 2 && winner !== 'ニ') target = '二';
    if (n === 3) target = '三';
  }
  const voiced = (ch) => ch.normalize('NFD')[1] === '\u3099';
  if (voiced(first) && voiced(winner) && best.score - next.score > 1) target = first;
  // Near-tied sentence scores are weak evidence for replacing a clearly
  // dissimilar kanji. Avoid interfering with sizes and script homographs.
  if (/^[㐀-鿿]{2}$/u.test(first + winner) && !target) {
    const alt = ranked.find((c) => c.id === best.id);
    const raw = visual.find((c) => c.id === ranked[0].id);
    if (alt && raw && ranked[0].score - alt.score < 0.5 && best.score - raw.score > 1)
      target = first;
  }
  const pick = target && ranked.find((c) => symbols[c.id] === target);
  return pick ? [pick, ...ranked.filter((c) => c !== pick)] : ranked;
}

// Strong local font evidence can recover a glyph lost to thresholding.
// Do not change script on the basis of a near tie between lookalikes.
export function confirmPrint(font, choices) {
  if (!font || font.a === choices[0]) return choices;
  const { a, b, first, second } = font;
  const gap = first - second;
  // Small differences in horizontal stroke length produce nearly
  // identical templates, even when both readings made the top five.
  if (gap < 0.05 && /^[末未]{2}$/.test(a + choices[0])) return choices;
  if (choices[0] === 'ー' && a === '一') return choices;
  if (
    first < 0.985 &&
    gap < 0.06 &&
    b === choices[0] &&
    /[ニ二ロ口工エ力カ夕タ才オ八ハ卜ト一ー]/.test(a)
  )
    return choices;
  // A slightly better template is insufficient to introduce an unseen
  // alternative when the current model winner was a near-identical match.
  if (!choices.includes(a) && (first < 0.9 || (b === choices[0] && gap < 0.05))) return choices;
  if (gap < (first >= 0.97 ? 0.01 : 0.05)) return choices;
  return [a, ...choices.filter((c) => c !== a)].slice(0, 5);
}
