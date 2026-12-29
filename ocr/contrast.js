// Center each pixel on its local mean without dividing by the window area.
// Keep the first largest absolute residual as a signed reference.
export function paperResiduals(pixels, w, h) {
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    w < 8 ||
    h < 8 ||
    w * h > 6500000 ||
    pixels.length !== w * h * 4
  )
    throw new Error('画像の大きさを確認してください。');
  const stride = w + 1,
    integral = new Float64Array(stride * (h + 1));
  const residuals = new Int32Array(w * h);
  for (let y = 0, i = 0; y < h; y++) {
    let sum = 0;
    for (let x = 0; x < w; x++, i++) {
      const k = 4 * i;
      const gray = pixels[k] * 77 + pixels[k + 1] * 150 + pixels[k + 2] * 29;
      // Composite transparent inputs onto paper. For opaque images the
      // luminance is an integer with no greyscale rounding at all.
      const v =
        pixels[k + 3] === 255 ? gray : 65280 - Math.round(((65280 - gray) * pixels[k + 3]) / 255);
      residuals[i] = v;
      sum += v;
      integral[(y + 1) * stride + x + 1] = sum + integral[y * stride + x + 1];
    }
  }
  // Shift the window inside the paper at the edges, keeping its area fixed.
  const r = Math.max(9, Math.min(52, Math.round(Math.min(w, h) / 46)));
  const sw = Math.min(w, 2 * r + 1),
    sh = Math.min(h, 2 * r + 1),
    area = sw * sh;
  let pivot = 0;
  for (let y = 0, i = 0; y < h; y++) {
    const t = Math.min(h - sh, Math.max(0, y - r)) * stride,
      b = t + sh * stride;
    for (let x = 0; x < w; x++, i++) {
      const l = Math.min(w - sw, Math.max(0, x - r)),
        a = l + sw;
      const sum = integral[b + a] - integral[t + a] - integral[b + l] + integral[t + l];
      const d = (residuals[i] = area * residuals[i] - sum);
      if (Math.abs(d) > Math.abs(pivot)) pivot = d;
    }
  }
  return { residuals, pivot };
}

// See proof/Contrast.lean. The reference is shared between polarity and contrast.
export function paperMask(pixels, w, h, threshold = 25) {
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 254)
    throw new RangeError('threshold');
  const { residuals, pivot } = paperResiduals(pixels, w, h);
  const mask = new Uint8Array(w * h);
  if (!pivot) return mask;
  for (let i = 0; i < mask.length; i++) {
    // Compare signs instead of forming the potentially inexact product
    // pivot * delta. All intermediate integers here fit in 53 bits.
    const delta = 255 * residuals[i] - threshold * pivot;
    if (pivot > 0 ? delta > 0 : delta < 0) mask[i] = 255;
  }
  return mask;
}
