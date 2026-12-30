import { handwritingMemo } from '../ocr/ink-memo.js?v=2';
import { runHand, handCode } from './guide-hand.js?v=110';
import { recognize } from '../kana.js?v=5';
import { samplePage } from '../ocr/sample.js';
import { formSample } from '../ocr/form-sample.js';
import { drawSample } from '../web/samples.js?v=2';
import { picture } from '../ocr/picture.js';
import { archive } from './archive.js?v=2';
import { assemble } from './files.js?v=110';
import { assembleHand } from './hand-files.js?v=110';

const $ = (id) => document.getElementById(id);
const modes = [...document.querySelectorAll('[data-mode]')];
const initial = modes.find((tab) => tab.dataset.mode === location.hash.slice(1)) ?? modes[0];
let mode = initial.dataset.mode,
  output = 'text',
  result,
  controller,
  source,
  timer;
const hints = {
  single: '手書きも印字も1文字ずつ試せます。JSONで上位5候補を確認できます。',
  context:
    '「富士」と「に登る」を前後に指定して1文字を補正します。JSONのplainが画像のみの第1候補です。',
  hand: 'Recheck 9で縦書き・横書きを自動判定します。見本は1文字ずつの手書きを並べた合成メモです。JSONで文字枠の位置も確認できます。',
  text: '横書きの行を上から順に読み、各文字の位置と候補を返します。',
  form: '罫線で囲まれた表のセルを読み、タブ区切りの本文とCSVを返します。',
  auto: '横書きの文章か罫線付き帳票かを自動判定します。1文字は専用モードで試してください。',
};
function choose(ids, id) {
  for (const key of ids) $(key).setAttribute('aria-pressed', String(id === key));
}
function singleImage() {
  return mode === 'single' || mode === 'context';
}
function sample() {
  if (mode === 'hand') return handwritingMemo(true);
  if (mode === 'form') return formSample();
  if (!singleImage()) return samplePage();
  const canvas = document.createElement('canvas');
  if (mode === 'single' && !$('rough').checked && !$('paper').checked) {
    canvas.width = canvas.height = 144;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 144, 144);
    ctx.fillStyle = 'black';
    ctx.font = 'bold 84px "Noto Sans CJK JP", "Yu Gothic", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText($('script').value === 'hiragana' ? 'が' : 'ガ', 72, 72);
    return canvas;
  }
  canvas.width = canvas.height = 320;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, 320, 320);
  const glyph = $('script').value === 'katakana' ? 'シ' : $('rough').checked ? 'rough' : 'あ';
  drawSample(ctx, mode === 'single' ? glyph : '山');
  return canvas;
}
function display() {
  $('csv').hidden = result?.kind !== 'form';
  if (output === 'csv' && $('csv').hidden) output = 'text';
  choose(['text', 'json', 'csv'], output);
  $('copyResult').disabled = !result;
  $('result').className =
    output === 'text' && result?.kind === 'single'
      ? 'glyph'
      : output === 'text' && result?.kind !== 'form'
        ? 'simple'
        : '';
  $('result').textContent = result
    ? output === 'json'
      ? JSON.stringify(result, null, 2)
      : result[output]
    : '';
  $('result').scrollTo(0, 0);
}
async function run() {
  controller?.abort();
  const task = (controller = new AbortController());
  const { signal } = task;
  result = null;
  display();
  $('state').className = '';
  $('state').textContent = '認識中…';
  $('reset').hidden = !source;
  $('image').replaceChildren();
  $('hint').textContent =
    mode === 'single' && ($('rough').checked || $('paper').checked)
      ? '手書き向けの処理を使います。この設定では印字の照合を行いません。'
      : hints[mode];
  try {
    const image = source ? await picture(source, singleImage() || mode === 'hand') : await sample();
    if (signal.aborted) return;
    image.setAttribute('aria-label', source ? '選択した画像' : '認識する見本');
    $('image').replaceChildren(image);
    const onProgress = (done, total) => {
      if (!signal.aborted) $('state').textContent = '認識中 ' + done + ' / ' + total;
    };
    let data;
    if (mode === 'hand') {
      data = await runHand(image, signal, onProgress);
    } else if (mode === 'single') {
      const { recognize: readSingle } = await import('./print/kana.js');
      signal.throwIfAborted();
      data = await readSingle(image, { ...options(), signal });
    } else {
      data = await recognize(image, { ...options(), signal, onProgress });
    }
    if (signal.aborted) return;
    result = data;
    display();
    const info =
      data.kind === 'text'
        ? data.lines.length + '行'
        : data.kind === 'single'
          ? data.candidates.length + '候補'
          : data.blocks.filter((b) => b.kind === 'table').length + '表';
    $('state').textContent = '認識完了 · ' + info;
  } catch (error) {
    if (signal.aborted) return;
    $('state').textContent = error.message;
    $('state').className = 'error';
  }
}

function options() {
  const opts =
    mode === 'context'
      ? { mode: 'single', left: '富士', right: 'に登る' }
      : mode === 'auto'
        ? {}
        : { mode };
  if (mode === 'single') {
    if ($('script').value !== 'all') opts.script = $('script').value;
    if ($('paper').checked) opts.paper = true;
  }
  if (mode !== 'form' && $('rough').checked) opts.rough = true;
  return opts;
}
for (const key of ['rough', 'paper', 'script']) {
  $(key).onchange = () => {
    if (key === 'rough' && $('rough').checked) $('paper').checked = false;
    if (key === 'paper' && $('paper').checked) $('rough').checked = false;
    renderCode();
    run();
  };
}

