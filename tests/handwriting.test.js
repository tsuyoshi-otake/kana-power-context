import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inkHistory, paperPoint, paintSegment } from '../ocr/ink.js';

test('A4 pen, eraser and clear can be undone, redone and branched', () => {
  const history = inkHistory();
  const line = {
    type: 'pen',
    width: 9,
    points: [
      { x: 9, y: 11 },
      { x: 65, y: 14 },
    ],
  };
  const erase = { type: 'eraser', width: 45, points: [{ x: 42, y: 14 }] };
  history.undo();
  assert.equal(history.canUndo, false);
  assert.equal(history.hasPen, false);
  history.push(line);
  history.push(erase);
  history.push({ type: 'clear' });
  assert.deepEqual(history.paths(), []);
  assert.equal(history.hasPen, false);
  history.undo();
  assert.deepEqual(history.paths(), [line, erase]);
  assert.equal(history.hasPen, true);
  history.undo();
  assert.deepEqual(history.paths(), [line]);
  history.redo();
  history.redo();
  history.redo();
  assert.deepEqual(history.paths(), []);
  history.push(erase);
  assert.equal(history.hasPen, false);
  history.undo();
  assert.equal(history.canRedo, true);
  history.push(line);
  assert.equal(history.canRedo, false);
  assert.deepEqual(history.paths(), [line]);
});

test('zoom and pan preserve the same A4 coordinates', async () => {
  const html = await readFile('index.html', 'utf8');
  const attrs = html.match(/<canvas[^>]+id="ink"[^>]*>/)[0];
  const width = Number(attrs.match(/width="(\d+)"/)[1]);
  const height = Number(attrs.match(/height="(\d+)"/)[1]);
  assert.equal(width * 297, height * 210);
  for (const zoom of [1, 1.5, 2, 3, 4]) {
    const rect = { left: 10 - zoom * 40, top: 60 - zoom * 120, width: 315 * zoom, height: 445.5 * zoom };
    const pt = { clientX: rect.left + rect.width / 4, clientY: rect.top + rect.height / 2 };
    assert.deepEqual(paperPoint(pt, rect, { width, height }), { x: width / 4, y: height / 2 });
  }
});

test('a tap leaves a dot, a line has round caps and erasing removes the ink layer', () => {
  const calls = [];
  const ctx = Object.fromEntries(
    ['beginPath', 'arc', 'fill', 'moveTo', 'lineTo', 'stroke'].map((method) => [
      method,
      (...args) => calls.push([method, ...args]),
    ]),
  );
  const line = {
    type: 'pen',
    width: 8,
    points: [
      { x: 10, y: 12 },
      { x: 25, y: 13 },
    ],
  };
  paintSegment(ctx, line, 0);
  assert.deepEqual(calls, [['beginPath'], ['arc', 10, 12, 4, 0, Math.PI * 2], ['fill']]);
  paintSegment(ctx, { ...line, type: 'eraser' }, 0);
  assert.equal(ctx.globalCompositeOperation, 'destination-out');
  paintSegment(ctx, line, 1);
  assert.equal(ctx.globalCompositeOperation, 'source-over');
  assert.equal(ctx.lineCap, 'round');
  assert.equal(ctx.lineWidth, 8);
  assert.deepEqual(calls.slice(-4), [['beginPath'], ['moveTo', 10, 12], ['lineTo', 25, 13], ['stroke']]);
});
