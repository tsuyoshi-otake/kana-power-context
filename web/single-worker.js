import { openSingle } from './models.js?v=6';
import { loadRecheck, readSingle } from './recheck-single.js';
import { rank } from './vision.js?v=4';
import { restrictScript } from './refine.js';

async function start() {
  const model = await openSingle();
  const vision = await loadRecheck(model);
  self.onmessage = ({ data: { id, pixels, rough, paper, script } }) => {
    try {
      const scores = readSingle(vision, model.labels, pixels, rough, paper);
      const ranked = rank(restrictScript(scores, model.labels, script), model.profile)
        .slice(0, 5)
        .map(({ id }) => model.labels[id]);
      postMessage({ status: 'result', id, ranked, plain: ranked });
    } catch (error) {
      postMessage({ status: 'error', id, detail: error.message });
    }
  };
  postMessage({ status: 'ready' });
}
start().catch((error) => postMessage({ status: 'failed', detail: error.message }));
