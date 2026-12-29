import { decode } from '../web/models.js?v=4';

// Reader shared by the additive CTC update and the path scorer.
// Uint8Array.slice copies each field, including when the caller passed a Node Buffer.
export function powerBlocks(bytes) {
  const data = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;
  function take(n) {
    const end = pos + n;
    if (end > data.length) throw new Error('Truncated pen model');
    const field = data.slice(pos, end);
    pos = end;
    return field;
  }
  const floats = (n) => new Float32Array(take(n * 4).buffer);
  function layer(rows, cols, banks) {
    return decode(
      {
        q: take(banks * Math.ceil(rows / 10) * cols),
        g: floats(banks),
        s: floats(rows),
        b: floats(rows),
      },
      '',
    );
  }
  function update(base) {
    const delta = layer(base.rows, base.cols, 6);
    for (let i = 0; i < base.w.length; i++) base.w[i] += delta.w[i];
    base.bias = delta.bias;
  }
  function end() {
    if (pos !== data.length) throw new Error('Trailing bytes in pen model');
  }
  return { layer, update, end };
}
