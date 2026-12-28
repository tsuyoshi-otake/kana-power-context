import { inkHistory, paintSegment, paperPoint } from './ink.js';

const $ = (id) => document.getElementById(id);
const levels = [1, 1.5, 2, 3, 4];

export function handwriting(canReplace, onRead, onClose) {
  const dialog = $('notebook'),
    ink = $('ink'),
    view = $('paperView');
  const ctx = ink.getContext('2d'),
    history = inkHistory();
  const hint = $('writeHint').textContent;
  let tool = 'pen',
    active = null,
    level = 0;

  function fit() {
    if (!dialog.open) return;
    const pad = parseFloat(getComputedStyle(view).padding) * 2;
    const scale =
      levels[level] *
      Math.min((view.clientWidth - pad) / ink.width, (view.clientHeight - pad) / ink.height);
    ink.style.width = ink.width * scale + 'px';
    ink.style.height = ink.height * scale + 'px';
    $('zoomFit').textContent = level ? levels[level] * 100 + '%' : '全体';
    $('zoomOut').disabled = $('pan').disabled = level === 0;
    $('zoomIn').disabled = level === levels.length - 1;
    if (!level && tool === 'pan') select('pen');
  }
  function zoom(next) {
    if (active) return;
    const x = (view.scrollLeft + view.clientWidth / 2) / view.scrollWidth;
    const y = (view.scrollTop + view.clientHeight / 2) / view.scrollHeight;
    const startAtTop = $('readInk').disabled && !view.scrollTop && !view.scrollLeft;
    level = next;
    fit();
    view.scrollLeft = startAtTop ? 0 : x * view.scrollWidth - view.clientWidth / 2;
    view.scrollTop = startAtTop ? 0 : y * view.scrollHeight - view.clientHeight / 2;
  }
  new ResizeObserver(fit).observe(view);
  $('zoomIn').onclick = () => zoom(level + 1);
  $('zoomOut').onclick = () => zoom(level - 1);
  $('zoomFit').onclick = () => zoom(0);
  $('guides').onchange = () => ink.classList.toggle('ruled', $('guides').checked);

  function select(next) {
    tool = next;
    for (const mode of ['pen', 'eraser', 'pan'])
      $(mode).setAttribute('aria-pressed', String(tool === mode));
    ink.classList.toggle('pan', tool === 'pan');
    $('nib').disabled = tool === 'pan';
    $('writeHint').textContent =
      tool === 'pan'
        ? '用紙をドラッグして移動できます。書くときは「ペン」に戻してください。'
        : tool === 'eraser'
          ? '消したいところをなぞってください。'
          : hint;
  }
  for (const mode of ['pen', 'eraser', 'pan']) $(mode).onclick = () => select(mode);

  function controls(blank = !history.hasPen) {
    $('undo').disabled = !history.canUndo;
    $('redo').disabled = !history.canRedo;
    $('clearInk').disabled = $('readInk').disabled = blank;
    $('writeLabel').textContent = blank ? '手書き' : '書き足す';
    $('resume').hidden = blank;
    if (!blank && tool === 'pen') $('writeHint').textContent = hint;
  }
  function replay() {
    ctx.clearRect(0, 0, ink.width, ink.height);
    for (const path of history.paths()) {
      for (let i = 0; i < path.points.length; i++) paintSegment(ctx, path, i);
    }
    controls();
  }
  for (const action of ['undo', 'redo']) {
    $(action).onclick = () => {
      if (active) return;
      history[action]();
      replay();
    };
  }
  $('clearInk').onclick = () => {
    if (active) return;
    history.push({ type: 'clear' });
    select('pen');
    replay();
    zoom(0);
  };
  document.addEventListener('keydown', (e) => {
    if (!dialog.open || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    e.preventDefault();
    $(key === 'y' || e.shiftKey ? 'redo' : 'undo').click();
  });

  function extend(event, rect) {
    const path = active.path;
    const point = paperPoint(event, rect, ink);
    const last = path.points.at(-1);
    if (last && point.x === last.x && point.y === last.y) return;
    path.points.push(point);
    paintSegment(ctx, path, path.points.length - 1);
  }
  ink.onpointerdown = (e) => {
    const tipEraser = e.pointerType === 'pen' && e.button === 5;
    if (active || !e.isPrimary || (e.button !== 0 && !tipEraser)) return;
    e.preventDefault();
    ink.setPointerCapture(e.pointerId);
    const type = tipEraser ? 'eraser' : tool;
    active = { id: e.pointerId, x: e.clientX + view.scrollLeft, y: e.clientY + view.scrollTop };
    if (type === 'pan') return;
    const width = Number($('nib').value) * (type === 'eraser' ? 5 : 1);
    active.path = { type, width, points: [] };
    extend(e, ink.getBoundingClientRect());
  };
  ink.onpointermove = (e) => {
    if (active?.id !== e.pointerId) return;
    if (!active.path) {
      view.scrollLeft = active.x - e.clientX;
      view.scrollTop = active.y - e.clientY;
      return;
    }
    const rect = ink.getBoundingClientRect();
    const events = e.getCoalescedEvents?.();
    for (const point of events?.length ? events : [e]) extend(point, rect);
  };
  function finish(e) {
    if (!active || (e && active.id !== e.pointerId)) return;
    if (active.path) {
      if (e?.type === 'pointerup') extend(e, ink.getBoundingClientRect());
      history.push(active.path);
      controls();
    }
    active = null;
  }
  ink.onpointerup = ink.onpointercancel = ink.onlostpointercapture = finish;
  ink.oncontextmenu = (e) => e.preventDefault();

  $('readInk').onclick = () => {
    if (active) return;
    // Erasing by hand can leave the entire canvas transparent.
    const pixels = ctx.getImageData(0, 0, ink.width, ink.height).data;
    if (!new Uint32Array(pixels.buffer).some(Boolean)) {
      select('pen');
      $('writeHint').textContent = '用紙が白紙です。文字を書いてから認識してください。';
      controls(true);
      return;
    }
    if (!canReplace()) return;
    // Keep the OCR source immutable while the user edits the next draft.
    const page = document.createElement('canvas');
    page.width = ink.width;
    page.height = ink.height;
    const out = page.getContext('2d');
    out.fillStyle = 'white';
    out.fillRect(0, 0, page.width, page.height);
    out.drawImage(ink, 0, 0);
    dialog.close();
    onRead(page);
  };
  $('closePad').onclick = () => dialog.close();
  dialog.onclose = () => {
    finish();
    onClose();
  };
  return () => {
    if (dialog.open) return;
    select('pen');
    dialog.showModal();
    fit();
  };
}
