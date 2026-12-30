// From the repo root, run python benchmarks/unified/print_inputs.py,
// start a local HTTP server on port 8250, then run this script with Playwright.
// All 18 inputs must match the published RGBA hashes from benchmarks/print.cjs.
// KANA_MODULE can also point at the extracted browser SDK on this server.
const { chromium } = require('playwright');
const { readFileSync, writeFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { join } = require('node:path');

const readJSON = (name) => JSON.parse(readFileSync(name, 'utf8'));
const url = 'http://127.0.0.1:' + (process.env.KANA_PORT || 8250);
const modulePath = process.env.KANA_MODULE || '/unified/kana.js';
const cache = process.env.KANA_CACHE || 'cache';

async function run() {
  const { measure } = await import('../score.mjs');
  const specs = ['pages', 'holdout', 'print-pages'].flatMap((name) =>
    readJSON('benchmarks/' + name + '.json'),
  );
  const samples = ['print-comparison', 'print'].flatMap((name) =>
    readJSON('results/ocr-' + name + '.json').pages.map(({ id, size, sha256 }) => ({
      id,
      size,
      sha256,
      file: name === 'print' ? 'print/' + id + '-' + size : 'comparison/' + id + '-print',
    })),
  );
  assert.equal(samples.length, 18);
  const pages = [];
  const checkpoint = process.env.KANA_CHECKPOINT;
  if (checkpoint && process.argv.includes('--resume')) {
    for (const entry of readJSON(checkpoint)) {
      assert.equal(samples[pages.length].sha256, entry.sha256);
      pages.push(entry);
    }
  }
  let browser, page, version, pixels;
  async function open() {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_BIN,
      args: [
        '--disable-gpu',
        '--no-zygote',
        '--js-flags=--max-old-space-size=160 --max-semi-space-size=2 --optimize-for-size',
      ],
    });
    version = browser.version();
    page = await browser.newPage({ locale: 'ja-JP' });
    await page.route(url + '/input.rgba', (route) => route.fulfill({ body: pixels }));
    await page.goto(url + '/LICENSE.txt');
  }
  try {
    await open();
    for (const { id, size, sha256, file } of samples.slice(pages.length)) {
      const reference = specs.find((s) => s.id === id).lines;
      pixels = readFileSync(join(cache, file + '.rgba'));
      assert.equal(pixels.length, 800 * 1132 * 4);
      assert.equal(createHash('sha256').update(pixels).digest('hex'), sha256);
      for (let retry = 0; ; retry++) {
        try {
          // Only pixels enter the browser. Scoring and per-page identifiers stay in Node.
          const result = await page.evaluate(async (path) => {
            const { recognize } = await import(path);
            const data = new Uint8ClampedArray(await (await fetch('/input.rgba')).arrayBuffer());
            const image = new ImageData(data, 800, 1132);
            const { engine, text, reviewed, suggestions } = await recognize(image, { mode: 'auto' });
            return { engine, text, reviewed, suggestions };
          }, modulePath);
          const { characters, edits } = measure(reference, result.text.split('\n'));
          const entry = {
            id, size, sha256, ...result, characters, edits, cer: edits / characters,
          };
          pages.push(entry);
          if (checkpoint) writeFileSync(checkpoint, JSON.stringify(pages));
          console.error(id, size, result.engine, edits + '/' + characters, 'CER', entry.cer);
          break;
        } catch (error) {
          if (!/crashed|has been closed/.test(error.message) || retry >= 3) throw error;
          console.error('Restarting Chromium after crash on', id, size);
          await browser.close();
          await open();
        }
      }
    }
  } finally {
    await browser?.close();
  }
  const sum = (field) => pages.reduce((n, p) => n + p[field], 0);
  const characters = sum('characters');
  const edits = sum('edits');
  assert.equal(characters, 2395);
  const summary = {
    pages: pages.length,
    routedText: pages.filter((p) => p.engine === 'text').length,
    characters, edits, cer: edits / characters,
  };
  console.log(JSON.stringify({ chromium: version, mode: 'auto', summary, pages }, null, 2));
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
