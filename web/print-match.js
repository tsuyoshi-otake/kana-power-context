// Refine only existing predictions. Render on the user's device with no
// font downloads or reference bitmaps stored in the model.
import { normalize } from './image.js?v=2';

const faces = [
  '"Noto Sans CJK JP","Yu Gothic","Hiragino Sans",Meiryo,sans-serif',
  '"Noto Serif CJK JP","Yu Mincho","Hiragino Mincho ProN",serif',
];

let ctx;
const templates = new Map();

function template(c, style, size) {
  const key = c + ':' + style + ':' + size;
  if (templates.has(key)) return templates.get(key);
  ctx ??= new OffscreenCanvas(144, 144).getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, 144, 144);
  ctx.font = (style % 2 ? 'bold ' : '') + size + 'px ' + faces[style >> 1];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(c, 72, 72);
  const alpha = ctx.getImageData(0, 0, 144, 144).data;
  const ink = new Uint8Array(144 * 144);
  // Match a grayscale cutoff of 200 for black text on white.
  for (let i = 0; i < ink.length; i++) if (alpha[4 * i + 3] > 55) ink[i] = 255;
  const u = normalize(ink, 144, 144)?.small;
  if (templates.size >= 2048) templates.clear();
  templates.set(key, u);
  return u;
}

function cosine(x, y) {
  if (!y) return 0;
  let ab = 0,
    aa = 0,
    bb = 0;
  for (let i = 0; i < 1024; i++) {
    ab += x[i] * y[i];
    aa += x[i] * x[i];
    bb += y[i] * y[i];
  }
  return ab / Math.sqrt(aa * bb) || 0;
}

// Keep the overall leaders, then recover kana that can get crowded out
// of a global shortlist of 6,541 classes, especially in heavy type.
export function shortlist(ranked, scores, labels) {
  const all = ranked.slice(0, 6).map(({ id }) => labels[id]);
  const ids = [];
  for (let i = 0; i < labels.length; i++)
    if (/^[ぁ-ゖァ-ヺー]$/.test(labels[i]) && Number.isFinite(scores[i])) ids.push(i);
  ids.sort((a, b) => scores[b] - scores[a]);
  return [...new Set([...all, ...ids.slice(0, 6).map((i) => labels[i])])];
}

export function printed(small, names, draw = template) {
  const original = names.slice(0, 5);
  let first = 0,
    second = 0,
    winner;
  try {
    for (const c of names) {
      if (c.length !== 1) continue;
      let best = 0,
        face;
      // First test the four styles. Only invest in a scale search if
      // this candidate already looks like type at the reference scale.
      for (let f = 0; f < 4; f++) {
        const score = cosine(small, draw(c, f, 96));
        if (score > best) {
          best = score;
          face = f;
        }
      }
      if (best < 0.93) continue;
      for (let size = 28; size <= 128; size += 4)
        best = Math.max(best, cosine(small, draw(c, face, size)));
      if (best > first) {
        second = first;
        first = best;
        winner = c;
      } else second = Math.max(second, best);
    }
  } catch {
    // Worker fonts, OffscreenCanvas or pixel reads may be unavailable.
    return original;
  }
  if (first < 0.985 || first - second < 0.003) return original;
  return [winner, ...original.filter((c) => c !== winner)].slice(0, 5);
}
