import { recognizePixels } from './engine.js';

async function read(path) {
  const r = await fetch(new URL('../' + path, import.meta.url));
  if (!r.ok) throw Error('読込エラー ' + r.status + ' ' + path);
  return new Uint8Array(await r.arrayBuffer());
}

self.onmessage = async ({ data: { image, options } }) => {
  try {
    const progress = (done, total) => postMessage({ done, total });
    const result = await recognizePixels(image, options, read, progress);
    postMessage({ result });
  } catch (e) {
    postMessage({ error: e.message || String(e) });
  }
};
