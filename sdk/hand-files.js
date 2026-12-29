// Same reader and class table as the Pages demo. Regenerate with sdk/build-hand.mjs.
// Only the inference assets and the dedicated offline example go into this ZIP.
const sources = [
  'LICENSE.txt',
  'NOTICE.txt',
  'data/TATOEBA-AUTHORS.txt',
  'data/classes.bin',
  'data/MOZC-LICENSE.txt',
  'data/MOZC-DICTIONARY-NOTICE.txt',
  'web/handwriting/LICENSE.txt',
  'models/packed/terms.bin',
  'models/packed/hand-ctc.bin',
  'models/packed/hand-ink.bin',
  'models/pen/w0.bin',
  'models/pen/NOTICE.txt',
  'web/conv.wasm',
  'web/packed.json',
  'web/reader.mjs',
  'README.md',
  'index.html',
  'worker.mjs',
  'web/boxes.mjs',
  'web/reader.d.mts',
  ...['fold5', 'hi_5', 'power_ascii', 'language', 'cloze'].map(
    (n) => 'models/packed/' + n + '.kpc',
  ),
];

function source(path) {
  if (path === 'web/reader.mjs') return 'web/hand-sdk.mjs';
  if (['README.md', 'index.html', 'worker.mjs', 'web/boxes.mjs', 'web/reader.d.mts'].includes(path))
    return 'sdk/hand/' + path;
  return path;
}

export async function assembleHand(read) {
  const decode = (bytes) => new TextDecoder().decode(bytes);
  const sums = decode(await read('benchmarks/jawildtext/sdk-sha256.txt'));
  const expected = new Map(
    sums
      .trim()
      .split(/\r?\n/)
      .map((s) => [s.slice(66), s.slice(0, 64)]),
  );
  const entries = await Promise.all(
    sources.map(async (path) => {
      let bytes = await read(source(path));
      if (path === 'web/packed.json') {
        const manifest = JSON.parse(decode(bytes));
        delete manifest.long;
        bytes = new TextEncoder().encode(JSON.stringify(manifest));
      }
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      if (Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('') !== expected.get(path))
        throw new Error(path + ' の内容が手書き原稿版の検証値と一致しません。');
      return ['kana-power-hand/' + path, bytes];
    }),
  );
  if (
    expected.size !== entries.length ||
    entries.reduce((sum, [, b]) => sum + b.length, 0) > 4000000
  )
    throw new Error('手書き原稿版のファイル数またはサイズを確認してください。');
  return entries;
}
