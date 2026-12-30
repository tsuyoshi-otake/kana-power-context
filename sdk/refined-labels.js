// Browser JIS X 0208 decoders already contain all but four of our Kanji.
// Store only a group bit per JIS character. Level 1 begins at row 16,
// level 2 at row 48. Both final rows are partial.
import { fetchBytes, openSingle as open } from '../web/models.js';
export * from '../web/models.js';

export function jis(Decoder = TextDecoder) {
  function decode(encoding, pair) {
    const decoder = new Decoder(encoding, { fatal: true });
    const bytes = new Uint8Array(6355 * 2);
    for (let i = 0; i < 6355; i++) {
      const offset = i < 2965 ? i : i - 2965;
      const row = (i < 2965 ? 16 : 48) + Math.floor(offset / 94);
      bytes.set(pair(row, offset % 94), 2 * i);
    }
    return decoder.decode(bytes);
  }
  try {
    return decode('euc-jp', (row, col) => [160 + row, 161 + col]);
  } catch {
    // Shift JIS packs two consecutive rows into each lead byte.
    return decode('shift_jis', (row, col) => [
      (row < 63 ? 129 : 193) + ((row - 1) >> 1),
      col + (row % 2 ? (col < 63 ? 64 : 65) : 159),
    ]);
  }
}

function restore({ mask, extra, runs }) {
  const groups = [[...extra], [], []];
  const bits = atob(mask);
  Array.from(jis(), (ch, i) => {
    const first = bits.charCodeAt(i >> 3) & (1 << (i & 7));
    groups[first ? 0 : i < 2965 ? 1 : 2].push(ch);
  });
  const result = [];
  for (const group of groups) {
    let previous = 0,
      tail = [];
    for (const ch of group.sort()) {
      const code = ch.codePointAt(0);
      if (code - previous > 255) {
        tail = [];
        result.push([code, tail]);
      } else tail.push(code - previous);
      previous = code;
    }
  }
  return result.map(([code, bytes]) => [code, btoa(String.fromCharCode(...bytes))]).concat(runs);
}

export async function openSingle(read = fetchBytes) {
  const path = 'web/single.json';
  const manifest = JSON.parse(new TextDecoder().decode(await read(path)));
  if (manifest.mask) manifest.runs = restore(manifest);
  const encoder = new TextEncoder();
  const m = await open((p) => (p === path ? encoder.encode(JSON.stringify(manifest)) : read(p)));
  if (manifest.mask) {
    // Fail closed if the platform's mapping differs even at one index.
    const hash = await crypto.subtle.digest('SHA-256', encoder.encode(m.labels.join('')));
    if (btoa(String.fromCharCode(...new Uint8Array(hash))) !== manifest.labels)
      throw Error('Invalid single-character labels');
  }
  m.read = read;
  return m;
}
