import { createHandwritingReader } from './hand-sdk.mjs?v=110';

// Each page starts its own worker, and can be stopped independently.
onmessage = async ({ data: { rgba, w, h, mode = 'hybrid' } }) => {
  try {
    const line = mode === 'lineH' || mode === 'lineV';
    const reader = await createHandwritingReader(undefined, { mode: line ? 'direct' : mode });
    const result = line
      ? reader.line(rgba, w, h, mode === 'lineV')
      : reader(rgba, w, h, (done, total) => postMessage({ done, total }));
    postMessage({ result });
  } catch (e) {
    postMessage({ error: String(e.message || e) });
  }
};
