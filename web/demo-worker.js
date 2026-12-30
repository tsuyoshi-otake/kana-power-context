// Use the exact single-character SDK on Pages, including its three compact
// image assets. Only the optional language data lives outside this SDK.
import { openSingle, fetchBytes } from '../sdk/print/web/models.js?v=6';
import { loadRecheck, readSingle } from '../sdk/print/web/recheck-single.js';
import { printed, shortlist } from '../sdk/print/web/print-match.js';
import { rank } from '../sdk/print/web/vision.js?v=4';
import { roughScores } from './image.js?v=2';
import { fetchBytes as siteBytes } from './models.js?v=6';

export async function createDemoReader(read, languageLoader = async (model) => {
  const { loadLanguage } = await import('./language.js?v=4');
  return loadLanguage(model);
}) {
  const model = await openSingle(read);
  const vision = await loadRecheck(model);
  const { labels, profile } = model;
  const names = (ranked) => ranked.slice(0, 5).map(({ id }) => labels[id]);
  let language;
  let cached;
  return async ({ imageId, pixels, left, right, rough, paper }) => {
    const context = !!(left || right);
    let warning = false;
    if (context) {
      try {
        // The published context evaluation used the original unadjusted
        // scores. Share decoded weights, but do not feed it the font result.
        language ??= languageLoader(model);
        const apply = await language;
        if (imageId === undefined || cached?.imageId !== imageId || cached.rough !== rough) {
          const raw = vision.first(pixels.big, pixels.small);
          const scores = rough ? roughScores(vision.first, pixels.big, raw) : raw;
          cached = { imageId, rough, raw: rank(scores, profile) };
        }
        const raw = cached.raw;
        return { ranked: names(apply(raw, left, right)), plain: names(raw), context: true };
      } catch {
        language = null;
        warning = true;
      }
    }
    const z = readSingle(vision, labels, pixels, rough, paper);
    const top = rank(z, profile);
    const plain = names(top);
    const ranked = rough || paper ? plain : printed(pixels.small, shortlist(top, z, labels));
    return { ranked, plain, warning, context: false, corrected: ranked[0] !== plain[0] };
  };
}

async function start() {
  const read = (path) =>
    path === 'web/packed.json' || /^models\/packed\/[^/]+\.kpc$/.test(path)
      ? siteBytes(path)
      : fetchBytes(path);
  const recognize = await createDemoReader(read);
  self.onmessage = async ({ data }) => {
    const start = performance.now();
    try {
      const result = await recognize(data);
      postMessage({
        status: 'result',
        id: data.id,
        ...result,
        ms: Math.round(performance.now() - start),
      });
    } catch (error) {
      postMessage({ status: 'error', id: data.id, detail: error.message });
    }
  };
  postMessage({ status: 'ready' });
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope)
  start().catch((error) => postMessage({ status: 'failed', detail: error.message }));
