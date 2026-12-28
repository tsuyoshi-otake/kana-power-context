import { bounds, features } from './glyph.js';

// Use the fonts already on the device. This optional pass runs once per
// regular page, before lines are distributed across recognition workers.
const sans = '"Noto Sans CJK JP", "Yu Gothic", Meiryo, sans-serif';
const serif = '"Noto Serif CJK JP", "Yu Mincho", "Hiragino Mincho ProN", serif';
const families = [
  [400, sans],
  [400, serif],
  [700, sans],
  [700, serif],
];

function shape(ink, stride, box, size) {
  return { f: features(ink, stride, box), w: box.width / size, h: box.height / size };
}

function render(chars, size, [weight, family]) {
  const cols = 64,
    cell = size + 8;
  const canvas = new OffscreenCanvas(cols * cell, cell);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  ctx.font = weight + ' ' + size + 'px ' + family;
  const ink = new Uint8Array(canvas.width * cell);
  const glyphs = [];
  for (let start = 0; start < chars.length; start += cols) {
    ctx.clearRect(0, 0, canvas.width, cell);
    const band = chars.slice(start, start + cols);
    for (const [k, ch] of band.entries()) ctx.fillText(ch, k * cell + 4, Math.round(size * 0.88) + 4);
    const { data } = ctx.getImageData(0, 0, canvas.width, cell);
    for (let i = 0; i < ink.length; i++) ink[i] = data[i * 4 + 3] >= 72 ? 255 : 0;
    for (const [k, ch] of band.entries()) {
      const box = bounds(ink, canvas.width, k * cell, 0, (k + 1) * cell, cell);
      if (box) glyphs.push({ ch, ...shape(ink, canvas.width, box, size) });
    }
  }
  return glyphs;
}

function closest(sample, glyphs) {
  let first = 0,
    second = 0,
    a,
    b;
  for (const g of glyphs) {
    const dx = g.w - sample.w,
      dy = g.h - sample.h;
    if (Math.abs(dx) > 0.26 || Math.abs(dy) > 0.26) continue;
    let s = -(dx * dx + dy * dy) * 1.7;
    const v = sample.f,
      u = g.f;
    for (let i = 0; i < v.length; i++) s += v[i] * u[i];
    if (s > first) {
      second = first;
      b = a;
      first = s;
      a = g.ch;
    } else if (s > second) {
      second = s;
      b = g.ch;
    }
  }
  return { a, b, first, second };
}

export function checkFont(page, symbols) {
  if (!page.pitch || typeof OffscreenCanvas === 'undefined') return;
  const size = Math.min(56, Math.round(page.pitch));
  const boxes = page.lines.flat().filter((b) => !b.mark);
  const samples = boxes.map((b) => shape(page.ink, page.w, b, page.pitch));
  // Probe kana first. Without enough matching shapes, stick to the network.
  const kana = symbols.filter((ch) => /^[ぁ-ゖァ-ヺ]$/.test(ch));
  const subset = samples.filter((_, i) => i % Math.ceil(samples.length / 80) === 0);
  let best = 0,
    style;
  for (const family of families) {
    const probe = render(kana, size, family);
    let score = 0;
    for (const sample of subset) score += Math.max(0, closest(sample, probe).first - 0.78);
    if (score > best) {
      best = score;
      style = family;
    }
  }
  if (!style || best < 0.015 * subset.length) return;
  const glyphs = render(
    symbols.filter((ch) => ch.length === 1),
    size,
    style,
  );
  for (const [i, sample] of samples.entries()) {
    const match = closest(sample, glyphs);
    if (match.first >= 0.84) boxes[i].font = match;
  }
}
