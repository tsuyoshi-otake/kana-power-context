// Isolated image-only entry point for the optional strokes build.
import { picture } from './ocr/picture.js';
import { normalize, photoMask } from './web/image.js?v=2';

export async function recognize(source, options = {}) {
  const {
    mode = 'single',
    invert = false,
    rough = false,
    paper = false,
    signal,
    script = 'all',
  } = options;
  signal?.throwIfAborted();
  if (mode !== 'single' || options.left || options.right)
    throw new RangeError('前後の文脈を含まない1文字画像を指定してください。');
  if (typeof invert !== 'boolean' || typeof rough !== 'boolean' || typeof paper !== 'boolean')
    throw new TypeError('invert・rough・paper は true または false を指定してください。');
  if (paper && rough) throw new RangeError('paper と rough は同時に指定できません。');
  if (!['all', 'kana', 'hiragana', 'katakana'].includes(script))
    throw new RangeError('script が不正です。');
  if (!globalThis.crypto?.subtle) throw new Error('HTTPS または localhost から開いてください。');
  const canvas = await picture(source, true);
  signal?.throwIfAborted();
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  const pixels = normalize(photoMask(data, width, height, 0, invert), width, height);
  if (!pixels) throw new Error('文字が見つかりません。1文字だけが入るように切り抜いてください。');
  const worker = new Worker(new URL('./web/worker.js', import.meta.url), { type: 'module' });
  let abort;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal?.addEventListener('abort', abort, { once: true });
      worker.onerror = () =>
        reject(new Error('1文字認識を起動できません。Workerの配置を確認してください。'));
      worker.onmessage = ({ data: m }) => {
        if (m.status === 'ready') worker.postMessage({ id: 1, pixels, rough, paper, script });
        else if (m.status === 'result')
          resolve({
            kind: 'single',
            text: m.ranked[0],
            candidates: m.ranked,
            plain: m.plain[0],
            width,
            height,
          });
        else reject(new Error(m.detail || '1文字認識に失敗しました。'));
      };
    });
  } finally {
    signal?.removeEventListener('abort', abort);
    worker.terminate();
  }
}
