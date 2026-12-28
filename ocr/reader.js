import { openModels } from '../web/models.js';
import { loadLineModels } from '../web/language.js?lines=1';
import { loadVision, rank } from '../web/vision.js';
import { normalize } from '../web/image.js';
import { decodeLine } from './sequence.js';
import { crop, originalBox } from './layout.js?v=4';

// On a short, predominantly kana sample, repeated evidence for one script
// can disambiguate glyphs such as い and ハ. A single confident character
// outside that script vetoes the bias. Never force a class or change raw OCR.
function scriptOf(ch) {
  if (/^[ぁ-ゖ]$/.test(ch)) return 1;
  if (/^[ァ-ヺ]$/.test(ch)) return 2;
  return 0;
}

export async function createReader(read) {
  const models = await openModels(read, true);
  const [vision, language] = await Promise.all([loadVision(models), loadLineModels(models)]);
  const { symbols } = language;
  const cache = new WeakMap();
  function predict(page, box) {
    if (box.mark) return [{ id: symbols.indexOf(box.mark), score: 0 }];
    if (cache.get(box)?.page === page) return cache.get(box).list;
    const pixels = crop(page, box);
    if (!pixels) return [{ id: language.unknown, score: 0 }];
    const list = rank(vision(pixels.big, pixels.small, true))
      .filter((x) => symbols[x.id] !== 'REJECT')
      .slice(0, page.cellScores ? 16 : 10);
    cache.set(box, { page, list });
    return list;
  }
  const letter = ({ id }) => symbols[id] ?? '□';
  const script = (item) => scriptOf(letter(item));
  // An isolated glyph has no neighbours for the language model. If the
  // surrounding script conflicts with the visual winner, pool a second
  // view with slightly heavier strokes and a narrower aspect ratio.
  function secondView(page, box, row) {
    const base = crop(page, box);
    if (!base) return row;
    const width = 54,
      mask = new Uint8Array(width * 64);
    for (let y = 1; y < 63; y++)
      for (let x = 1; x < width - 1; x++) {
        const i = y * 64 + Math.floor((x * 64) / width),
          p = base.big;
        if (Math.max(p[i], p[i - 1], p[i + 1], p[i - 64], p[i + 64]) >= 108) mask[y * width + x] = 255;
      }
    const view = normalize(mask, width, 64);
    if (!view) return row;
    const scores = vision(view.big, view.small, true);
    return row.map(({ id, score }) => ({ id, score: (score + scores[id]) / 2 }));
  }
  function sameScript(page, boxes, rows) {
    if (!page.lines || page.count > 32 || !page.lines.includes(boxes)) return rows;
    const sample = page.lines
      .flat()
      .filter((b) => !b.mark)
      .map((b) => predict(page, b));
    if (sample.length < 3) return rows;
    for (const mode of [1, 2]) {
      const anchors = sample.filter((r) => script(r[0]) === mode);
      if (anchors.length < Math.max(2, sample.length * 0.4)) continue;
      if (!sample.every((r) => r.some((v) => script(v) === mode && v.score >= r[0].score - 4))) continue;
      if (rows.length === 1 && !boxes[0].mark && script(rows[0][0]) !== mode)
        rows = [secondView(page, boxes[0], rows[0])];
      return rows.map((r) =>
        r
          .map(({ id, score }) => ({ id, score: score + (scriptOf(symbols[id]) === mode ? 1.8 : 0) }))
          .sort((a, b) => b.score - a.score),
      );
    }
    return rows;
  }
  return (page, boxes, progress = () => {}) => {
    const rows = boxes.map((box) => {
      const candidates = predict(page, box);
      progress();
      return candidates;
    });
    const ranked = decodeLine(sameScript(page, boxes, rows), language);
    return boxes.map((box, i) => ({
      ...originalBox(page, box),
      plain: letter(rows[i][0]),
      ...(page.cellScores
        ? { scores: rows[i].map(({ id, score }) => ({ ch: letter({ id }), score })) }
        : {}),
      choices: ranked[i].slice(0, 5).map(letter),
    }));
  };
}
