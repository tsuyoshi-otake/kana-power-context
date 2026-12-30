// Seven cells across a writing line, one column every four pixels. All
// distances are in the normalized strip, with no assumed character width.
export function ribbon({ x, width, vertical }) {
  const n = width / 4;
  if (!Number.isInteger(n) || !n || n > 600 || x.length !== width * 32)
    throw Error('Invalid optical strip');
  const sums = new Int32Array(n * 63);
  for (let y = 1; y < 31; y++) {
    const h = (2 * y - 7) / 8,
      a = Math.floor(h),
      b = 8 * (h - a);
    for (let i = 1; i < width - 1; i++) {
      const k = y * width + i,
        ink = x[k];
      const dx = x[k + 1] - x[k - 1],
        dy = x[k + width] - x[k - width];
      if (!(dx || dy || ink)) continue;
      const u = (2 * i - 3) / 8,
        t = Math.floor(u),
        l = 8 * (u - t);
      const p = vertical ? dy : dx,
        q = vertical ? dx : dy,
        ap = Math.abs(p),
        aq = Math.abs(q);
      const axis = ap >= aq ? (p > 0 ? 0 : 4) : q > 0 ? 2 : 6,
        diag = p >= 0 ? (q >= 0 ? 1 : 7) : q >= 0 ? 3 : 5;
      const g = Math.abs(ap - aq),
        d = Math.min(ap, aq);
      for (let j = a; j <= a + 1; j++)
        if (j >= 0 && j < 7)
          for (let col = t; col <= t + 1; col++)
            if (col >= 0 && col < n) {
              const pos = col * 63 + j * 9,
                weight = (col === t ? 8 - l : l) * (j === a ? 8 - b : b);
              sums[pos + axis] += g * weight;
              sums[pos + diag] += d * weight;
              sums[pos + 8] += ink * weight;
            }
    }
  }
  const grid = new Uint8Array(n * 63);
  for (let i = 0; i < sums.length; i++) {
    const z = i % 9;
    grid[i] = Math.min(255, Math.round(Math.sqrt(sums[i] * (z === 8 ? 0.2 : z % 2 ? 0.94 : 0.65))));
  }
  return grid;
}
export function tile(grid, t, vertical) {
  const v = new Float32Array(441);
  for (let j = 0; j < 7; j++) {
    const x = (t + j - 3) * 63;
    if (x < 0 || x >= grid.length) continue;
    for (let h = 0; h < 7; h++) {
      let i = 9 * (vertical ? j * 7 + h : h * 7 + j);
      for (let k = 0; k < 9; k++) v[i + k] = grid[x + h * 9 + k] / 64;
    }
  }
  return v;
}
