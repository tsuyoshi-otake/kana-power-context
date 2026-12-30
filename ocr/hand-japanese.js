import { alternate, useLayout } from './stream-layout.js';
import { gaps, includeGap, interleave } from './pen-gap.js';
import { handCells } from './hand-cells.js';
import { legibility } from './hand-paper.js';
import { normalizedPaper, extractRecovered } from './hand-restore.js';
import { readPageLines, reading } from './hand-page.js';
import { readFrames } from './hand-ctc.js';
import { refineLine } from './hand-refine.js';
import { fuse, peaks } from './hand-consensus.js';

const views = [
  [21.75, 1.25, 0],
  [19.5, 1.5, 2],
  [24, 1.11, 1],
];

// Check the geometric proposal before committing to a second full page read.
// A cleaner-looking fragment can have very high confidence after losing most of the page.
export function plausibleSize(oldCount, count) {
  return (
    count > 0 &&
    count < Math.max(240, oldCount * 1.45) &&
    count >= Math.min(8, oldCount * 0.1) &&
    count > oldCount * 0.42 &&
    (!oldCount || count < oldCount * 1.75)
  );
}
export function preferMask(quality, other) {
  return quality < 0.53 && other > quality + 0.02;
}

export function support(line, cells, ps) {
  let sum = 0;
  for (const b of cells) {
    const c = b.scores?.[0];
    const rare = c && c.id >= 2965 && c.id < 6355;
    const good = !b.mark && c && c.score >= 8 && b.confidence > 0.48 && !rare;
    const agrees = ps.some(
      (p) =>
        p.strength > 0.8 &&
        Math.abs(p.mid - b.x - b.width / 2) < p.side * 0.2 &&
        (p.c === b.choices[0] || (p.c === '□' && c?.id < 2965)),
    );
    sum +=
      b.confidence +
      (c?.score ?? 0) * 0.05 -
      (rare ? 0.5 : 0) -
      (b.mark ? 0.5 : 0) +
      (good ? 0.45 : 0) +
      (agrees ? 0.4 : 0);
  }
  for (const p of ps) if (p.strength > 1.55) sum += 0.4;
  let pixels = 0;
  for (const v of line.ink) if (v) pixels++;
  const density = pixels / line.ink.length;
  const wide = (line.vertical ? line.w : line.h) > 1.8 * line.scale;
  return sum / cells.length - (wide ? 0.18 : 0) - (density < 0.05 || density > 0.31 ? 0.2 : 0);
}

// Reject weak traces only if stronger rows on the same sheet provide a reference.
export function keepRows(rows) {
  if (rows.length < 2) return rows;
  const scores = rows.map((r) => r.support).sort((a, b) => a - b);
  const n = scores.length;
  const median = (scores[n >> 1] + scores[(n - 1) >> 1]) / 2;
  const threshold = Math.min(0.84, Math.max(median, scores.at(-1) - 0.34) - 0.3);
  const keep = rows.filter((r) => r.support >= threshold);
  return keep.length ? keep : rows;
}

export function jointReader(net, review, restore = false, post, retry = false) {
  const refine = {
    page({ rows, vertical, quality, rgba, w, h, reader, secondary = false }) {
      if (quality < 0.53) {
        const input = normalizedPaper(rgba, w, h);
        if (input) {
          const candidate = extractRecovered(rgba, w, h, net.recover(input, w, h));
          const size = candidate.lines.reduce((s, l) => s + handCells(l).length, 0);
          const count = rows.reduce((s, r) => s + r.input.cells.length, 0);
          if (plausibleSize(count, size) && preferMask(quality, legibility(candidate.lines, reader))) {
            const alt = readPageLines(candidate, reader, w, h, undefined, refine);
            if (alt.length) {
              rows = alt;
              vertical = candidate.vertical;
            }
          }
        }
      }
      const propose = ({ input: { line, cells, first } }) => {
        const ps = vertical ? [] : peaks(readFrames(line, cells, net, views));
        return { line, cells, first, ps, support: support(line, cells, ps) };
      };
      const kept = keepRows(rows.map(propose));
      const extra = [];
      if (restore) {
        for (const candidate of gaps(
          rgba,
          w,
          h,
          kept.map((r) => r.line),
          vertical,
        )) {
          const [raw] = readPageLines({ lines: [candidate.line] }, reader, w, h, undefined, refine);
          if (!raw) continue;
          const row = propose(raw);
          if (includeGap(candidate, row.support, row.cells.length))
            extra.push({ row, where: candidate.where });
        }
      }
      let chosen = interleave(kept, extra, vertical).map(({ line, cells, first, ps }) => {
        const initial = vertical ? first : refineLine(line, cells, first);
        const base = reader.terms(vertical ? initial : fuse(line, initial, ps), vertical);
        const output = review ? review({ line, cells, initial, ps, base, reader }) : base;
        return { line, cells: output };
      });
      if (secondary) return chosen;
      if (retry) {
        const alt = alternate(rgba, w, h, chosen, vertical);
        if (alt) {
          const inputs = readPageLines(alt, reader, w, h, undefined, refine);
          const other = refine.page({
            rows: inputs,
            vertical: alt.vertical,
            quality: 1,
            rgba,
            w,
            h,
            reader,
            secondary: true,
          });
          if (useLayout(chosen, other, w, h)) {
            chosen = other;
            vertical = alt.vertical;
          }
        }
      }
      if (post) chosen = post(chosen, reader);
      const lines = chosen.map(({ line, cells }) => reading(line, cells, w, h));
      return { lines, vertical };
    },
  };
  return refine;
}