for (const button of modes)
  button.onclick = () => {
    mode = button.dataset.mode;
    history.replaceState(null, '', '#' + mode);
    for (const tab of modes) tab.setAttribute('aria-pressed', String(tab === button));
    renderCode();
    run();
  };
$('open').onclick = () => $('file').click();
$('file').onchange = ({ target }) => {
  if (!target.files[0]) return;
  source = target.files[0];
  target.value = '';
  run();
};
$('reset').onclick = () => {
  source = null;
  run();
};
for (const key of ['text', 'json', 'csv'])
  $(key).onclick = () => {
    output = key;
    display();
  };

function renderCode() {
  const hand = mode === 'hand';
  const folder = hand ? 'kana-power-hand' : mode === 'single' ? 'kana-single' : 'kana-ocr';
  $('inputType').textContent = hand
    ? 'JavaScript例はCanvasの画素を読みます。HTML例は画像ファイルを読み込み、Workerで処理します。'
    : '画像ファイルか描画済みのCanvasを渡します。';
  for (const id of ['downloadSingle', 'downloadHand', 'download']) {
    $(id).classList.toggle(
      'primary',
      id === (hand ? 'downloadHand' : mode === 'single' ? 'downloadSingle' : 'download'),
    );
  }
  $('packageName').textContent = hand
    ? '手書き原稿版SDK'
    : mode === 'single'
      ? '1文字専用・印字対応版'
      : 'フル版SDK';
  $('directory').textContent = folder;
  $('tryPath').textContent = '/' + folder + (hand ? '/index.html' : '/example.html');
  $('roughLabel').hidden = hand || mode === 'form';
  $('paperLabel').hidden = $('scriptLabel').hidden = mode !== 'single';
  const entries = Object.entries(options()).map(
    ([name, value]) => name + ': ' + (typeof value === 'string' ? "'" + value + "'" : value),
  );
  const args = entries.length ? ', { ' + entries.join(', ') + ' }' : '';
  const detail = {
    single: 'console.log(result.candidates);',
    context: 'console.log(result.plain, result.candidates);',
    text: 'console.log(result.lines);',
    form: 'console.log(result.csv);',
    auto: 'console.log(result.kind);',
  }[mode];
  const js = "import { recognize } from './" + folder + "/kana.js';";
  const call = 'const result = await recognize(file' + args + ');';
  const html = $('html').getAttribute('aria-pressed') === 'true';
  const snippet = hand
    ? handCode(html)
    : html
      ? [
          '<!doctype html>',
          '<meta charset="utf-8">',
          '<input id="file" type="file" accept="image/png,image/jpeg,image/webp">',
          '<pre id="out"></pre>',
          '<script type="module">',
          '  ' + js,
          "  const out = document.querySelector('#out');",
          "  document.querySelector('#file').onchange = async ({ target }) => {",
          '    const file = target.files[0];',
          '    if (!file) return;',
          '    target.disabled = true;',
          "    out.textContent = '認識中…';",
          '    try {',
          '      ' + call,
          '      out.textContent = result.text;',
          '      ' + detail,
          '    } catch (error) {',
          '      out.textContent = error.message;',
          '    } finally {',
          '      target.disabled = false;',
          '    }',
          '  };',
          '</script>',
        ].join('\n')
      : [
          js,
          '',
          '// file は画像ファイルまたは Canvas',
          call,
          'console.log(result.text);',
          detail,
        ].join('\n');
  const pre = $('snippet');
  pre.replaceChildren();
  for (const token of snippet.split(
    /(\/\/[^\n]*|'[^'\n]*'|"[^"\n]*"|\b(?:import|from|const|await|async|if|try|catch|finally|return)\b)/g,
  )) {
    const span = document.createElement('span');
    span.textContent = token;
    span.className = token.startsWith('//')
      ? 'note'
      : /^['"]/.test(token)
        ? 'str'
        : /^[a-z]+$/.test(token)
          ? 'key'
          : '';
    pre.append(span);
  }
  pre.scrollTo(0, 0);
}
for (const key of ['js', 'html'])
  $(key).onclick = () => {
    choose(['js', 'html'], key);
    renderCode();
  };
for (const [button, id] of [
  ['copyCode', 'snippet'],
  ['copyResult', 'result'],
  ['copyCommand', 'command'],
]) {
  $(button).onclick = async () => {
    try {
      await navigator.clipboard.writeText($(id).textContent);
      $('message').textContent = 'コピーしました';
    } catch {
      const selection = getSelection();
      selection.selectAllChildren($(id));
      $('message').textContent = '選択した内容をコピーしてください';
    }
    clearTimeout(timer);
    $('message').hidden = false;
    timer = setTimeout(() => ($('message').hidden = true), 2300);
  };
}
$('download').onclick = () => download('kana-ocr.zip', assemble);
$('downloadHand').onclick = () => download('kana-power-hand.zip', assembleHand);
async function download(name, build) {
  const status = $('zipState');
  $('downloadHand').disabled = $('download').disabled = true;
  status.className = '';
  status.textContent = 'ファイルを確認中…';
  try {
    const entries = await build(async (path) => {
      const response = await fetch(new URL('../' + path, import.meta.url), { cache: 'no-cache' });
      if (!response.ok) throw new Error(path + ' を取得できませんでした。');
      return new Uint8Array(await response.arrayBuffer());
    });
    const file = await archive(entries);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    status.textContent =
      link.download +
      ' · ' +
      (file.size / 1000000).toFixed(2) +
      ' MB · ' +
      entries.length +
      'ファイル';
  } catch (e) {
    status.textContent = e.message;
    status.className = 'error';
  } finally {
    $('downloadHand').disabled = $('download').disabled = false;
  }
}
for (const tab of modes) tab.setAttribute('aria-pressed', String(tab === initial));
renderCode();
run();
