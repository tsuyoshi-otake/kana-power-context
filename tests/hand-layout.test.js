import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handLines } from '../ocr/hand-lines.js';

// Repeated open glyphs remain text even at the outer edge of the page.
// A separate row of evenly spaced dense notebook holes may be discarded.
function sample(vertical, tilt, holes = false, bullets = false) {
  const side = 480;
  const rgba = new Uint8Array(side * side * 4).fill(255);
  const expected = new Set();
  function draw(u, v, keep) {
    const b = v + Math.round((u - 220) * tilt);
    const pixel = vertical ? u * side + b : b * side + u;
    rgba.fill(0, pixel * 4, pixel * 4 + 3);
    if (keep) expected.add(pixel);
  }
  for (const [index, n] of [9, 7, 5].entries()) {
    const baseline = vertical ? 320 - index * 80 : 110 + index * 80;
    for (let j = 0; j < n; j++)
      for (let y = 0; y < 23; y++)
        for (let x = 0; x < 18; x++)
          if (x < 2 || y < 2 || (y >= 10 && y < 12 && x < 14))
            draw(60 + j * 39 + (vertical ? y : x), baseline + (vertical ? x : y), true);
    if (bullets)
      for (let x = 0; x < 6; x++) for (let y = 0; y < 6; y++) draw(45 + x, baseline + y + 7, false);
  }
  if (holes)
    for (let j = 0; j < 7; j++)
      for (let y = 0; y < 21; y++)
        for (let x = 0; x < 21; x++)
          if (Math.abs(x - 10) + Math.abs(y - 10) <= 11)
            draw(60 + j * 46 + x, (vertical ? 400 : 30) + y, false);
  return { expected, side, rgba };
}

for (const vertical of [false, true]) {
  for (const [tilt, holes, bullets] of [
    [0.34, false, false],
    [-0.34, false, false],
    [0, true, false],
    [0, false, true],
  ]) {
    const axis = vertical ? 'vertical' : 'horizontal';
    test(`restore ${axis} ink at slope ${tilt} with holes=${holes}, bullets=${bullets}`, () => {
      const { expected, side, rgba } = sample(vertical, tilt, holes, bullets);
      const page = handLines(rgba, side, side);
      assert.equal(page.vertical, vertical);
      assert.equal(page.lines.length, 3);
      let previous = Infinity;
      for (const line of page.lines) {
        const extent = vertical ? line.h : line.w;
        assert.ok(extent < previous);
        previous = extent;
        assert.ok(Math.abs(line.slope - tilt) < 0.02);
        for (let i = 0; i < line.ink.length; i++) {
          if (!line.ink[i]) continue;
          const x = i % line.w;
          const y = Math.floor(i / line.w);
          const u = line.origin + (vertical ? y : x);
          const v = line.cross + (vertical ? x : y) + Math.round(line.slope * u);
          assert.ok(expected.delete(vertical ? u * side + v : v * side + u));
        }
      }
      assert.equal(expected.size, 0);
    });
  }
}
