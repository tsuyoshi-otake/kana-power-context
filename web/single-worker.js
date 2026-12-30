import { openSingle } from './models.js?v=6';
import { loadRecheck, readSingle } from './recheck-single.js';
import { rank } from './vision.js?v=4';
import { restrictScript } from './refine.js';
import { printed, shortlist } from './print-match.js';

async function start() {
  const model = await openSingle();
  const vision = await loadRecheck(model);
  self.onmessage = ({ data: { id, pixels, rough, paper, script } }) => {
    try {
      const raw = readSingle(vision, model.labels, pixels, rough, paper);
      const scores = restrictScript(raw, model.labels, script);
      const top = rank(scores, model.profile);
      const ranked =
        rough || paper
          ? top.slice(0, 5).map(({ id }) => model.labels[id])
          : printed(pixels.small, shortlist(top, scores, model.labels));
      postMessage({ status: 'result', id, ranked, plain: ranked });
    } catch (error) {
      postMessage({ status: 'error', id, detail: error.message });
    }
  };
  postMessage({ status: 'ready' });
}
start().catch((error) => postMessage({ status: 'failed', detail: error.message }));
