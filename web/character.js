import { normalize, photoMask } from './image.js?v=2';

export function startSingle({ data, width, height }, { left, right, invert, rough }, done, fail) {
  const pixels = normalize(photoMask(data, width, height, 0, invert), width, height);
  if (!pixels) throw new Error('文字が見つかりません。1文字だけが入るように切り抜いてください。');
  const worker = new Worker(new URL('./worker.js?v=8', import.meta.url), { type: 'module' });
  worker.onerror = () =>
    fail(new Error('1文字認識を起動できません。Workerの配置と配信設定を確認してください。'));
  worker.onmessage = ({ data: message }) => {
    if (message.status === 'ready') {
      worker.postMessage({ id: 1, imageId: 1, pixels, left, right, rough });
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
