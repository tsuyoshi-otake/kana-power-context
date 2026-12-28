import { fetchBytes } from '../web/models.js';

let modelCache;
function download() {
  if (!modelCache) {
    const paths = [
      'web/conv.wasm',
      'web/compact.json',
      'data/KanjiDNN_v4_classes.json',
      ...['power_ascii', 'fold5', 'hi_5', 'language', 'cloze'].map(
        (n) => 'models/compact/' + n + '.npz',
      ),
    ];
    modelCache = Promise.all(paths.map(async (path) => [path, await fetchBytes(path)]))
      .then(Object.fromEntries)
      .catch((e) => {
        modelCache = null;
        throw e;
      });
  }
  return modelCache;
}

// Share one download across workers. Hand out whole lines (not individual
// characters) and assemble by line index regardless of completion order.
export function recognize(image, options, events) {
  const workers = [];
  let done = false,
    completed = 0,
    scheduled = 0,
    progress = 0;
  let rows = [],
    count = 0;
  function stop() {
    done = true;
    for (const worker of workers) worker.terminate();
    workers.length = 0;
  }
  function fail(message) {
    if (done) return;
    stop();
    events.error(message);
  }
  function request(worker) {
    if (scheduled < rows.length) worker.postMessage({ type: 'line', index: scheduled++ });
  }
  function spawn() {
    const worker = new Worker(new URL('./worker.js?v=6', import.meta.url), { type: 'module' });
    workers.push(worker);
    worker.onerror = () => fail('認識処理を開始できませんでした。ページを再読み込みしてください。');
    worker.onmessage = async ({ data }) => {
      if (done) return;
      if (data.type === 'error') {
        modelCache = null;
        fail(data.message);
        return;
      }
      if (data.type === 'font') {
        try {
          const files = await download();
          if (!done)
            worker.postMessage({ type: 'font', labels: files['data/KanjiDNN_v4_classes.json'] });
        } catch {
          fail('モデルを読み込めませんでした。接続を確認し、再認識してください。');
        }
      } else if (data.type === 'grid') {
        count = data.boxes.length;
        events.grid(data.boxes);
        try {
          const files = await download();
          if (!done) worker.postMessage({ type: 'forms', files });
        } catch {
          fail('帳票の認識モデルを読み込めませんでした。');
        }
      } else if (data.type === 'forms') {
        stop();
        if (data.blocks.length) events.forms(data.blocks);
        else events.error('表の中に文字が見つかりません。「横書き」で試してください。');
      } else if (data.type === 'layout') {
        const { page, boxes } = data;
        count = page.count;
        if (!count) {
          fail('文字を検出できませんでした。薄い字は「薄い」を選んで再認識してください。');
          return;
        }
        events.layout(boxes, (Math.atan(page.slope) * 180) / Math.PI, count);
        rows = new Array(page.lines.length);
        const limit =
          navigator.deviceMemory <= 4
            ? 1
            : Math.min(3, Math.ceil((navigator.hardwareConcurrency || 2) / 3));
        const n = Math.min(limit, rows.length, Math.ceil(count / 48));
        try {
          const files = await download();
          if (done) return;
          while (workers.length < n) spawn();
          for (const member of workers) member.postMessage({ type: 'init', page, files });
        } catch {
          fail('モデルを読み込めませんでした。接続を確認し、再認識してください。');
        }
      } else if (data.type === 'ready') request(worker);
      else if (data.type === 'step') events.progress(++progress, count);
      else if (data.type === 'line') {
        rows[data.index] = data.line;
        if (++completed === rows.length) {
          stop();
          events.finish(rows);
        } else {
          events.partial(rows);
          request(worker);
        }
      }
    };
    return worker;
  }
  try {
    const { data: pixels, width, height } = image;
    spawn().postMessage({ type: 'layout', pixels, width, height, options }, [pixels.buffer]);
  } catch {
    fail('ブラウザで認識処理を開始できませんでした。');
  }
  return stop;
}
