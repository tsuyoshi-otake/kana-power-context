import { level } from './level.js';
import { handInk } from './hand-lines-ink.js';
import { groupHandLines } from './hand-lines.js';
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];
export function columnRoute(gray, pixels, w, h) {
  let best;
  for (const image of [pixels, level(gray, w, h), level(gray, w, h, true)]) {
    if (!image) continue;
    const fg = handInk(image, w, h),
      s = fg.scale;
    if (s < 14) continue;
    const lines = groupHandLines(fg, true).lines;
    const plausible = lines.filter(
      (l) => l.h > s * 2.9 && l.h < s * 34 && l.w < s * 2.5 && l.w > s * 0.45,
    );
    if (plausible.length < 4 || plausible.length > 18) continue;
    const top = median(plausible.map((l) => l.origin)),
      lh = median(plausible.map((l) => l.h));
    const core = plausible.filter(
      (l) => Math.abs(l.origin - top) < 1.55 * s && l.h / lh < 1.85 && l.h / lh > 0.4,
    );
    if (core.length < 4 || core.length < 0.68 * lines.length) continue;
    const pos = core.map((l) => l.cross + l.w * 0.5 + l.slope * (top + lh / 2));
    const delta = pos.slice(1).map((a, i) => (pos[i] - a) / s);
    const step = median(delta.slice());
    if (
      step < 0.85 ||
      step > 5 ||
      Math.min(...delta) < 0.56 ||
      delta.filter((x) => Math.abs(x / step - 1) < 0.36).length < 0.65 * delta.length
    )
      continue;
    const dev = core.reduce((a, l) => a + Math.abs(l.origin - top), 0) / (core.length * s);
    const m = core.reduce((a, l) => a + l.h / s, 0);
    if (m < 27 || m > 188) continue;
    const quality = (m * (1 - dev * 0.64) * core.length) / lines.length;
    if (!best || quality > best.quality) best = { quality, core, dev, m };
  }
  return best;
}
