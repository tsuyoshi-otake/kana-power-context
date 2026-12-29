const strokes = {
  0: [[6, 0, 10, 1, 12, 6, 12, 14, 10, 19, 4, 20, 1, 17, 0, 12, 1, 4, 3, 1, 6, 0]],
  1: [[7, 0, 5, 20]],
  2: [[0, 4, 3, 1, 7, 0, 11, 2, 12, 6, 10, 10, 0, 20, 12, 20]],
  4: [
    [9, 0, 0, 12, 12, 12],
    [9, 0, 9, 20],
  ],
  7: [[0, 0, 12, 0, 3, 20]],
  E: [
    [12, 0, 0, 0, 0, 20, 12, 20],
    [0, 10, 10, 10],
  ],
  H: [
    [0, 0, 0, 20],
    [12, 0, 12, 20],
    [0, 10, 12, 10],
  ],
  A: [
    [0, 20, 6, 0, 12, 20],
    [2, 13, 10, 13],
  ],
  T: [
    [0, 0, 12, 0],
    [6, 0, 6, 20],
  ],
};

// Rasterize each synthetic glyph separately to derive its true ink box,
// before compositing with neighbours. No recognizer participates here.
function render(line, c, left, top) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = 0,
    y1 = 0;
  for (const path of strokes[c]) {
    for (let j = 2; j < path.length; j += 2) {
      const dx = path[j] - path[j - 2];
      const dy = path[j + 1] - path[j - 1];
      const steps = Math.max(Math.abs(dx), Math.abs(dy));
      for (let i = 0; i <= steps; i++) {
        const x = left + Math.round(path[j - 2] + (dx * i) / steps);
        const y = top + Math.round(path[j - 1] + (dy * i) / steps);
        const at = y * line.w + x;
        for (const offset of [0, 1, line.w, line.w + 1]) line.ink[at + offset] = 255;
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x + 2);
        y1 = Math.max(y1, y + 2);
      }
    }
  }
  return { c, x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function sample(text, gap, block, offsets) {
  const w = 20 * text.length + 8,
    h = 32;
  const line = { vertical: false, w, h, ink: new Uint8Array(w * h) };
  const truth = Array.from(text, (c, k) => render(line, c, 4 + k * (14 + gap), 4 + offsets[k]));
  const end = 4 + (text.length - 1) * (14 + gap) + 14;
  const y = 4 + Math.min(...offsets);
  const height = 4 + Math.max(...offsets) + 22 - y;
  const cells = [];
  for (let x = 4; x < end; x += block)
    cells.push({
      x,
      y,
      height,
      width: Math.min(block, end - x),
      confidence: 0.22,
      plain: 'ん',
      choices: ['ん'],
    });
  return { text, truth, line, cells, gap, block };
}

// Complete ordered pairs of the nine stroke templates. The third glyph,
// vertical offsets and cell pitches are fixed independently of predictions.
export function* grid() {
  const bank = '01247AEHT';
  for (const gap of [0, 1, 3, 6]) {
    for (let a = 0; a < bank.length; a++) {
      for (let b = 0; b < bank.length; b++) {
        const text = bank[a] + bank[b] + bank[(a + b) % bank.length];
        for (const pitch of [19, 27, 38])
          yield sample(text, gap, pitch, [(a % 3) - 1, (b % 3) - 1, ((a + b) % 3) - 1]);
      }
    }
  }
}

// Legacy development examples used while designing the segmentation.
export function* development() {
  for (const gap of [-1, 0, 1, 2, 4, 6])
    for (const text of [
      '0472',
      'AET',
      'TEA',
      'AH04',
      '20771',
      '14420',
      '01240',
      '747',
      'ETA',
      '47001',
    ])
      for (const pitch of [22, 26, 30, 35, 200])
        yield sample(text, gap, pitch, Array(text.length).fill(0));
}
