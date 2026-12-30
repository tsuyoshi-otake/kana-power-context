// One image model for A4, supplied context and local second readings.
// Keep contextual and visual alternatives separate for user inspection.
import { normalize, photoMask } from '../web/image.js?v=2';
import { openModels } from '../web/models.js?v=6';
import { rank } from '../web/vision.js?v=4';
import { loadLanguage } from '../web/language.js?v=4';
import { loadRecheck, readSingle } from '../web/recheck-single.js';
import { printed, shortlist } from '../web/print-match.js';

export async function createCharacterReader(read) {
  const model = await openModels(read, true);
  const { labels } = model;
  const vision = await loadRecheck({
    ...model,
    async load(name) {
      const weights = await model.load(name);
      if (name === 'fold5') weights.response = await read('sdk/channels.bin');
      return weights;
    },
  });
  let language;
  return async (pixels, { left = '', right = '', rough = false } = {}) => {
    const scores = readSingle(vision, labels, pixels, rough);
    const ranked = rank(scores, model.profile).filter(({ id }) => labels[id] !== 'REJECT');
    const names = ranked.slice(0, 5).map(({ id }) => labels[id]);
    const context = Boolean(left || right);
    if (context) {
      language ??= await loadLanguage(model);
      const candidates = language(ranked, left, right).slice(0, 5).map(({ id }) => labels[id]);
      return { kind: 'single', text: candidates[0], candidates, plain: names[0], context };
    }
    const candidates = rough ? names : printed(pixels.small, shortlist(ranked, scores, labels));
    return { kind: 'single', text: candidates[0], candidates, plain: names[0], context };
  };
}

export function imagePixels({ data, width, height }, invert = false) {
  return normalize(photoMask(data, width, height, 0, invert), width, height);
}

function isolate({ data, width, height }, box) {
  const x = Math.max(0, Math.floor(box.x)), y = Math.max(0, Math.floor(box.y));
  const w = Math.min(width, Math.ceil(box.x + box.width)) - x;
  const h = Math.min(height, Math.ceil(box.y + box.height)) - y;
  if (!(w >= 6 && h >= 6 && w < 2.3 * h && h < 2.6 * w)) return;
  const cut = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < h; i++) {
    const src = ((i + y) * width + x) * 4;
    cut.set(data.subarray(src, src + w * 4), i * w * 4);
  }
  return imagePixels({ data: cut, width: w, height: h });
}

const japanese = /^[ぁ-ゖァ-ヺー\p{Script=Han}]$/u;

// Never edit the first choice, numeric strings, or table values. Rank a
// suggestion only if the alternative has independent visual support. Limit
// work per page; do not let suggestions leak into neighbouring contexts.
export async function addSuggestions(page, image, open) {
  let reader;
  page.reviewed = page.suggestions = 0;
  for (const { characters } of page.lines) {
    const words = characters.map((ch) => ch.text);
    for (const [i, ch] of characters.entries()) {
      if (page.reviewed >= 48) return;
      if (!ch.box || !japanese.test(ch.text) || !ch.candidates?.length) continue;
      if (/[0-9０-９A-Za-z]/.test((words[i - 1] || '') + (words[i + 1] || ''))) continue;
      if (ch.plain === ch.text && !(ch.confidence < 0.62)) continue;
      const pixels = isolate(image, ch.box);
      if (!pixels) continue;
      const left = words.slice(Math.max(0, i - 4), i).join('');
      const right = words.slice(i + 1, i + 5).join('');
      reader ??= await open();
      const other = await reader(pixels, { left, right });
      page.reviewed++;
      if (other.text === ch.text || !japanese.test(other.text)) continue;
      if (other.text !== other.plain && !ch.candidates.includes(other.text)) continue;
      ch.suggestion = other.text;
      ch.candidates = [...new Set([ch.text, other.text, ...ch.candidates])].slice(0, 5);
      page.suggestions++;
    }
  }
}
