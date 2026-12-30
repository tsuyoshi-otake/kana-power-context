import { unpack as base } from '../web/packed.js';

// Only the opt-in SDK uses this inverse of the compact float layout.
export async function unpack(bytes, table) {
  const model = await base(bytes, table);
  const low = model.$;
  if (!low) return model;
  delete model.$;
  let bit = 0;
  for (const [key, stream] of Object.entries(model)) {
    if (!key.startsWith('$')) continue;
    const words = Uint32Array.from(stream, (symbol) => {
      const i = bit >>> 3;
      const fraction = ((low[i] | (low[i + 1] << 8)) >>> (bit & 7)) & 1023;
      bit += 10;
      return ((symbol & 128) << 24) | (((symbol & 127) + 448) << 21) | (fraction << 11);
    });
    model[key.slice(1)] = new Float32Array(words.buffer);
    delete model[key];
  }
  if (Math.ceil(bit / 8) !== low.length) throw Error('Invalid float stream');
  return model;
}
