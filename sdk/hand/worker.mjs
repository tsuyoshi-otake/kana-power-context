import { createHandwritingReader } from './web/reader.mjs';
onmessage = async ({ data: { rgba, w, h, mode = 'hybrid' } }) => {
  try {
    const single = mode === 'lineH' || mode === 'lineV';
    const reader = await createHandwritingReader(undefined, { mode: single ? 'direct' : mode });
    const result = single
      ? reader.line(rgba, w, h, mode === 'lineV')
      : reader(rgba, w, h, (done, total) => postMessage({ done, total }));
    postMessage({ result });
  } catch (e) {
    postMessage({ error: String(e.message || e) });
  }
};
