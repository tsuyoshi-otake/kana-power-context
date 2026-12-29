import { createHandwritingReader } from './hand-sdk.mjs?v=100';
let reader;
onmessage = async ({ data: { rgba, w, h } }) => {
  try {
    reader ??= await createHandwritingReader();
    const result = reader(rgba, w, h, (done, total) => postMessage({ done, total }));
    postMessage({ result });
  } catch (e) {
    postMessage({ error: String(e.message || e) });
  }
};
