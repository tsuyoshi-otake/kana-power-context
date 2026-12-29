import { createHandwritingReader } from './web/reader.mjs';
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
