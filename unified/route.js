import { segment } from '../ocr/layout.js?v=8';

const quantile = (values, p) =>
  values.sort((a, b) => a - b)[Math.floor((values.length - 1) * p)];

// Call after table detection. "text" means the horizontal A4 layout fits
// the page; a neatly typeset page and regularly spaced pen text can both fit.
// If evidence is scarce prefer the reader that can also handle vertical text.
export function routeLayout({ lines, pitch }) {
  // The A4 segmenter already checks pitch, baseline and height on long rows.
  if (pitch) return 'text';
  if (!lines.length) return 'text'; // Let the A4 reader report empty input.

  // Short rows, headings and mixtures of font sizes may not have one global
  // pitch. Estimate alignment in units of each row's own letter height.
  let pairs = 0;
  let regular = 0;
  for (const line of lines) {
    const body = line.filter((b) => !b.mark);
    if (body.length < 3) continue;
    const height = quantile(body.map((b) => b.height), 0.75);
    const centers = body.map((b) => b.y + b.height / 2);
    const baseline = quantile(centers.slice(), 0.5);
    const steps = [];
    for (let i = 1; i < body.length; i++) {
      const a = body[i - 1], b = body[i];
      steps.push(b.x - a.x + (b.width - a.width) / 2);
    }
    const advance = quantile(steps.slice(), 0.5);
    pairs += steps.length;
    // Wide inter-column spacing is common in vertical manuscripts.
    if (advance < height * 0.8 || advance > height * 1.25) continue;
    const aligned = (i) => Math.abs(centers[i] - baseline) <= Math.max(1, height * 0.065);
    for (const [i, dx] of steps.entries())
      if (Math.abs(dx - advance) <= Math.max(1, advance * 0.1) && aligned(i) && aligned(i + 1))
        regular++;
  }
  return pairs >= 2 && regular >= pairs * 0.72 ? 'text' : 'hand';
}

export function routePage(rgba, width, height, { threshold, deskew } = {}) {
  // User spacing and stroke corrections apply to recognition only.
  return routeLayout(segment(rgba, width, height, { threshold, deskew }));
}
