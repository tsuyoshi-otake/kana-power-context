import { refine } from './refine.js';
import { loadVision } from './vision.js?v=4';

// Adjust per-channel responses before ReLU. Multiplying the decoded
// weights' scales and shifting the biases leaves every power seed intact.
export function adjusted(model, code) {
  const result = { ...model };
  let next = 0;
  const delta = () => ((code[next++] << 24) >> 24) / 448;
  for (let k = 0; k <= 10; k++) {
    const bias = model[k + 'b'];
    if (!bias) continue;
    const gain = Float32Array.from(bias, () => 1 + delta());
    result[k + 's'] = model[k + 's'].map((s, i) => s * gain[i]);
    result[k + 'b'] = bias.map((b, i) => b * gain[i] + delta());
  }
  if (next !== code.length) throw Error('Invalid response data');
  return result;
}

function winner(scores) {
  let best = -Infinity,
    second = -Infinity,
    id = -1;
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] > best) {
      second = best;
      best = scores[i];
      id = i;
    } else if (scores[i] > second) second = scores[i];
  }
  return { id, best, gap: best - second };
}

const kana = /^[ぁ-ゖァ-ヺー]$/;
export function recheck(before, after, labels) {
  const ids = labels.flatMap((c, i) => (kana.test(c) ? [i] : []));
  return (big, small, raw = before(big, small)) => {
    const a = winner(raw);
    if (a.gap >= 3 || !ids.some((i) => a.best - raw[i] < 3)) return raw;
    const alt = after(big, small);
    const b = winner(alt);
    if (
      a.id !== b.id &&
      kana.test(labels[b.id]) &&
      b.gap >= 1 &&
      (!kana.test(labels[a.id]) || b.gap > a.gap)
    )
      return alt;
    return raw;
  };
}

export async function loadRecheck(model) {
  const data = {};
  await Promise.all(
    ['power_ascii', 'fold5', 'hi_5'].map(async (k) => (data[k] = await model.load(k))),
  );
  const first = await loadVision({ ...model, load: (k) => data[k] });
  const code = data.fold5.response;
  data.fold5 = adjusted(data.fold5, code.subarray(0, 1248));
  data.hi_5 = adjusted(data.hi_5, code.subarray(1248));
  const second = await loadVision({ ...model, load: (k) => data[k] });
  return { first, scan: recheck(first, second, model.labels) };
}

// Selection after accent recovery. A recognised kana, including a voiced
// character, cannot be overwritten by a second kana interpretation.
export function keepReading(previous, proposed) {
  return kana.test(previous) || !kana.test(proposed);
}

export function readSingle(vision, labels, pixels, rough = false, paper = false) {
  if (paper) return refine(vision.scan, labels, pixels);
  if (rough) return refine(vision.first, labels, pixels, true);
  // The same input and at most one deterministic accent crop are seen by
  // each pass. Cache the raw vectors, since refine can change them in place.
  const saved = [];
  const initial = refine(
    (x, y) => {
      const z = vision.first(x, y);
      saved.push(z.slice());
      return z;
    },
    labels,
    pixels,
  );
  const a = labels[winner(initial).id];
  if (kana.test(a)) return initial;
  let index = 0;
  const proposed = refine((x, y) => vision.scan(x, y, saved[index++]), labels, pixels);
  return keepReading(a, labels[winner(proposed).id]) ? initial : proposed;
}
