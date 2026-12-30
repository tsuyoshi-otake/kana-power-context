import { openTerms } from './hand-terms.js';
import { strokeView } from './hand-view.js';
import { openModels } from '../web/models.js?v=4';
import { loadLineModels } from '../web/language.js?v=2';
import { loadVision, normalizeStrokes } from '../web/vision.js?v=2';
import { crop } from './layout.js?v=8';
import { decodeLine } from './sequence.js?v=2';
import { kanaChoices } from './kana-shape.js?v=7';
import { thinView } from './ink-views.js';
import { voicedBase } from './dakuten.js?v=2';

// Maintain a short list in descending score order. Iterating by class id
// preserves the original tie-break without sorting all 6,541 classes.
function shortlist(logits, reject) {
  const row = [];
  for (let id = 0; id < logits.length; id++) {
    const score = logits[id];
    if (id === reject || (row.length === 48 && score <= row[47].score)) continue;
    let j = row.length;
    while (j && row[j - 1].score < score) {
      if (j < 48) row[j] = row[j - 1];
      j--;
    }
    row[j] = { id, score };
  }
  return row;
}

// Compare competing segmentations using visual evidence only. This is a
// relative score over likely classes, not a calibrated probability.
function confidence(scores) {
  let total = 0;
  for (let i = 0; i < Math.min(16, scores.length); i++)
    total += Math.exp(scores[i].score - scores[0].score);
  return 1 / total;
}

export async function createHandReader(read) {
  const models = await openModels(read, true);
  const [vision, language, bytes] = await Promise.all([
    loadVision(models),
    loadLineModels(models),
    models.read('models/packed/terms.bin'),
  ]);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (
    Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('') !==
    '51179bdf0c6dca12b3e700682c01fa7bbdcff58c650d27390f91ca2596216960'
  )
    throw new Error('手書き原稿の辞書が一致しません。');
  const terms = openTerms(bytes, models.labels);
  const { symbols, prior, unknown } = language;
  const reject = symbols.indexOf('REJECT');
  const cache = new WeakMap();
  const letter = ({ id }) => symbols[id] ?? '□';
  const voiced = [];
  for (const [id, ch] of models.labels.entries()) {
    const [base, mark] = ch.normalize('NFD');
    if (mark !== '\u3099') continue;
    const plain = symbols.indexOf(base);
    if (plain >= 0) voiced.push([id, plain]);
  }

  // Recheck ambiguous dense strokes or a detached dakuten. At most one
  // extra view per box, including boxes shared by competing partitions.
  function visual({ big, small }) {
    const raw = vision(big, small, true);
    const row = shortlist(raw, reject);
    const certainty = confidence(row);
    if (certainty > 0.74) return row;
    const body = voicedBase(big);
    if (body) {
      const base = vision(body.base.big, body.base.small, true);
      const best = Math.max(...base);
      const scores = raw.slice();
      for (const [id, plain] of voiced) {
        const gap = best - base[plain];
        if (gap < 2)
          scores[id] = Math.max(scores[id] + 3.5 - 1.5 * gap, row[0].score + 1.5 - 1.8 * gap);
      }
      return shortlist(scores, reject);
    }
    if (certainty > 0.4 || normalizeStrokes(big).width < 3.2) return row;
    const light = thinView(big);
    if (!light) return row;
    const other = vision(light.big, light.small, true);
    return shortlist(
      raw.map((z, i) => 0.4 * z + 0.6 * other[i]),
      reject,
    );
  }

  // Keep rare characters available but discount unlikely near-ties. The
  // offset compensates for the much larger number of individual kanji.
  const han = symbols.map((c) => /^\p{Script=Han}$/u.test(c));
  const kata = symbols.map((c) => /^[ァ-ヺー]$/u.test(c));
  const bias = Float64Array.from(
    prior,
    (p, id) => 0.23 * Math.log(Math.max(0.000004, p) / 0.0001) + (han[id] ? 1 : kata[id] ? 0.1 : 0),
  );
  // Unknown compounds and loanwords are weakly represented in short
  // dialogue. Add a script transition score while retaining the trigram.
  const contextual = {
    ...language,
    conditional(a, b, c) {
      const bonus = kata[c] ? (kata[b] ? 1.8 : -0.4) : han[c] && han[b] ? 0.4 : 0;
      return (0.28 * language.conditional(a, b, c) + bonus) / 0.3;
    },
    boost: (context, ids) => language.boost(context, ids).map((x) => x * (0.25 / 0.3)),
  };
  function predict(line, box, saved) {
    if (box.mark) {
      const id = symbols.indexOf(box.mark);
      return { plain: box.mark, scores: [{ id: id < 0 ? unknown : id, score: 0 }], confidence: 1 };
    }
    const key = [box.x, box.y, box.width, box.height].join(',');
    if (saved.has(key)) return saved.get(key);
    const pixels = crop(line, box);
    const scores = pixels ? visual(pixels) : [{ id: unknown, score: 0 }];
    const result = {
      plain: letter(scores[0]),
      scores,
      confidence: pixels ? confidence(scores) : 0,
    };
    saved.set(key, result);
    return result;
  }

  // Keep layout comparison inexpensive. Only resample ambiguous glyphs on the
  // chosen path. The last shortlisted logit bounds all discarded classes.
  function secondLook(line, box, first) {
    if (first.confidence > 0.72 || box.mark || Math.min(box.width, box.height) < line.scale * 0.35)
      return first;
    const data = crop(line, box);
    if (!data) return first;
    const revised = strokeView(data.big, normalizeStrokes(data.big).width);
    if (!revised) return first;
    const floor = first.scores.at(-1).score;
    const z = vision(revised.big, revised.small, true).map((value) => 0.5 * value + 0.5 * floor);
    for (const { id, score } of first.scores) z[id] += 0.5 * (score - floor);
    const scores = shortlist(z, reject);
    return { plain: letter(scores[0]), scores, confidence: confidence(scores) };
  }

  function reader(line, boxes, context = true) {
    if (!cache.has(line)) cache.set(line, new Map());
    const saved = cache.get(line);
    const cells = boxes.map((box) => {
      const first = predict(line, box, saved);
      return context ? secondLook(line, box, first) : first;
    });
    if (!context)
      return cells.map((cell) => ({ ...cell, choices: cell.scores.slice(0, 5).map(letter) }));
    const rows = cells.map(({ scores }) =>
      scores
        .map(({ id, score }) => ({ id, score: 0.8 * score + bias[id] }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 8),
    );
    const ranked = decodeLine(rows, contextual, true);
    // kanaChoices expects progression on x and a baseline towards +y.
    const aligned = line.vertical
      ? boxes.map((b) => ({ ...b, x: b.y, y: b.x, width: b.height, height: b.width }))
      : boxes;
    const choices = kanaChoices(
      aligned,
      ranked.map((row) => row.slice(0, 5).map(letter)),
      cells.map((cell) => cell.plain),
    );
    return cells.map((cell, i) => ({
      ...cell,
      choices: boxes[i].mark ? [cell.plain] : choices[i],
    }));
  }
  return Object.assign(reader, { terms, pair: terms.pair, language, kanji: vision.kanji });
}
