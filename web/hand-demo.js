import { boxInspector } from '../sdk/hand/web/boxes.mjs';
import { handwritingMemo } from '../ocr/ink-memo.js?v=2';
const $ = (s) => document.querySelector(s),
  canvas = $('canvas'),
  ctx = canvas.getContext('2d', { willReadFrequently: true }),
  out = $('textarea'),
  mode = $('#mode'),
  feedback = $('#sampleFeedback');
const buttons = ['#copy', '#save'],
  status = (s) => ($('#status').textContent = s);
const local = location.protocol === 'file:';
$('#help').hidden = !local;
let worker,
  started,
  version = 0,
  direction = '';
function count() {
  const v = out.value;
  for (const b of buttons) $(b).disabled = !v;
  $('#count').textContent = v
    ? direction + v.split('\n').length + '行 · ' + [...v.replace(/\n/g, '')].length + '字'
    : '';
}
out.oninput = count;
const inspector = boxInspector(canvas, out, $('#boxes'), $('#box-info'));
function cancel() {
  if (worker) worker.terminate();
  worker = null;
  $('#stop').hidden = true;
  out.readOnly = false;
}
let exampleText = null;
const hints = {
  hybrid: '行全体の読みと、1文字ずつの読みを照合します。',
  direct: '文字の区切りを決めず、行の画像から直接読み取ります。',
  previous: '文字の位置を推定し、1文字ずつ候補を選びます。',
  lineH: '横書きの1行だけを切り出した画像を選んでください。',
  lineV: '縦書きの1列だけを切り出した画像を選んでください。',
};
mode.onchange = () => {
  $('#modeHint').textContent =
    hints[mode.value] + (canvas.hidden ? '' : ' 「再認識」で適用します。');
};

// Compare only the final OCR output. Never send the reference to the reader.
function checkSample(text) {
  const expected = $('#reference').textContent.split('\n');
  const actual = text.split('\n');
  const rows = Array.from({ length: Math.max(expected.length, actual.length) }, (_, i) => i)
    .filter((i) => actual[i] !== expected[i])
    .map((i) => i + 1);
  feedback.hidden = false;
  feedback.classList.toggle('review', rows.length > 0);
  feedback.textContent = rows.length
    ? '認識時に見本と違った行は' +
      rows.join('・') +
      '行目です。「見本の正解と出典」で確認できます。'
    : '認識結果は見本の正解と一致しました。';
}

function markSample(selected) {
  for (const mode of samples)
    $('#try-' + mode).setAttribute('aria-pressed', String(mode === selected));
  if (selected || samples.includes(location.hash.slice(1)))
    history.replaceState(
      null,
      '',
      location.pathname + location.search + (selected ? '#' + selected : ''),
    );
}

