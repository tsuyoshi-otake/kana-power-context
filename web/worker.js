import { roughScores } from './image.js?v=2';
import { openSingle } from './models.js?v=6';
import { loadVision, rank } from './vision.js?v=4';

let vision, language, labels, models;
let lastImage = -1,
  lastRough,
  visual;
const simplify = (candidates) => candidates.slice(0, 5).map(({ id }) => labels[id]);

async function init() {
  try {
    // The public demo always uses the compact model, including on old bookmarked URLs.
    models = await openSingle();
    labels = models.labels;
    vision = await loadVision(models);
    postMessage({ status: 'ready' });
  } catch (error) {
    postMessage({ status: 'failed', detail: error.message });
  }
}
init();
self.onmessage = async ({ data }) => {
  const { id, imageId, pixels, left, right, rough = false } = data;
  try {
    const start = performance.now();
    if (imageId !== lastImage || rough !== lastRough) {
      const { big, small } = pixels;
      const scores = vision(big, small);
      visual = rank(rough ? roughScores(vision, big, scores) : scores, models.profile);
      lastRough = rough;
      lastImage = imageId;
    }
    const raw = visual;
    let top = raw;
    let warning = false;
    if (left || right) {
      try {
        language ??= import('./language.js?v=4').then(({ loadLanguage }) => loadLanguage(models));
        top = (await language)(raw, left, right);
      } catch (error) {
        language = null;
        warning = true;
      }
    }
    postMessage({
      status: 'result',
      id,
      ranked: simplify(top),
      plain: simplify(raw),
      warning,
      ms: Math.round(performance.now() - start),
    });
  } catch (error) {
    postMessage({ status: 'error', id, detail: error.message });
  }
};
