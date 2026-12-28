import { segment, originalBox } from './layout.js';
import { createReader } from './reader.js';

let page, read;
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'layout') {
      const { pixels, width, height, options } = data;
      const result = segment(pixels, width, height, options);
      const boxes = result.lines.map((line) => line.map((box) => originalBox(result, box)));
      postMessage({ type: 'layout', page: result, boxes }, [result.ink.buffer]);
    } else if (data.type === 'init') {
      page = data.page;
      read = await createReader(async (path) => {
        if (!data.files[path]) throw new Error('モデルファイルがありません。');
        return data.files[path];
      });
      postMessage({ type: 'ready' });
    } else if (data.type === 'line') {
      const line = read(page, page.lines[data.index], () => postMessage({ type: 'step' }));
      postMessage({ type: 'line', line, index: data.index });
    }
  } catch (e) {
    postMessage({ type: 'error', message: e.message });
  }
};
