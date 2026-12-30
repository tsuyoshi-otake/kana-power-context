import { recognize } from '../unified/kana.js';
import { preview, picture } from './preview.js';
import { formSample } from './form-sample.js';
import { handwritingMemo } from './ink-memo.js';
import { samplePage } from './sample.js';
import { editor } from './editor.js?v=5';
import { handwriting } from './handwriting.js';

const $ = (id) => document.getElementById(id);
const memoLabel = '実筆の合成メモ';
const modes = {
  auto: '原稿の種類を自動判定します。読み方が違うときは「読み方」を切り替えて再認識してください。',
  hand: '手書き原稿は、縦書きと横書きを自動判別して文脈も読み取ります。',
  text: 'A4横書きの調整は、この原稿を再認識するときに反映します。',
  form: '表の外枠と罫線を含めて撮影してください。認識後に各項目を編集してCSVに保存できます。',
};
let job,
  original,
  name,
  timer,
  generation = 0,
  preferred = 'auto';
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
  $('run').disabled = $('applySettings').disabled = value || !original;
  $('output').setAttribute('aria-busy', String(value));
}
function status(text, error = false) {
  $('state').textContent = text;
  $('state').classList.toggle('error', error);
}
function syncOptions() {
  const mode = $('format').value;
  document.querySelector('.settings').hidden = mode !== 'text' && mode !== 'auto';
  $('modeHint').textContent = modes[mode];
}
$('format').onchange = () => {
  preferred = $('format').value;
  syncOptions();
};
function present(page, mode) {
  const hand = page.engine === 'hand';
  const form = page.kind === 'form';
  const route = hand
    ? '手書き・' + (page.vertical ? '縦書き' : '横書き')
    : form
      ? '帳票'
      : 'A4横書き';
  $('engine').hidden = false;
  $('engine').textContent = (mode === 'auto' ? '自動判定 · ' : '') + route;
  $('resultHint').textContent = hand
    ? 'Recheck 9 で行と文字を照合しました。'
    : form
      ? '金額・番号は原稿と照合してください。'
      : '読み方を選び直して再認識できます。';
  $('reviewNote').hidden = !page.needsReview && !page.reviewFailed;
  $('reviewNote').textContent = [
    page.needsReview && '薄い筆跡を補いました。',
    page.reviewFailed && '候補の再判定を完了できなかったため、最初の認識結果を表示しています。',
  ].filter(Boolean).join('') + '原稿と照らして確認してください。';
  if (form) {
    output.forms(page.parts ?? page.blocks);
    return;
  }
  // The API returns boxes in the source raster even when the hand reader
  // downsamples the page internally. Keep the unmodified character scores.
  const lines = page.lines.map((line) =>
    line.characters.map((c) => ({
      ...c.box,
      plain: c.plain || c.text,
      suggestion: c.suggestion,
      choices: [...new Set([c.text, ...(c.candidates ?? [])])],
    })),
  );
  if (!lines.some((row) => row.length))
    throw new Error('文字を見つけられませんでした。読み方を変えるか、文字のある範囲を切り抜いてください。');
  output.set(lines, !hand);
  if (!$('memoHint').hidden && $('restore').hidden) {
    const feedback = $('sampleFeedback');
    // The reference is for feedback only. It is never sent to the recognizer.
    const expected = $('memoText').textContent.split('\n');
    const actual = page.text.split('\n');
    const mismatch = [];
    for (let i = 0; i < Math.max(expected.length, actual.length); i++)
      if (expected[i] !== actual[i]) mismatch.push(i + 1);
    feedback.textContent = mismatch.length
      ? '認識時に正解と違ったのは' + mismatch.join('・') + '行目です。'
      : '認識時の本文は見本の正解と一致しました。';
    feedback.hidden = false;
  }
}
async function run() {
  job?.abort();
  job = new AbortController();
  const { signal } = job;
  const mode = $('format').value;
  output.set([]);
  $('engine').hidden = $('reviewNote').hidden = $('sampleFeedback').hidden = true;
  $('engine').textContent = $('sampleFeedback').textContent = $('resultHint').textContent = '';
  busy(true);
  status(mode === 'auto' ? '原稿の種類を判定中' : '原稿を解析中');
  $('progress').removeAttribute('value');
  const start = performance.now();
  try {
    const result = await recognize($('photo'), {
      mode,
      signal,
      threshold: Number($('threshold').value),
      spacing: Number($('spacing').value),
      deskew: $('deskew').checked,
      rough: $('rough').checked,
      // Keep both the plain and the decoded candidates for the instant toggle.
      context: true,
      onProgress(n, total) {
        if (signal.aborted || !total) return;
        $('progress').max = total;
        $('progress').value = n;
        status(n >= total ? '候補を整理中' : '認識中 ' + Math.floor((n / total) * 100) + '%');
      },
    });
    if (signal.aborted) return;
    present(result, mode);
    status('認識完了 · ' + ((performance.now() - start) / 1000).toFixed(1) + ' 秒');
  } catch (error) {
    if (signal.aborted) return;
    output.set([]);
    status(error.message || '認識に失敗しました。読み方を変更して再認識してください。', true);
  } finally {
    if (!signal.aborted) busy(false);
  }
}
$('cancel').onclick = () => {
  job?.abort();
  busy(false);
  output.set([]);
  status('中止しました');
};
function retry(mode) {
  if (!original || !output.canReplace()) return;
  generation++;
  $('format').value = mode;
  syncOptions();
  run();
}
$('run').onclick = () => retry($('format').value);
$('applySettings').onclick = () => retry('text');

