// Explicit allowlist for both the browser download and the local build.
// Only inference assets, notices, documentation and a minimal example.
const modules = (dir, list) =>
  list
    .trim()
    .split(/\s+/)
    .map((name) => dir + '/' + name + '.js');

const images = [
  'web/single.json',
  ...['power_ascii', 'fold5', 'hi_5'].map((name) => 'models/packed/single/' + name + '.kpc'),
];
export const singleFiles = [
  'sdk/single.js',
  'sdk/single.d.ts',
  'sdk/single.html',
  'sdk/single.md',
  'LICENSE.txt',
  'NOTICE.txt',
  'web/conv.wasm',
  'ocr/picture.js',
  ...images,
  ...modules('web', 'worker character image models packed vision'),
];

export const files = [
  ...images,
  'kana.js',
  'kana.d.ts',
  'example.html',
  'sdk/README.md',
  'LICENSE.txt',
  'NOTICE.txt',
  'data/TATOEBA-AUTHORS.txt',
  'web/conv.wasm',
  'web/packed.json',
  'data/KanjiDNN_v4_classes.json',
  ...['power_ascii', 'fold5', 'hi_5', 'language', 'cloze', 'long'].map(
    (name) => 'models/packed/' + name + '.kpc',
  ),
  ...modules('web', 'worker character image models packed vision language'),
  ...modules(
    'ocr',
    `amounts contrast dakuten font-check forms glyph grid grid-fit
    ink-views job kana-shape latin latin-data layout paper pen-cell picture
    printed reader sequence typeset worker`,
  ),
];

export function destination(path) {
  return 'kana-ocr/' + (path === 'sdk/README.md' ? 'README.md' : path);
}

export function singlePath(path) {
  const names = {
    'sdk/single.js': 'kana.js',
    'sdk/single.d.ts': 'kana.d.ts',
    'sdk/single.html': 'example.html',
    'sdk/single.md': 'README.md',
  };
  return 'kana-single/' + (names[path] ?? path);
}

export function assemble(read, single = false) {
  return verifiedEntries(read, single ? singleFiles : files, single ? singlePath : destination);
}

export async function verifiedEntries(read, sources, outputPath) {
  const sums = new TextDecoder().decode(await read('SHA256SUMS'));
  const expected = new Map(
    sums
      .trimEnd()
      .split(/\r?\n/)
      .map((line) => [line.slice(66), line.slice(0, 64)]),
  );
  return Promise.all(
    sources.map(async (path) => {
      const bytes = await read(path);
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      if (Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('') !== expected.get(path))
        throw new Error(path + ' の内容が一覧と一致しません。更新後にもう一度お試しください。');
      return [outputPath(path), bytes];
    }),
  );
}
