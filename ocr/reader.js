import { openModels } from '../web/models.js?v=4';
import { loadLineModels } from '../web/language.js?v=2';
import { loadVision, rank } from '../web/vision.js?v=2';
import { normalize, roughScores } from '../web/image.js?v=2';
import { kanaChoices } from './kana-shape.js?v=7';
import { thinView } from './ink-views.js';
import { voicedBase } from './dakuten.js?v=2';
import { confirmPrint, preferInk } from './typeset.js?v=2';
import { decodeLine } from './sequence.js?v=2';
import { crop, originalBox } from './layout.js?v=8';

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
  // Restrict the second inference to a voiced kana already supported by
  // the whole image. Keep both the base and the original class in play.
  const bases = new Map();
  for (const [id, ch] of symbols.entries()) {
    const [base, accent] = ch.normalize('NFD');
    if (accent === '\u3099' && scriptOf(base)) bases.set(id, symbols.indexOf(base));
  }
  function readGlyph(pixels, textLine, handwriting, rough) {
    const first = vision(pixels.big, pixels.small, true);
    const logits = rough ? roughScores(vision, pixels.big, first, true) : first;
    let ranking = rank(logits);
    // A merged stroke can make a kanji look like kana. On handwritten
    // lines, allow a second view regardless of the first candidate's script.
    const gap = ranking[0].score - ranking[1].score;
    const kanji = /^[㐀-鿿]$/u.test(symbols[ranking[0].id]);
    if (textLine && (handwriting ? gap < 3 : kanji && gap < 1)) {
      const light = thinView(pixels.big);
      if (light) {
        const other = vision(light.big, light.small, true);
        // Avoid replacing the image evidence with another near tie.
        const [best, second] = rank(other);
        if (handwriting || best.score - second.score >= 0.7)
          ranking = rank(logits.map((z, i) => (z + other[i]) * 0.5));
      }
    }
    const candidates = ranking.filter((v) => bases.has(v.id) && v.score >= ranking[0].score - 4);
    if (!candidates.length) return ranking;
    const body = voicedBase(pixels.big);
    if (!body) return ranking;
    const scores = vision(body.base.big, body.base.small, true);
    const best = Math.max(...scores);
    for (const candidate of candidates) {
      const diff = best - scores[bases.get(candidate.id)];
      if (diff <= 1.5) candidate.score += 3.5 - 1.5 * diff;
    }
    return ranking.sort((a, b) => b.score - a.score);
  }
  function predict(page, box) {
    if (box.mark) return [{ id: symbols.indexOf(box.mark), score: 0 }];
    if (cache.get(box)?.page === page) return cache.get(box).list;
    const pixels = crop(page, box);
    if (!pixels) return [{ id: language.unknown, score: 0 }];
    const handwriting = page.slope !== undefined && !page.pitch;
    const raw = readGlyph(pixels, page.slope !== undefined, handwriting, page.rough);
    const uncertain = handwriting && raw[0].score - raw[1].score < 2;
    const list = raw
      .filter((x) => symbols[x.id] !== 'REJECT')
      .slice(0, page.cellScores || uncertain ? 16 : 10);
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
        if (Math.max(p[i], p[i - 1], p[i + 1], p[i - 64], p[i + 64]) >= 108)
          mask[y * width + x] = 255;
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
      if (!sample.every((r) => r.some((v) => script(v) === mode && v.score >= r[0].score - 4)))
        continue;
      if (rows.length === 1 && !boxes[0].mark && script(rows[0][0]) !== mode)
        rows = [secondView(page, boxes[0], rows[0])];
      return rows.map((r) =>
        r
          .map(({ id, score }) => ({
            id,
            score: score + (scriptOf(symbols[id]) === mode ? 1.8 : 0),
          }))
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
    // Kana heads can favour ロ, ニ or ヘ over visually similar kanji.
    // Attenuate that bias in mixed prose. Keep short entries, table cells
    // and lines rich in katakana at their original strength.
    let candidates = sameScript(page, boxes, rows);
    if (
      page.slope !== undefined &&
      rows.length >= 5 &&
      rows.filter((r) => script(r[0]) === 2).length <= rows.length / 3
    ) {
      candidates = candidates.map((row) =>
        row.map((v) => (script(v) === 2 ? { ...v, score: v.score - 1.5 } : v)),
      );
    }
    const ranked = decodeLine(candidates, language, page.slope !== undefined && !page.pitch);
    // Very short same-script lines have little usable context. Retain a
    // strong visual winner when decoding substitutes another full-size kana.
    const mode = script(rows[0]?.[0] ?? { id: language.unknown });
    const shortKana = mode && rows.length <= 3 && rows.every((r) => script(r[0]) === mode);
    const choices = ranked.map((row, i) => {
      if (page.pitch) row = preferInk(page, boxes[i], row, rows[i], symbols);
      const best = rows[i][0],
        other = rows[i].find((v) => v.id === row[0].id);
      if (
        shortKana &&
        script(row[0]) === mode &&
        other &&
        best.score - other.score > 2 &&
        !/[ぁぃぅぇぉゃゅょっァィゥェォャュョッ]/.test(letter(row[0]))
      )
        return [best, ...row.filter((v) => v.id !== best.id)].slice(0, 5).map(letter);
      return row.slice(0, 5).map(letter);
    });
    const contextual = page.cellScores
      ? choices
      : kanaChoices(
          boxes,
          choices,
          rows.map((r) => letter(r[0])),
          !!page.pitch,
        );
    return boxes.map((box, i) => ({
      ...originalBox(page, box),
      plain: letter(rows[i][0]),
      ...(page.cellScores
        ? { scores: rows[i].map(({ id, score }) => ({ ch: letter({ id }), score })) }
        : {}),
      choices: confirmPrint(box.font, contextual[i]),
    }));
  };
}
