import { picture } from '../ocr/picture.js';

export async function recognize(source, options = {}) {
  const { signal, onProgress, mode = 'auto', left = '', right = '', invert = false,
    rough = false, deskew = true, context = true, review = true, spacing = 1, threshold = 25 } = options;
  signal?.throwIfAborted();
  if (!['auto', 'hand', 'text', 'form', 'single'].includes(mode))
    throw RangeError('mode は auto / hand / text / form / single から選んでください。');
  if (typeof left !== 'string' || typeof right !== 'string' ||
    (mode !== 'single' && (left || right || invert)))
    throw TypeError('left・right・invert は1文字用です。前後の文字は文字列で指定してください。');
  if (![context, review, rough, invert, deskew].every((v) => typeof v === 'boolean'))
    throw TypeError('補正の設定は true または false で指定してください。');
  if (onProgress !== undefined && typeof onProgress !== 'function') throw TypeError('onProgress');
  if (!(Number.isFinite(spacing) && spacing >= 0.65 && spacing <= 1.4)) throw RangeError('spacing');
  if (!(Number.isInteger(threshold) && threshold >= 1 && threshold <= 254)) throw RangeError('threshold');
  if (!globalThis.crypto?.subtle) throw Error('HTTPS または localhost から開いてください。');
  const canvas = await picture(source, mode === 'single');
  signal?.throwIfAborted();
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  const settings = { mode, left, right, invert, rough, deskew, context, review, spacing, threshold };
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  let abort;
  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal?.addEventListener('abort', abort, { once: true });
      worker.onerror = (e) => reject(Error(e.message || '認識処理を起動できません。'));
      worker.onmessageerror = () => reject(Error('結果の受信に失敗しました。'));
      worker.onmessage = ({ data: msg }) => {
        if (msg.error) reject(Error(msg.error));
        else if (msg.result) resolve(msg.result);
        else {
          try { onProgress?.(msg.done, msg.total); } catch (e) { reject(e); }
        }
      };
      worker.postMessage({ image: { data, width, height }, options: settings }, [data.buffer]);
    });
  } finally {
    signal?.removeEventListener('abort', abort);
    worker.terminate();
  }
}
