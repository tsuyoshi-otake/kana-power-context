// The large strings share a single checked binary asset in the downloadable SDK.
// Source builds continue to use the original, self-contained data modules.
export let position, review, latin, strip;
export function installInk(data) {
  const head = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (head.byteLength < 16) throw Error('Incomplete ink data');
  let off = 16;
  const layers = [];
  for (let i = 0; i < 4; ++i) {
    const n = head.getUint32(4 * i, true);
    if (!n || off + n > data.length) throw Error('Invalid ink layer');
    let encoded = '';
    for (let j = 0; j < n; j += 12288) {
      const part = data.subarray(off + j, off + Math.min(j + 12288, n));
      encoded += btoa(String.fromCharCode(...part));
    }
    layers.push(encoded);
    off += n;
  }
  if (off !== data.length) throw Error('Trailing ink data');
  [position, review, latin, strip] = layers;
}
