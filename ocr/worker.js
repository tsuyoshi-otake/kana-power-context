import { segment, originalBox } from './layout.js?v=4';
import { createReader } from './reader.js?v=4';
import { detectTables } from './grid.js';

let page, read, grid, regions;
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'layout') {
      const { pixels, width, height, options } = data;
      if (options.mode !== 'text') {
        grid = detectTables(pixels, width, height);
        if (grid) {
          const { formRegions } = await import('./forms.js');
          regions = formRegions(grid);
          const boxes = regions.flatMap((part) => part.rows.flat().map(grid.originalBox));
          postMessage({ type: 'grid', boxes });
          return;
        }
        if (options.mode === 'form')
          throw new Error('罫線で囲まれた表が見つかりません。用紙全体が写っているか確認してください。');
      }
      const result = segment(pixels, width, height, options);
      const boxes = result.lines.map((line) => line.map((box) => originalBox(result, box)));
      postMessage({ type: 'layout', page: result, boxes }, [result.ink.buffer]);
    } else if (data.type === 'init' || data.type === 'forms') {
      page = data.page;
      read = await createReader(async (path) => {
        if (!data.files[path]) throw new Error('モデルファイルがありません。');
        return data.files[path];
      });
      if (data.type === 'forms') {
        const { readForms } = await import('./forms.js');
        const symbols = JSON.parse(
          new TextDecoder().decode(data.files['data/KanjiDNN_v4_classes.json']),
        );
        const blocks = readForms(grid, regions, read, symbols, () => postMessage({ type: 'step' }));
        postMessage({ type: 'forms', blocks });
      } else postMessage({ type: 'ready' });
    } else if (data.type === 'line') {
      const line = read(page, page.lines[data.index], () => postMessage({ type: 'step' }));
      postMessage({ type: 'line', line, index: data.index });
    }
  } catch (e) {
    postMessage({ type: 'error', message: e.message });
  }
};
