import { handAssets, handSource } from './hand-files.js?v=120';
import { verifiedEntries } from './files.js';
import { memoRows } from '../ocr/ink-memo.js';

const kit = [
  ...handAssets.map(handSource),
  'models/packed/long.kpc',
  'sdk/channels.bin',
  'unified/kana.js', 'unified/worker.js', 'unified/loader.js', 'unified/engine.bin',
  'unified/README.md', 'unified/kana.d.ts',
  'a4.html', 'web/mark.svg', 'web/site.css', 'ocr/style.css',
  ...['app', 'amounts', 'editor', 'form-editor', 'preview', 'handwriting', 'ink',
    'sample', 'form-sample', 'ink-memo', 'picture'].map((s) => 'ocr/' + s + '.js'),
  'web/handwriting.js', 'web/samples.js', 'web/image.js',
  ...[...new Set(memoRows.flat())].map((name) => 'web/handwriting/' + name + '.png'),
];
const paths = {
  'a4.html': 'example.html',
  'unified/loader.js': 'unified/engine.js',
  'unified/README.md': 'README.md',
  'unified/kana.d.ts': 'kana.d.ts',
};
const encoder = new TextEncoder();
const text = (data) => new TextDecoder().decode(data);
export async function assembleUnified(read) {
  const entries = await verifiedEntries(read, kit, (path) => paths[path] ?? path);
  if (new Set(entries.map(([name]) => name)).size !== entries.length) throw Error('Duplicate asset');
  const binary = entries.find(([name]) => name === 'unified/engine.bin')[1];
  const sha = new Uint8Array(await crypto.subtle.digest('SHA-256', binary));
  const digest = Array.from(sha, (v) => v.toString(16).padStart(2, '0')).join('');
  const site = 'https://tsuyoshi-otake.github.io/kana-power-context/';
  const output = entries.map(([name, bytes]) => {
    if (name.endsWith('.css'))
      bytes = encoder.encode(text(bytes).split('\n').map((line) => line.trim()).join('\n'));
    if (name === 'example.html')
      bytes = encoder.encode(text(bytes)
        .replaceAll('href="a4.html', 'href="example.html')
        .replace(/href="(\.\/|index\.html[^"]*|developer\.html[^"]*|hand\.html[^"]*)"/g,
          (_, url) => 'href="' + new URL(url, site).href + '"'));
    if (name === 'unified/engine.js')
      bytes = encoder.encode(text(bytes).replace('__ENGINE_SHA256__', digest));
    return ['kana-unified/' + name, bytes];
  });
  output.push(['kana-unified/kana.js', encoder.encode("export { recognize } from './unified/kana.js';\n")]);
  const total = output.reduce((n, [, data]) => n + data.length, 0);
  if (total > 9000000) throw Error('Unified SDK exceeds 9 MB (' + total + ')');
  return output;
}
