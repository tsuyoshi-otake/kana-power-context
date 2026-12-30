import { decode } from '../web/models.js?v=4';
import { config } from './hand-ctc-config.js';

// Pack a rectangular, variable-width batch as independent 1×1 convolutions.
// The mask uses ordinary spatial convolutions. Both reuse the existing SIMD kernel.
export async function openCTC(read, delta, tune, lineOnly = false) {
  async function model(stem, digest) {
    const bytes = await read('models/packed/' + stem + '.bin');
    const actual = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(actual, (b) => b.toString(16).padStart(2, '0')).join('') !== digest)
      throw new Error('Invalid weights for ' + stem);
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  const [wasm, line, mask] = await Promise.all([
    read('web/conv.wasm').then((bytes) => WebAssembly.instantiate(bytes)),
    model('hand-ctc', config.line),
    lineOnly ? null : model('hand-ink', config.mask),
  ]);
  const { memory, conv, __heap_base } = wasm.instance.exports;
  // Reserve room for the expanded temporal classifier before taking any heap views.
  if (tune || lineOnly) memory.grow(lineOnly ? 131 : 265);
  let offset = __heap_base.value;
  const alloc = (n) => {
    const a = new Float32Array(memory.buffer, offset, n);
    offset += n * 4;
    return a;
  };
  const input = alloc(2050000),
    output = alloc(2050000);
  function unpack(bytes, shapes, adapt) {
    let p = 0;
    const take = (n) => bytes.slice(p, (p += n));
    const floats = (n) => new Float32Array(take(n * 4).buffer);
    const layers = shapes.map(([ci, co, kh, kw, sh, sw, pad], idx) => {
      const last = idx === shapes.length - 1;
      const cols = ci * kh * kw,
        rows = Math.ceil(co / 8) * 8;
      const raw = decode(
        {
          q: take(config.banks * Math.ceil(co / 10) * cols),
          g: floats(config.banks),
          s: floats(co),
          b: floats(co),
        },
        '',
      );
      // An optional second encoder uses exactly the same base table.
      // Its fine-tuning update stores residual weights and absolute biases.
      if (adapt) adapt(raw, idx);
      const weight = alloc(cols * rows),
        bias = alloc(rows);
      // Last-layer logits can be negative. Offset the ReLU floor far below
      // the possible decision margin, then undo it before decoding.
      for (let j = 0; j < co; j++) {
        for (let k = 0; k < cols; k++) weight[k * rows + j] = raw.w[j * cols + k];
        bias[j] = raw.bias[j] + (last ? 128 : 0);
      }
      function apply(width, n, k = 1, stride = 1) {
        const ch = cols / (k * k);
        if (
          n % 2 ||
          !Number.isInteger(ch) ||
          stride * (n - 1) + k > width ||
          width * width * ch > input.length ||
          n * n * rows > output.length
        )
          throw new RangeError('Convolution bounds');
        conv(
          input.byteOffset,
          weight.byteOffset,
          bias.byteOffset,
          output.byteOffset,
          width,
          ch,
          rows,
          k,
          stride,
          n,
        );
      }
      return { ci, co, kh, kw, sh, sw, pad, cols, rows, apply };
    });
    if (p !== bytes.length) throw new Error('Bad weight length');
    return layers;
  }
  const shape = [
    [1, 40, 4, 4, 4, 4, 0],
    [40, 60, 3, 3, 2, 1, 1],
    [60, 90, 3, 3, 2, 1, 1],
    [180, 180, 1, 3, 1, 1, 1],
    [180, 180, 1, 3, 1, 1, 1],
    [180, 160, 1, 3, 1, 1, 1],
    [160, config.alphabet.length + 2, 1, 1, 1, 1, 0],
  ];
  const encoder = lineOnly ? null : unpack(line, shape);
  const revised = delta ? unpack(line, shape, delta) : null;
  // A second fine-tuning pass branches from the revised encoder. Keep
  // the original passes intact so segmentation can compare all proposals.
  const trained = tune ? unpack(line, shape, tune) : null;
  const cleaner =
    mask &&
    unpack(mask, [
      [1, 32, 4, 4],
      [32, 40, 3, 3],
      [40, 40, 3, 3],
      [40, 40, 3, 3],
      [40, 40, 3, 3],
      [40, 32, 3, 3],
      [32, 16, 1, 1],
    ]);
  function sequence(x, width, layers = encoder, capture) {
    if (
      !Number.isInteger(width) ||
      width < 4 ||
      width > 2400 ||
      width % 4 ||
      x.length !== 32 * width
    )
      throw new RangeError('CTC line width');
    let h = 32;
    for (const [index, { ci, co, kh, kw, sh, sw, pad, rows, apply }] of layers.entries()) {
      if (index === 3) h = 1;
      const height = h / sh,
        steps = width / sw;
      let t = 0;
      // Intermediate tensors are [column, row, channel].
      for (let u = 0; u < steps; u++)
        for (let v = 0; v < height; v++) {
          for (let y = 0; y < kh; y++)
            for (let a = 0; a < kw; a++) {
              const i = u * sw + a - pad,
                j = v * sh + y - (kh === 1 ? 0 : pad);
              if (!index) {
                input[t++] = x[j * width + i];
                continue;
              }
              if (i < 0 || j < 0 || i >= width || j >= h) {
                input.fill(0, t, t + ci);
                t += ci;
              } else {
                let start = (i * h + j) * ci;
                for (let q = 0; q < ci; q++) input[t++] = x[start++];
              }
            }
        }
      const size = 2 * Math.ceil(Math.sqrt(height * steps) / 2);
      apply(size, size);
      x = new Float32Array(height * steps * co);
      for (let i = 0, p = 0; i < height * steps; i++)
        for (let j = 0; j < co; j++) x[p++] = output[i * rows + j];
      if (index === 4 && capture) capture.hidden = x;
      h = height;
      width = steps;
    }
    for (let i = 0; i < x.length; i++) x[i] -= 128;
    return x;
  }

  // Five valid 3×3 convolutions need a twenty-pixel halo. The central
  // rectangles partition the page even when its dimensions are odd.
  function recover(x, w, h) {
    if (
      !Number.isInteger(w) ||
      !Number.isInteger(h) ||
      w < 1 ||
      h < 1 ||
      x.length !== w * h ||
      w * h > 6500000
    )
      throw new RangeError('Mask size');
    const out = new Float32Array(w * h);
    const side = Math.min(208, Math.ceil(Math.max(w, h) / 8) * 2 + 10),
      pitch = side * 4,
      step = pitch - 40;
    for (let y0 = 0; y0 < h; y0 += step)
      for (let x0 = 0; x0 < w; x0 += step) {
        input.fill(0, 0, pitch * pitch);
        const left = Math.max(0, x0 - 20),
          right = Math.min(w, x0 + step + 20);
        for (let y = Math.max(0, y0 - 20); y < Math.min(h, y0 + step + 20); y++)
          input.set(
            x.subarray(y * w + left, y * w + right),
            (y - y0 + 20) * pitch + left - x0 + 20,
          );
        let n = pitch;
        for (const [i, layer] of cleaner.entries()) {
          const k = layer.kh,
            s = i ? 1 : 4;
          const dst = (n - k) / s + 1;
          layer.apply(n, dst, k, s);
          if (i + 1 < cleaner.length) input.set(output.subarray(0, dst * dst * layer.co));
          n = dst;
        }
        for (let j = 0; j < Math.min(h - y0, step); j++)
          for (let i = 0; i < Math.min(w - x0, step); i++) {
            const p = ((j >> 2) * n + (i >> 2)) * 16 + 4 * (j & 3) + (i & 3);
            out[(y0 + j) * w + x0 + i] = output[p] - 128;
          }
      }
    return out;
  }
  function fine(x, width) {
    if (!trained) throw Error('Missing fine-tuned line weights');
    const state = {};
    state.out = sequence(x, width, trained, state);
    return state;
  }
  // Batch the extended alphabet using the same wasm 1x1 kernel. Values
  // are signed, hence the same offset used by the CTC output layer.
  function projection(layer) {
    const { cols, rows: classes } = layer,
      rows = Math.ceil(classes / 8) * 8;
    const weight = alloc(rows * cols),
      bias = alloc(rows);
    for (let j = 0; j < classes; j++) {
      for (let k = 0; k < cols; k++) weight[k * rows + j] = layer.w[j * cols + k];
      bias[j] = 128;
    }
    return (vectors) => {
      const data = new Float32Array(vectors.length * classes);
      for (let i = 0; i < vectors.length; i += 1024) {
        const n = Math.min(1024, vectors.length - i),
          side = 2 * Math.ceil(Math.sqrt(n) / 2);
        for (let j = 0; j < n; j++) input.set(vectors[i + j], j * cols);
        conv(
          input.byteOffset,
          weight.byteOffset,
          bias.byteOffset,
          output.byteOffset,
          side,
          cols,
          rows,
          1,
          1,
          side,
        );
        for (let k = 0; k < n; k++)
          for (let c = 0; c < classes; c++)
            data[(i + k) * classes + c] = output[k * rows + c] - 128;
      }
      return data;
    };
  }
  return {
    sequence,
    recover,
    fine,
    projection,
    adapted: revised ? (x, width) => sequence(x, width, revised) : null,
  };
}
