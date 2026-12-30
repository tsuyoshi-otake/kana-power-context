import { createHandwritingReader as open } from '../../ocr/hand-page.js';
import { fetchBytes } from '../../web/models.js';
import { readLabels } from './labels.js';
export { readLabels };

// The redistributable SDK stores labels as codepoint deltas. Expand back
// to the unmodified JSON interface, so the two loaders have identical IDs.
export async function createHandwritingReader(read = fetchBytes, refine) {
  return open(async (path) => {
    if (path !== 'data/KanjiDNN_v4_classes.json') return read(path);
    return new TextEncoder().encode(JSON.stringify(await readLabels(read)));
  }, refine);
}
