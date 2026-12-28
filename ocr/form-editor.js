import { alignRows, checkAmounts, exportText } from './amounts.js';

const $ = (id) => document.getElementById(id);
export function formEditor(view, changed) {
  let selected = null,
    blocks = [],
    inputs = new Map();
  const content = $('formContent');
  function showSource({ x, y, width, height }) {
    const crop = $('cellCrop');
    crop.width = width + 4;
    crop.height = height + 4;
    crop
      .getContext('2d')
      .drawImage($('photo'), x - 2, y - 2, crop.width, crop.height, 0, 0, crop.width, crop.height);
  }
  function summary() {
    const tables = blocks.filter((b) => b.kind === 'table').length;
    const checks = checkAmounts(blocks);
    const failed = checks.filter((v) => !v.ok);
    $('counts').textContent = tables + '表・' + inputs.size + '項目';
    $('arithmetic').hidden = !checks.length;
    $('arithmetic').classList.toggle('mismatch', !!failed.length);
    $('arithmetic').textContent = !checks.length
      ? ''
      : failed.length
        ? '金額を要確認　' +
          failed
            .map(
              (v) =>
                v.name +
                (v.expected === null
                  ? '（読取不可）'
                  : '（計算値 ' + v.expected.toLocaleString('ja-JP') + '円）'),
            )
            .join('、')
        : '金額の計算が一致　' + checks.map((v) => v.name).join('・');
    const review = Array.from(inputs.values()).filter((x) => x.classList.contains('uncertain'));
    $('review').disabled = !review.length;
    $('review').textContent = '要確認 ' + review.length + '件';
    $('review').onclick = () => {
      const i = review.indexOf(selected);
      const next = review[(i + 1) % review.length];
      if (next) pick(next.cell.box);
    };
    changed(exportText(blocks));
  }
  function pick(box) {
    const input = inputs.get(box);
    if (!input) return;
    input.focus({ preventScroll: true });
    input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    input.select();
  }
  function display(doc) {
    selected = null;
    blocks = doc;
    inputs = new Map();
    content.replaceChildren();
    $('formResult').hidden = $('csv').hidden = !blocks.length;
    $('output').hidden =
      document.querySelector('.check').hidden =
      $('context').parentElement.hidden =
        !!blocks.length;
    if (!blocks.length) {
      $('cellCrop').width = 0;
      return;
    }
    let n = 0,
      field = 0;
    for (const block of blocks) {
      const table = block.kind === 'table';
      if (table) {
        const title = document.createElement('h3');
        title.textContent = '表 ' + ++n;
        content.append(title);
      }
      const wrapper = document.createElement('div');
      wrapper.className = 'table-scroll';
      const grid = document.createElement('table');
      grid.className = table ? 'data-table' : 'form-line';
      for (const row of alignRows(block)) {
        const tr = grid.insertRow();
        for (const { cell, span } of row) {
          const td = tr.insertCell();
          td.colSpan = span;
          if (!cell) continue;
          const input = document.createElement('input');
          input.type = 'text';
          input.autocomplete = 'off';
          input.spellcheck = false;
          input.value = cell.text;
          if (cell.manual) input.placeholder = '印影';
          input.cell = cell;
          const size = Array.from(cell.text).reduce(
            (n, ch) => n + (/[\u0020-\u007e¥]/.test(ch) ? 0.57 : 1),
            0,
          );
          input.style.minWidth = Math.max(3.3, Math.min(21, size + 1.6)) + 'em';
          input.classList.toggle('uncertain', cell.manual || (!!cell.text && cell.confidence < 0.64));
          input.setAttribute('aria-label', '読み取り項目 ' + ++field);
          if (cell.field) td.className = 'field-name';
          input.onfocus = () => {
            selected = input;
            view.select(cell.box);
            showSource(cell.box);
          };
          input.oninput = () => {
            cell.text = input.value;
            input.classList.remove('uncertain');
            summary();
          };
          inputs.set(cell.box, input);
          td.append(input);
        }
      }
      wrapper.append(grid);
      content.append(wrapper);
    }
    view.setBoxes([...inputs.keys()]);
    const first = content.querySelector('.uncertain') || content.querySelector('input');
    if (first) {
      view.select(first.cell.box);
      showSource(first.cell.box);
    }
    content.scrollTop = 0;
    summary();
  }
  return { display, pick, active: () => !!blocks.length, csv: () => exportText(blocks, true) };
}
