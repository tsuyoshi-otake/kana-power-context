// Browser API. Keep the folders beside this module, including the module workers.
import { picture } from './ocr/picture.js';
import { recognize as startPage } from './ocr/job.js?v=8';
import { checkAmounts, exportText } from './ocr/amounts.js';
import { normalize, photoMask } from './web/image.js';

function startSingle({ data, width, height }, { left, right, invert }, done, fail) {
  const pixels = normalize(photoMask(data, width, height, 0, invert), width, height);
  if (!pixels) throw new Error('文字が見つかりません。1文字だけが入るように切り抜いてください。');
  const worker = new Worker(new URL('./web/worker.js?v=5', import.meta.url), { type: 'module' });
  worker.onerror = () =>
    fail(new Error('1文字認識を起動できません。Workerの配置と配信設定を確認してください。'));
  worker.onmessage = ({ data: message }) => {
    if (message.status === 'ready') {
      worker.postMessage({ id: 1, imageId: 1, pixels, left, right });
    } else if (message.status !== 'result') {
      fail(new Error(message.detail || '1文字認識に失敗しました。'));
    } else if (message.warning) {
      fail(new Error('文脈モデルを読み込めません。前後の文字を省いて再試行できます。'));
    } else {
      done({
        kind: 'single',
        text: message.ranked[0],
        candidates: message.ranked,
        plain: message.plain[0],
      });
    }
  };
  return () => worker.terminate();
}

function textResult(rows, context) {
  const lines = rows.map((row) => {
    const characters = row.map(({ x, y, width, height, choices, plain }) => ({
      text: context ? choices[0] : plain,
      box: { x, y, width, height },
      candidates: choices,
      plain,
    }));
    return { text: characters.map((c) => c.text).join(''), characters };
  });
  return { kind: 'text', text: lines.map((line) => line.text).join('\n'), lines };
}
function formResult(parts) {
  const blocks = parts.map(({ kind, rows }) => ({
    kind,
    rows: rows.map((row) =>
      row.map(({ text, box, confidence, manual, field }) => ({
        text,
        box,
        confidence,
        manual,
        field,
      })),
    ),
  }));
  return {
    kind: 'form',
    text: exportText(parts),
    csv: exportText(parts, true),
    blocks,
    checks: checkAmounts(parts),
  };
}

/** Read one image. See kana.d.ts for the input and the three result shapes. */
export async function recognize(source, options = {}) {
  const {
    mode = 'auto',
    left = '',
    right = '',
    invert = false,
    context = true,
    deskew = true,
    spacing = 1,
    threshold = 25,
    signal,
    onProgress,
  } = options;
  signal?.throwIfAborted();
  if (!['single', 'auto', 'text', 'form'].includes(mode))
    throw new RangeError('mode は single / auto / text / form のいずれかを指定してください。');
  if (
    typeof left !== 'string' ||
    typeof right !== 'string' ||
    (mode !== 'single' && (left || right || invert))
  )
    throw new TypeError(
      'left・right・invert は single 専用です。前後の文脈は文字列で指定してください。',
    );
  if (!(Number.isFinite(spacing) && spacing >= 0.65 && spacing <= 1.4))
    throw new RangeError('spacing は0.65〜1.4で指定してください。');
  if (!(Number.isInteger(threshold) && threshold >= 1 && threshold <= 254))
    throw new RangeError('threshold は1〜254の整数で指定してください。');
  if (![context, deskew, invert].every((v) => typeof v === 'boolean'))
    throw new TypeError('context・deskew・invert は true または false を指定してください。');
  if (onProgress !== undefined && typeof onProgress !== 'function')
    throw new TypeError('onProgress は関数で指定してください。');
  if (!globalThis.crypto?.subtle) throw new Error('HTTPS または localhost から開いてください。');
  if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined')
    throw new Error('Web Worker と WebAssembly SIMD に対応したブラウザが必要です。');
  const canvas = await picture(source, mode === 'single');
  signal?.throwIfAborted();
  const { width, height } = canvas;
  const image = canvas.getContext('2d').getImageData(0, 0, width, height);
  return new Promise((resolve, reject) => {
    let stop,
      finished = false;
    function close() {
      finished = true;
      signal?.removeEventListener('abort', abort);
      stop?.();
    }
    function fail(error) {
      close();
      reject(error);
    }
    function done(result) {
      close();
      resolve({ ...result, width, height });
    }
    function abort() {
      fail(signal.reason);
    }
    signal?.addEventListener('abort', abort, { once: true });
    const handle =
      (fn) =>
      (...args) => {
        if (finished) return;
        try {
          fn(...args);
        } catch (e) {
          fail(e);
        }
      };
    try {
      if (mode === 'single') {
        stop = startSingle(image, { left, right, invert }, done, fail);
      } else {
        const idle = () => {};
        stop = startPage(
          image,
          { mode, threshold, spacing, deskew },
          {
            layout: idle,
            grid: idle,
            partial: idle,
            progress: handle((completed, total) => onProgress?.(completed, total)),
            finish: handle((rows) => done(textResult(rows, context))),
            forms: handle((parts) => done(formResult(parts))),
            error: (message) =>
              fail(
                new Error(
                  message
                    .replace(
                      '「薄い」を選んで再認識してください。',
                      'threshold を14にして再試行してください。',
                    )
                    .replace('「横書き」で試してください。', "mode: 'text' で試してください。"),
                ),
              ),
          },
        );
      }
    } catch (e) {
      fail(e);
    }
  });
}
