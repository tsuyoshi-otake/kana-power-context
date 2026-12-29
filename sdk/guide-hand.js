// Only load the handwriting engine for this mode. Changing modes cancels the worker.
export function runHand(canvas, signal, progress) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const w = canvas.width,
      h = canvas.height;
    const rgba = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    const worker = new Worker(new URL('../web/hand-worker.js?v=100', import.meta.url), {
      type: 'module',
    });
    function finish(error, result) {
      signal.removeEventListener('abort', abort);
      worker.terminate();
      if (error) reject(error);
      else resolve(result);
    }
    const abort = () => finish(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }) => {
      if (data.error) finish(new Error(data.error));
      else if (data.result) finish(null, data.result);
      else progress(data.done, data.total);
    };
    worker.onerror = () => finish(new Error('手書き原稿版の読み込みに失敗しました。'));
    try {
      worker.postMessage({ rgba, w, h }, [rgba.buffer]);
    } catch (error) {
      finish(error);
    }
  });
}

export function handCode(html) {
  const statement = "import { createHandwritingReader } from './kana-power-hand/web/reader.mjs';";
  if (!html)
    return [
      statement,
      '',
      'const read = await createHandwritingReader();',
      '// canvas は原稿を描いた Canvas。座標はこの画像上の値です。',
      "const ctx = canvas.getContext('2d');",
      'const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);',
      'const page = read(data, width, height);',
      'console.log(page.text, page.vertical);',
      'const first = page.lines[0]?.characters[0];',
      'if (first) console.log(first.box, first.candidates);',
    ].join('\n');
  return [
    '<!doctype html>',
    '<html lang="ja">',
    '<meta charset="utf-8">',
    '<title>手書き原稿を読む</title>',
    '<input id="file" type="file" accept="image/jpeg,image/png,image/webp">',
    '<pre id="out"></pre>',
    '<script type="module">',
    "  const out = document.querySelector('#out');",
    "  document.querySelector('#file').onchange = async ({ target }) => {",
    '    const file = target.files[0];',
    '    if (!file) return;',
    '    target.disabled = true;',
    "    out.textContent = '認識中…';",
    '    let worker, image;',
    '    try {',
    '      image = await createImageBitmap(file);',
    '      const scale = Math.min(1, 1600 / Math.max(image.width, image.height));',
    "      const canvas = document.createElement('canvas');",
    '      const w = canvas.width = Math.round(image.width * scale);',
    '      const h = canvas.height = Math.round(image.height * scale);',
    "      const ctx = canvas.getContext('2d');",
    "      ctx.fillStyle = 'white';",
    '      ctx.fillRect(0, 0, w, h);',
    '      ctx.drawImage(image, 0, 0, w, h);',
    '      const rgba = ctx.getImageData(0, 0, w, h).data;',
    "      worker = new Worker('./kana-power-hand/worker.mjs', { type: 'module' });",
    '      const page = await new Promise((resolve, reject) => {',
    '        worker.onmessage = ({ data }) => {',
    '          if (data.error) reject(new Error(data.error));',
    '          else if (data.result) resolve(data.result);',
    '        };',
    "        worker.onerror = () => reject(new Error('SDKを読み込めませんでした'));",
    '        worker.postMessage({ rgba, w, h }, [rgba.buffer]);',
    '      });',
    '      out.textContent = page.text;',
    '      console.log(page.vertical, page.lines);',
    '    } catch (error) {',
    '      out.textContent = error.message;',
    '    } finally {',
    '      worker?.terminate();',
    '      image?.close();',
    '      target.disabled = false;',
    '    }',
    '  };',
    '</script>',
    '</html>',
  ].join('\n');
}
