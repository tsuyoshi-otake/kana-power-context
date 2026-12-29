import { recognize } from './job.js?v=9';
import { preview, picture } from './preview.js';
import { formSample } from './form-sample.js';
import { handwritingMemo } from './ink-memo.js';
import { samplePage } from './sample.js';
import { editor } from './editor.js?v=4';
import { handwriting } from './handwriting.js';

const $ = (id) => document.getElementById(id);
const memoLabel = '実筆の合成メモ';
let stop = () => {},
  original,
  name,
  timer,
  generation = 0;
const view = preview(
  (box) => output.pick(box),
  (canvas) => transform(canvas),
  notify,
);
const output = editor(view, notify);
function notify(text) {
  $('message').textContent = text;
  $('message').hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => ($('message').hidden = true), 3600);
}
function busy(value) {
  $('cancel').hidden = $('progress').hidden = !value;
  $('run').disabled = value;
  $('output').setAttribute('aria-busy', String(value));
}
function status(text, error = false) {
  $('state').textContent = text;
  $('state').classList.toggle('error', error);
}
function run() {
  stop();
  output.set([]);
  busy(true);
  status('行と文字を検出中');
  $('progress').removeAttribute('value');
  const start = performance.now();
  const options = {
    mode:
      ['見本・A4', '手書き・A4', memoLabel].includes(name) && $('format').value === 'auto'
        ? 'text'
        : $('format').value,
    threshold: Number($('threshold').value),
    spacing: Number($('spacing').value),
    deskew: $('deskew').checked,
    rough: $('rough').checked,
  };
  stop = recognize(view.image(), options, {
    grid(boxes) {
      view.setBoxes(boxes);
      $('progress').max = boxes.length;
      $('progress').value = 0;
      status('表の各項目を認識中');
    },
    forms(blocks) {
      busy(false);
      output.forms(blocks);
      status('認識完了 · ' + ((performance.now() - start) / 1000).toFixed(1) + ' 秒');
    },
    layout(boxes, angle, count) {
      view.setBoxes(boxes.flat());
      $('counts').textContent = boxes.length + '行・' + count + '文字';
      $('progress').max = count;
      $('progress').value = 0;
      status('モデルを準備中');
    },
    progress(n, total) {
      $('progress').value = n;
      status('認識中 ' + Math.floor((n / total) * 100) + '%');
    },
    partial(lines) {
      output.preview(lines);
    },
    finish(lines) {
      busy(false);
      output.set(lines);
      status('認識完了 · ' + ((performance.now() - start) / 1000).toFixed(1) + ' 秒');
    },
    error(message) {
      busy(false);
      output.set([]);
      status(message, true);
    },
  });
}
$('cancel').onclick = () => {
  stop();
  busy(false);
  output.set([]);
  status('中止しました');
};
$('run').onclick = () => {
  if (output.canReplace()) run();
};
function syncOptions() {
  $('rough').disabled = $('format').value === 'form';
}
$('format').onchange = syncOptions;
function start(canvas, label) {
  if (label !== '入力画像') $('format').value = 'auto';
  syncOptions();
  name = label;
  for (const [id, source] of [
    ['sample', '見本・A4'],
    ['memoSample', memoLabel],
    ['formSample', '見本・帳票'],
  ])
    $(id).setAttribute('aria-pressed', String(source === name));
  $('memoHint').hidden = name !== memoLabel;
  $('memoHint').open = false;
  original = canvas;
  $('source').textContent = name;
  $('restore').hidden = true;
  view.set(canvas);
  run();
}
function sampleSettings() {
  $('threshold').value = '25';
  $('spacing').value = '1';
  $('rough').checked = false;
  $('context').checked = $('deskew').checked = true;
}

async function showMemo() {
  const id = ++generation;
  try {
    const canvas = await handwritingMemo();
    if (id !== generation || !output.canReplace()) return;
    sampleSettings();
    start(canvas, memoLabel);
  } catch {
    if (id === generation) {
      notify('メモを読み込めません。もう一度「実筆メモ」を押してください。');
      if (!original) example();
    }
  }
}
$('memoSample').onclick = showMemo;
function example() {
  if (!output.canReplace()) return;
  generation++;
  sampleSettings();
  start(samplePage(), '見本・A4');
}
$('sample').onclick = example;
function showFormSample() {
  if (!output.canReplace()) return;
  generation++;
  start(formSample(), '見本・帳票');
}
$('formSample').onclick = showFormSample;
function transform(canvas) {
  if (!output.canReplace()) return;
  generation++;
  $('restore').hidden = canvas === original;
  $('source').textContent = name;
  view.set(canvas);
  run();
}
$('negative').onclick = () => transform(view.negative());
$('rotate').onclick = () => transform(view.rotate());
$('restore').onclick = () => transform(original);
async function load(blob) {
  if (!blob || $('notebook').open) return;
  const id = ++generation;
  try {
    const canvas = await picture(blob);
    if (id !== generation || !output.canReplace()) return;
    start(canvas, '入力画像');
  } catch {
    if (id === generation) notify('画像を読み込めません。JPEGやPNGを選んでください。');
  }
}
for (const [button, input] of [
  ['open', 'file'],
  ['snap', 'camera'],
]) {
  $(button).onclick = () => $(input).click();
  $(input).onchange = () => {
    load($(input).files[0]);
    $(input).value = '';
  };
}
document.addEventListener('paste', (event) => {
  if ($('notebook').open) return;
  const image = Array.from(event.clipboardData.files).find((b) => b.type.startsWith('image/'));
  if (image) {
    event.preventDefault();
    load(image);
  }
});
$('paste').onclick = async () => {
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((t) => t.startsWith('image/'));
      if (type) {
        load(await item.getType(type));
        return;
      }
    }
    notify('クリップボードに画像がありません。');
  } catch {
    notify('画像をコピーして Ctrl+V または ⌘+V で貼り付けてください。');
  }
};
document.addEventListener('dragover', (event) => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  if ($('notebook').open) return;
  $('drop').classList.add('dragging');
});
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) $('drop').classList.remove('dragging');
});
document.addEventListener('drop', (event) => {
  $('drop').classList.remove('dragging');
  if (!event.dataTransfer.files.length) return;
  event.preventDefault();
  load(event.dataTransfer.files[0]);
});
const write = handwriting(
  output.canReplace,
  (canvas) => {
    generation++;
    $('rough').checked = $('inkRough').checked;
    start(canvas, '手書き・A4');
    if (matchMedia('(max-width: 830px)').matches)
      document.querySelector('.result').scrollIntoView({ block: 'start' });
  },
  () => {
    if (location.hash === '#write')
      history.replaceState(null, '', location.pathname + location.search);
    if (!original) example();
  },
);
function openPad() {
  generation++;
  $('inkRough').checked = $('rough').checked;
  write();
}
$('handwrite').onclick = $('resume').onclick = openPad;
if (location.hash === '#write') openPad();
else if (location.hash === '#form') showFormSample();
else if (location.hash === '#memo') showMemo();
else example();
window.addEventListener('hashchange', () => {
  if (location.hash === '#write') openPad();
  else if (location.hash === '#form') showFormSample();
  else if (location.hash === '#memo') showMemo();
});