function start(canvas, label, mode, sample = '') {
  $('format').value = mode;
  syncOptions();
  name = label;
  for (const button of document.querySelectorAll('.sample-bar button'))
    button.setAttribute('aria-pressed', String(button.id === sample));
  $('memoHint').hidden = label !== memoLabel;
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
  preferred = 'auto';
}

async function showMemo(vertical, mode = 'hand') {
  const id = ++generation;
  try {
    const canvas = await handwritingMemo(vertical);
    if (id !== generation || !output.canReplace()) return;
    sampleSettings();
    start(canvas, memoLabel, mode, vertical ? 'verticalSample' : 'memoSample');
  } catch {
    if (id === generation) {
      notify('メモを読み込めません。もう一度、見本を選んでください。');
      if (!original) example();
    }
  }
}
$('memoSample').onclick = () => showMemo(false);
$('verticalSample').onclick = () => showMemo(true);
function example(mode = 'text') {
  if (!output.canReplace()) return;
  generation++;
  sampleSettings();
  start(samplePage(), '見本・A4', mode, 'sample');
}
$('sample').onclick = () => example();
function showFormSample() {
  if (!output.canReplace()) return;
  generation++;
  sampleSettings();
  start(formSample(), '見本・帳票', 'form', 'formSample');
}
$('formSample').onclick = showFormSample;
function showPrintSample() {
  if (!output.canReplace()) return;
  generation++;
  sampleSettings();
  const canvas = document.createElement('canvas');
  canvas.width = 780;
  canvas.height = 620;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#172729';
  ctx.font = '46px "Noto Serif CJK JP", "Yu Mincho", "Hiragino Mincho ProN", serif';
  const rows = [
    '図書館からのお知らせ',
    '来月は館内の点検のため',
    '毎週月曜日に休館します。',
    '本の返却には入口横の',
    'ポストをご利用ください。',
  ];
  rows.forEach((line, i) => ctx.fillText(line, 95, 112 + 98 * i));
  start(canvas, '見本・印刷', 'auto', 'printSample');
}
$('printSample').onclick = showPrintSample;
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
    start(canvas, '入力画像', preferred);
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
    preferred = 'auto';
    start(canvas, '手書き・A4', 'text');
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
function openExample() {
  switch (location.hash) {
    case '#write': return openPad();
    case '#form': return showFormSample();
    case '#memo': return showMemo(false, 'text');
    case '#horizontal': return showMemo(false);
    case '#vertical': return showMemo(true);
    case '#letter': return example();
    case '#print': return showPrintSample();
    default: if (!original) example('auto');
  }
}
openExample();
window.addEventListener('hashchange', openExample);
