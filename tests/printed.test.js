import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPrinted } from '../ocr/printed.js';

const width = 110,
  height = 36;
const full = { x: 0, y: 0, width, height };

test('printed OCR ignores empty boxes, outside ink and isolated noise', () => {
  const read = createPrinted(() => assert.fail('unexpected inference'), []);
  const ink = new Uint8Array(width * height);
  ink[width * 10 + 5] = 255;
  ink.fill(255, width * 20, width * 23);
  for (const box of [
    { ...full, height: 16 },
    { ...full, x: width + 5 },
    { ...full, y: -100 },
  ]) {
    assert.deepEqual(read(ink, width, height, box), { text: '', confidence: 0 });
  }
});

test('without a local font, the cell goes through the existing reader', () => {
  const ink = new Uint8Array(width * height);
  for (const left of [3, 36, 77]) {
    for (let y = 5; y <= 29; y++)
      for (let x = left; x <= left + 23; x++) {
        if (y === 5 || y === 29 || x === left || x === left + 23) ink[y * width + x] = 255;
      }
  }
  const original = ink.slice();
  const read = createPrinted((page, boxes) => {
    assert.equal(boxes.length, 2);
    assert.equal(page.lines[0], boxes);
    return [
      { plain: '口', choices: ['日'] },
      { plain: '口', choices: [] },
    ];
  }, []);
  const result = read(ink, width, height, { x: -4.7, y: -1, width: 74, height: 39 });
  assert.equal(result.text, '日口');
  assert.ok(result.confidence > 0 && result.confidence < 0.5);
  assert.deepEqual(ink, original);
});

// Tiny synthetic glyphs keep these tests independent of the operating system's fonts.
// Run both the full-label matcher and the per-character segmenter on translated ink.
test('a browser canvas supplies headings and mixed script glyphs locally', () => {
  const previous = globalThis.OffscreenCanvas;
  class Canvas {
    constructor(w, h) {
      this.width = w;
      this.height = h;
      this.data = new Uint8ClampedArray(w * h * 4);
    }
    getContext() {
      return this;
    }
    clearRect() {
      this.data.fill(0);
    }
    fillText(text, x) {
      if (!['日', '山', 'A', '注文書'].includes(text)) return;
      if (this.textAlign === 'center') x -= 11;
      const length = text.length * 23;
      for (let i = 0; i < length; i++)
        for (let j = 0; j < 23; j++) {
          const on =
            text === 'A'
              ? j === 11 || Math.abs(i - 11) === Math.floor(j / 2)
              : i % 23 === 0 || i % 23 === 20 || j === 22 || (text === '山' ? i === 10 : j === 0);
          if (on && i % 23 <= 20) this.data[4 * ((j + 4) * this.width + x + i) + 3] = 255;
        }
    }
    getImageData() {
      return { data: this.data.slice() };
    }
  }
  try {
    globalThis.OffscreenCanvas = Canvas;
    const read = createPrinted(null, ['山']);
    const c = new Canvas(width, height);
    const sample = () =>
      read(
        c.data.filter((_, i) => i % 4 === 3),
        width,
        height,
        full,
      );
    c.fillText('注文書', 19);
    const label = sample();
    assert.equal(label.text, '注文書');
    assert.equal(label.field, true);
    assert.ok(label.confidence > 0.95);
    const row = c.data.filter((_, i) => i % 4 === 3);
    const wrapped = new Uint8Array(width * 60);
    for (let y = 4; y < 27; y++) {
      const start = y * width + 19;
      wrapped.set(row.subarray(start, start + 44), y * width);
      wrapped.set(row.subarray(start + 46, start + 67), (y + 24) * width + 10);
    }
    assert.equal(read(wrapped, width, 60, { ...full, height: 60 }).text, '注文書');
    c.clearRect();
    c.fillText('山', 7);
    c.fillText('A', 31);
    const mixed = sample();
    assert.equal(mixed.text, '山A');
    assert.ok(mixed.confidence > 0.8 && mixed.confidence <= 1);
  } finally {
    if (previous) globalThis.OffscreenCanvas = previous;
    else delete globalThis.OffscreenCanvas;
  }
});
