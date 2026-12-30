import { createHandwritingReader as open } from '../../ocr/hand-page.js';
import { fetchBytes } from '../../web/models.js';

// The redistributable SDK stores labels as codepoint deltas. Expand back
// to the unmodified JSON interface, so the two loaders have identical IDs.
export async function createHandwritingReader(read = fetchBytes, refine) {
  return open(async (path) => {
    if (path !== 'data/KanjiDNN_v4_classes.json') return read(path);
    return new TextEncoder().encode(JSON.stringify(await readLabels(read)));
  }, refine);
}
export async function readLabels(read) {
  const buf = await read('data/classes.bin');
  const labels = [];
  let point = 0;
  for (let i = 0; i < buf.length; i++) {
    const delta = buf[i];
    if (delta) point += delta;
    else {
      if (i + 3 >= buf.length) throw new Error('クラス表を確認できません');
      point = buf[++i] * 65536 + buf[++i] * 256 + buf[++i];
    }
    labels.push(String.fromCodePoint(point));
  }
  labels.push('REJECT');
  return labels;
}
