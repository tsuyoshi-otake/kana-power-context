import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectTables } from '../ocr/grid.js';

// Draw a form in rectified space; sample it through two independent pencils
// of sloped lines. The lower left cell spans two columns in the last row.
function synthetic({ tilt = 0, perspective = 0, dark = false, frame = false, lined = false } = {}) {
  const w = 420,
    h = 310,
    data = new Uint8ClampedArray(w * h * 4);
  const left = 38,
    right = 380,
    top = 66,
    bottom = 264;
  for (let iy = 0; iy < h; iy++)
    for (let ix = 0; ix < w; ix++) {
      const u = ix - (w - 1) / 2,
        v = iy - (h - 1) / 2;
      const x = (u + tilt * v) / (1 + perspective * v);
      const y = (v - tilt * u) / (1 - perspective * u);
      const a = x + (w - 1) / 2,
        b = y + (h - 1) / 2;
      const rows = frame ? [top, bottom] : [top, 113, 164, 215, bottom];
      const cols = frame || lined ? [left, right] : [left, 251, right];
      if (!frame && !lined && b < 215) cols.push(133);
      const horizontal = rows.some((row) => Math.abs(b - row) < 1.14) && a >= left - 1 && a <= right + 1;
      const vertical = cols.some((col) => Math.abs(a - col) < 1.14) && b >= top - 1 && b <= bottom + 1;
      const marks = [
        [94, 136],
        [213, 188],
        [268, 236],
        [225, 36],
      ];
      const ink = marks.some(([mx, my]) => Math.abs(a - mx) < 3 && Math.abs(b - my) < 10);
      const value = horizontal || vertical || ink ? 20 : 240;
      const i = (iy * w + ix) * 4;
      data.fill(dark ? 255 - value : value, i, i + 3);
      data[i + 3] = 255;
    }
  return [data, w, h];
}

function density({ ink, w }, { x, y, width, height }) {
  let n = 0;
  for (let j = y; j < y + height; j++)
    for (let i = x; i < x + width; i++) n += Number(ink[j * w + i] > 0);
  return n;
}

test('grid preserves empty cells, a merged subtotal and exterior text through perspective', () => {
  for (const variation of [
    {},
    { tilt: 0.06, perspective: 0.00011 },
    { tilt: -0.08, perspective: -0.00014, dark: true },
  ]) {
    const src = synthetic(variation);
    const page = detectTables(...src);
    assert.ok(page);
    assert.equal(page.tables.length, 1);
    const { rows } = page.tables[0];
    assert.deepEqual(
      rows.map((row) => row.length),
      [3, 3, 3, 2],
    );
    assert.deepEqual(
      rows.map((row) => row.map((box) => density(page, box) > 35)),
      [
        [false, false, false],
        [true, false, false],
        [false, true, false],
        [false, true],
      ],
    );
    assert.ok(density(page, { x: 200, y: 15, width: 50, height: 40 }) > 60);
    const box = page.originalBox(rows[1][0]);
    const px = 94 - (variation.tilt ?? 0) * (136 - 155),
      py = 136 + (variation.tilt ?? 0) * (94 - 210);
    assert.ok(box.x < px && px < box.x + box.width && box.y < py && py < box.y + box.height);
  }
});

test('single page outlines, ruled notebooks and blank sheets do not trigger table mode', () => {
  assert.equal(detectTables(...synthetic({ frame: true })), null);
  assert.equal(detectTables(...synthetic({ lined: true })), null);
  assert.equal(detectTables(new Uint8ClampedArray(150 * 200 * 4).fill(255), 150, 200), null);
});

test('separate grids with shared column positions keep distinct row groups', () => {
  const [data, w, h] = synthetic();
  const joined = new Uint8ClampedArray(data.length * 2);
  joined.set(data);
  joined.set(data, data.length);
  const page = detectTables(joined, w, 2 * h);
  assert.equal(page.tables.length, 2);
  const [first, second] = page.tables;
  assert.equal(second.y - first.y, h);
  for (const table of page.tables)
    assert.deepEqual(
      table.rows.map((row) => row.length),
      [3, 3, 3, 2],
    );
});
