import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { segment } from '../../ocr/layout.js';
import { createReader } from '../../ocr/reader.js';
import { createHandwritingReader as openSdk } from '../../web/hand-sdk.mjs';
import { validationIds, penIds } from './verify.mjs';

const dir = fileURLToPath(new URL('.', import.meta.url));
const [mode, worker = '1', upper = '1065', lower = '0'] = process.argv.slice(2);
const name = mode;
const pen = mode?.startsWith('pen');
const fold = Number(worker);
if (pen && (!/^[0-4]$/.test(worker) || (mode === 'pen64' && fold !== 0) || !process.argv[3])) {
  throw Error('Specify a held-out fold 0..4 (pen64 uses fold 0)');
}
const modes = [
  'baseline',
  'hand',
  'without-position',
  'sdk64',
  'sdk',
  'boxes',
  'boxes-v0.7',
  'refined',
  'refined64',
  'refined-boxes',
  'ctc',
  'ctc64',
  'ctc-boxes',
  'pen',
  'pen64',
  'pen-boxes',
];
if (
  !modes.includes(mode) ||
  !worker ||
  !Number.isInteger(+lower) ||
  !Number.isInteger(+upper) ||
  +lower < 0 ||
  +upper > 1065 ||
  +lower >= +upper
)
  throw new Error(
    'node benchmarks/jawildtext/bench.mjs <' + modes.join('|') + '> [worker-number] [to] [from]',
  );
// In the ablation run only, replace the map before loading any handwriting modules.
// Leave the normal SDK and the regular benchmark's module graph unchanged.
if (mode === 'without-position') {
  const { registerHooks } = await import('node:module');
  const target = new URL('../../ocr/hand-position.js', import.meta.url).href;
  let intercepted = false;
  const hooks = registerHooks({
    load(url, context, next) {
      if (url !== target) return next(url, context);
      intercepted = true;
      return {
        format: 'module',
        shortCircuit: true,
        source: 'export function positionMap(){return null}',
      };
    },
  });
  await import('../../ocr/hand-page.js');
  hooks.deregister();
  if (!intercepted) throw new Error('Position map was not disabled');
}
const { createHandwritingReader } = await import('../../ocr/hand-page.js');
const open =
  mode === 'boxes-v0.7'
    ? (await import('./v0.7-reader.mjs')).createHandwritingReader
    : ({ baseline: createReader, sdk: openSdk, sdk64: openSdk }[mode] ?? createHandwritingReader);
// Rebuild each comparison model separately. The default SDK uses the Pages bundle.
async function openDistribution() {
  const root = new URL(
    pen
      ? '../../run/hand-pen' + fold + '/'
      : mode.startsWith('ctc')
        ? '../../run/hand-ctc/'
        : '../../run/hand-refinement/',
    import.meta.url,
  );
  const sdk = await import(new URL('web/reader.mjs', root));
  return sdk.createHandwritingReader((path) => readFile(new URL(path, root)));
}
const run =
  pen || mode.startsWith('refined') || mode.startsWith('ctc')
    ? await openDistribution()
    : await open(readFile);
const subset = mode.startsWith('sdk')
  ? new Set(await penIds(0, mode === 'sdk64'))
  : pen
    ? new Set(await penIds(fold, mode === 'pen64'))
    : mode.endsWith('64')
      ? new Set(await validationIds())
      : null;
const dest = dir + name + '/';
fs.mkdirSync(dest, { recursive: true });

function infer(rgba, w, h) {
  if (mode === 'baseline') {
    try {
      const page = segment(rgba, w, h, { rough: false, threshold: 25, spacing: 1, deskew: true });
      const rows = page.lines.map((row) => run(page, row));
      return {
        text: rows.map((row) => row.map((g) => g.choices[0]).join('')).join('\n'),
        count: page.count,
        pitch: !!page.pitch,
      };
    } catch (e) {
      if (!e.message.includes('2,500')) throw e;
      return { text: '', count: 0, error: 'layout-limit' };
    }
  }
  const result = run(rgba, w, h);
  if (mode === 'boxes' || mode === 'boxes-v0.7' || mode.endsWith('-boxes'))
    return result.lines.map((line) => line.characters.map(({ box }) => box));
  const candidates = result.lines.map((row) => row.characters.map((c) => c.candidates));
  return {
    text: result.text,
    vertical: result.vertical,
    count: candidates.reduce((n, a) => n + a.length, 0),
    candidates,
  };
}

for (let k = +lower; k < +upper; k++) {
  if (subset && !subset.has(k)) continue;
  const loc = dir + 'images/' + k,
    save = dest + k + '.json';
  if (fs.existsSync(save)) continue;
  try {
    fs.writeFileSync(save + '.lock', worker, { flag: 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST') continue;
    throw e;
  }
  try {
    if (fs.existsSync(save)) continue;
    const [w, h] = JSON.parse(fs.readFileSync(loc + '.shape'));
    const data = fs.readFileSync(loc + '.gray');
    if (data.length !== w * h) throw Error('bad bytes');
    const rgba = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = data[i];
      rgba[4 * i + 3] = 255;
    }
    const start = performance.now();
    const output = infer(rgba, w, h);
    fs.writeFileSync(save + '.tmp', JSON.stringify(output));
    fs.renameSync(save + '.tmp', save);
    console.log(worker, k, output.count ?? output.length, Math.round(performance.now() - start));
  } finally {
    fs.unlinkSync(save + '.lock');
  }
}
