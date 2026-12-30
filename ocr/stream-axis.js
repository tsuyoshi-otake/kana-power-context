// Rectangles around long, sloping lines can include strokes from the next line.
// Estimate the writing axis from the concentration of all ink projected across
// the line. Never infer cuts or a character count. Distances remain in the input frame.
export function alignInk(line) {
  const { w, h, ink, vertical } = line,
    n = vertical ? h : w,
    m = vertical ? w : h;
  if (n < 3 * m || m < 14) return line;
  const u = [],
    v = [];
  const step = Math.max(1, Math.ceil(Math.sqrt((w * h) / 70000)));
  const cell = Math.max(1, m / 52);
  for (let x = 0; x < n; x += step)
    for (let y = 0; y < m; y += step) {
      if (ink[vertical ? x * w + y : y * w + x]) {
        u.push((x - n / 2) / n);
        v.push((y - m / 2) / cell);
      }
    }
  if (u.length < 30) return line;
  let best = -1,
    slope = 0,
    profile;
  const bound = Math.min(68, Math.floor((0.21 * n) / cell));
  for (let k = -bound; k <= bound; k++) {
    const q = new Float64Array(136);
    for (let i = 0; i < u.length; i++) {
      const f = 68 + v[i] - k * u[i],
        j = f | 0;
      q[j] += j + 1 - f;
      q[j + 1] += f - j;
    }
    const b = new Float64Array(q.length);
    let score = 0;
    for (let j = 2; j < 134; j++) {
      b[j] = q[j - 2] + 2 * q[j - 1] + 3 * q[j] + 2 * q[j + 1] + q[j + 2];
      score += (b[j] * b[j]) / (1 + ((j - 68) / 27) ** 2);
    }
    score *= 1 - 0.000009 * k * k;
    if (score > best) {
      best = score;
      slope = k;
      profile = b;
    }
  }
  const M = m / cell;
  let peak = 68;
  for (let j = Math.round(68 - M * 0.29); j <= 68 + M * 0.29; j++)
    if (profile[j] / (1 + ((j - 68) / 15) ** 2) > profile[peak] / (1 + ((peak - 68) / 15) ** 2))
      peak = j;
  const limit = 0.19 * profile[peak];
  let l = peak,
    r = peak;
  while (l > 3 && (profile[l - 1] > limit || profile[l - 2] > limit)) l--;
  while (r < 132 && (profile[r + 1] > limit || profile[r + 2] > limit)) r++;
  const side = (r + 1 - l) * cell;
  if (side < 7 || side > m * 0.9) return line;
  const center = m * 0.5 + ((l + r) / 2 - 68) * cell;
  const out = ink.slice();
  for (let x = 0; x < n; x++) {
    const y0 = center + slope * cell * (x / n - 0.5);
    for (let y = 0; y < m; y++) {
      if (Math.abs(y - y0) > side * 0.72) out[vertical ? x * w + y : y * w + x] = 0;
    }
  }
  // Recompute only height and background. Leave the original baseline in place
  // for the local resampler and for mapping decoded characters back to the input.
  return { ...line, ink: out, scale: side * 0.92, axis: { center, slope: (slope * cell) / n } };
}