function reset() {
  exampleText = null;
  markSample(null);
  inspector.clear();
  version++;
  direction = '';
  cancel();
  out.value = '';
  count();
  canvas.hidden = true;
  canvas.width = 1;
  canvas.height = 1;
  $('#memoHint').hidden = true;
  feedback.hidden = true;
  mode.onchange();
  $('#empty').hidden = false;
  $('#stage').style.justifyContent = 'center';
  $('#stage').style.alignItems = 'center';
  $('#size').textContent = '原稿を正面から撮影してください。';
  $('#zoom').textContent = '拡大';
  canvas.className = '';
  for (const b of ['#rotate', '#clear', '#zoom', '#again']) $(b).disabled = true;
  status('画像を待っています');
}
async function load(file, { rotate = false, sample = false, again = false } = {}) {
  if (local) {
    status('ローカルサーバーで開いてください');
    return;
  }
  if (!file && !rotate && !again) return;
  if (
    out.value &&
    out.value !== exampleText &&
    !confirm('読み取り結果を新しい原稿で置き換えますか？')
  )
    return;
  const id = ++version;
  if (sample && mode.value.startsWith('line')) mode.value = 'hybrid';
  const selected = mode.value,
    label = mode.selectedOptions[0].textContent;

  inspector.clear();
  cancel();
  status('画像を準備しています');
  try {
    const img = await createImageBitmap(
      sample ? await handwritingMemo(file === 'vertical') : rotate || again ? canvas : file,
    );
    if (id !== version) {
      img.close();
      return;
    }
    const ratio = Math.min(1, 1600 / Math.max(img.width, img.height)),
      w = Math.round(img.width * ratio),
      h = Math.round(img.height * ratio);
    if (Math.min(w, h) < 8) {
      img.close();
      throw Error('画像が小さすぎます');
    }
    canvas.width = rotate ? h : w;
    canvas.height = rotate ? w : h;
    ctx.save();
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (rotate) {
      ctx.translate(h, 0);
      ctx.rotate(Math.PI / 2);
    }
    ctx.drawImage(img, 0, 0, w, h);
    ctx.restore();
    img.close();
    exampleText = null;
    if (!again) markSample(sample ? file : null);
    $('#empty').hidden = true;
    canvas.hidden = false;
    $('#memoHint').open = false;
    if (!rotate && !again) $('#memoHint').hidden = !sample;
    feedback.hidden = true;
    $('#modeHint').textContent = hints[selected];
    if (canvas.classList.contains('zoom')) $('#zoom').click();
    for (const b of ['#rotate', '#clear', '#zoom', '#again']) $(b).disabled = false;
    $('#size').textContent = canvas.width + ' × ' + canvas.height + ' px';
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    out.value = '';
    direction = '';
    out.readOnly = true;
    count();
    $('#stop').hidden = false;
    started = performance.now();
    status('モデルを準備しています');
    worker = new Worker(new URL('./hand-worker.js?v=110', import.meta.url), { type: 'module' });
    worker.onerror = () => {
      if (id === version) {
        cancel();
        status('読み込みエラー。配布ファイルと接続先を確認してください。');
      }
    };
    worker.onmessage = ({ data }) => {
      if (id !== version) return;
      if (data.done) {
        status('読み取り中　' + data.done + ' / ' + data.total + ' 行');
        return;
      }
      cancel();
      if (data.error) {
        status(data.error);
        return;
      }
      direction = data.result.vertical ? '縦書き · ' : '横書き · ';
      out.value = data.result.text;
      if (!$('#memoHint').hidden) {
        exampleText = out.value;
        checkSample(exampleText);
      }
      inspector.show(data.result);
      count();
      status(
        out.value
          ? '完了 · ' +
              label +
              ' · ' +
              ((performance.now() - started) / 1000).toFixed(1) +
              ' 秒' +
              (data.result.needsReview ? ' · 薄い筆跡を復元しました。原稿と照合してください。' : '')
          : '文字列が見つかりません。原稿を大きく写してください。',
      );
    };
    worker.postMessage({ mode: selected, rgba: pixels.data, w: pixels.width, h: pixels.height }, [
      pixels.data.buffer,
    ]);
  } catch (e) {
    if (id !== version) return;
    cancel();
    status('画像を開けませんでした。JPEG または PNG をお試しください。');
  }
}
$('#clear').onclick = reset;
$('#stop').onclick = () => {
  version++;
  direction = '';
  cancel();
  status('停止しました');
};
$('#zoom').onclick = () => {
  const active = canvas.classList.toggle('zoom');
  $('#zoom').textContent = active ? '全体' : '拡大';
  $('#stage').style.justifyContent = active ? 'start' : 'center';
  $('#stage').style.alignItems = active ? 'start' : 'center';
};
$('#rotate').onclick = () => load(null, { rotate: true });
$('#again').onclick = () => load(null, { again: true });
$('#pick').onclick = () => $('#file').click();
$('#camera').onclick = () => $('#shot').click();
for (const id of ['#file', '#shot'])
  $(id).onchange = (e) => {
    load(e.target.files[0]);
    e.target.value = '';
  };
window.addEventListener('paste', (e) => {
  const items = Array.from(e.clipboardData?.items || []);
  const file =
    e.clipboardData?.files[0] || items.find((i) => i.type.startsWith('image/'))?.getAsFile();
  if (file) {
    e.preventDefault();
    load(file);
  }
});
window.ondragover = (e) => {
  e.preventDefault();
  $('#stage').classList.add('over');
};
window.ondragleave = () => $('#stage').classList.remove('over');
window.ondrop = (e) => {
  e.preventDefault();
  $('#stage').classList.remove('over');
  load(e.dataTransfer.files[0]);
};
$('#copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(out.value);
    status('コピーしました');
  } catch {
    out.select();
    status('Ctrl + C ／ ⌘ + C でコピーしてください');
  }
};
$('#save').onclick = () => {
  const el = document.createElement('a');
  el.href = URL.createObjectURL(new Blob([out.value], { type: 'text/plain;charset=utf-8' }));
  el.download = 'handwriting.txt';
  el.click();
  setTimeout(() => URL.revokeObjectURL(el.href), 1000);
};
$('#paste').onclick = async () => {
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((t) => t.startsWith('image/'));
      if (type) {
        await load(await item.getType(type));
        return;
      }
    }
    status('クリップボードに画像がありません。');
  } catch {
    status('Ctrl + V ／ ⌘ + V または「画像を選ぶ」をお試しください。');
  }
};
const samples = ['vertical', 'horizontal'];
for (const mode of samples) $('#try-' + mode).onclick = () => load(mode, { sample: true });
function showSample() {
  const mode = location.hash.slice(1);
  if (samples.includes(mode)) load(mode, { sample: true });
}
window.addEventListener('hashchange', showSample);
showSample();
