// Entry point for the standalone, image-only ZIP.
import { picture } from './ocr/picture.js';
import { startSingle } from './web/character.js';

export async function recognize(source, options = {}) {
  const { mode = 'single', invert = false, rough = false, signal } = options;
  signal?.throwIfAborted();
  if (mode !== 'single' || options.left || options.right)
    throw new RangeError(
      '1文字の画像専用です。前後の文字や文書を扱う場合はフル版SDKを使ってください。',
    );
  if (typeof invert !== 'boolean' || typeof rough !== 'boolean')
    throw new TypeError('invert・rough は true または false を指定してください。');
  if (!globalThis.crypto?.subtle) throw new Error('HTTPS または localhost から開いてください。');
  const canvas = await picture(source, true);
  signal?.throwIfAborted();
  const { width, height } = canvas;
  const pixels = canvas.getContext('2d').getImageData(0, 0, width, height);
  let stop, abort;
  try {
    return await new Promise((resolve, reject) => {
      stop = startSingle(
        pixels,
        { invert, rough, left: '', right: '' },
        (result) => resolve({ ...result, width, height }),
        reject,
      );
      abort = () => reject(signal.reason);
      signal?.addEventListener('abort', abort, { once: true });
    });
  } finally {
    signal?.removeEventListener('abort', abort);
    stop?.();
  }
}
