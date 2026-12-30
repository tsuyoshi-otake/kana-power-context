// Logical SDK filenames are fixed. Pages shares the regular OCR models and
// serves the compressed Recheck 9 assets as opaque .bin files (no HTTP gzip).
const packed = [
  'data/related.txt.gz',
  ...['terms', 'lexicon', 'ink-base', 'hand-ctc', 'hand-ink'].map(
    (name) => 'models/packed/' + name + '.bin.gz',
  ),
  ...['context', 'detail', 'focus', 'gap', 'ink', 'seq', 'vision'].map(
    (name) => 'models/pen/' + name + '0.bin',
  ),
  ...['ng', 'tune', 'w'].map((name) => 'models/pen/' + name + '0.bin.gz'),
];
const demo = [
  'README.md',
  'index.html',
  'worker.mjs',
  'web/boxes.mjs',
  'web/reader.d.mts',
  'web/reader.mjs',
];
const sources = [
  'LICENSE.txt',
  'NOTICE.txt',
  'data/TATOEBA-AUTHORS.txt',
  'data/classes.bin',
  'data/MOZC-LICENSE.txt',
  'data/MOZC-DICTIONARY-NOTICE.txt',
  'web/handwriting/LICENSE.txt',
  'models/pen/NOTICE.txt',
  'web/conv.wasm',
  'web/packed.json',
  ...['fold5', 'hi_5', 'power_ascii', 'language', 'cloze'].map(
    (n) => 'models/packed/' + n + '.kpc',
  ),
  ...packed,
  ...demo,
];

export const handAssets = sources.filter((p) => !demo.includes(p));

export function handSource(path) {
  if (demo.includes(path)) return 'sdk/hand/' + path;
  if (packed.includes(path)) return 'models/recheck9/' + path.split('/').pop().split('.')[0] + '.bin';
  return path;
}

export async function readHandFile(path, read) {
  const bytes = await read(handSource(path));
  if (path !== 'web/packed.json') return bytes;
  const manifest = JSON.parse(new TextDecoder().decode(bytes));
  delete manifest.long;
  return new TextEncoder().encode(JSON.stringify(manifest));
}

export async function assembleHand(read) {
  const sums = new TextDecoder().decode(await read('benchmarks/jawildtext/sdk-sha256.txt'));
  const expected = new Map(
    sums.trim().split(/\r?\n/).map((s) => [s.slice(66), s.slice(0, 64)]),
  );
  const entries = await Promise.all(
    sources.map(async (path) => {
      const bytes = await readHandFile(path, read);
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      if (Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('') !== expected.get(path))
        throw new Error(path + ' の内容が手書き原稿版の検証値と一致しません。');
      return ['kana-power-hand/' + path, bytes];
    }),
  );
  if (
    expected.size !== entries.length ||
    entries.reduce((sum, [, b]) => sum + b.length, 0) > 9_000_000
  )
    throw new Error('手書き原稿版のファイル数またはサイズを確認してください。');
  return entries;
}
