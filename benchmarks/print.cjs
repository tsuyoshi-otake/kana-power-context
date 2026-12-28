// Exercise the actual browser file input. The expected text is used only
// by the scorer in Node. Pixel hashes refer to the decoded RGBA image.
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');

async function run() {
  const { measure } = await import('./score.mjs');
  const samples = [];
  if (process.argv.includes('--previous')) {
    for (const report of ['comparison', 'holdout']) {
      const { pages } = JSON.parse(readFileSync('results/ocr-' + report + '.json'));
      for (const p of pages.filter((p) => p.kind === 'print'))
        samples.push({
          id: p.id,
          size: 39,
          reference: p.reference,
          file: 'comparison/' + p.id + '-print',
          previous: p,
        });
    }
  } else {
    for (const size of [39, 35, 32])
      for (const { id, lines, size: fixed } of JSON.parse(readFileSync('benchmarks/print-pages.json')))
        if (!fixed || fixed === size)
          samples.push({ id, size, reference: lines, file: 'print/' + id + '-' + size });
  }
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN, headless: true });
  try {
    const page = await browser.newPage({ locale: 'ja-JP' });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const ready = () =>
      page.waitForFunction(
        () =>
          document.querySelector('#output').getAttribute('aria-busy') === 'false' &&
          document.querySelector('#state').textContent.includes('認識完了'),
        null,
        { timeout: 150000 },
      );
    await page.goto('http://127.0.0.1:8250/a4.html');
    await ready();
    const pages = [];
    for (const { id, size, reference, file, previous } of samples) {
      const rgba = readFileSync('cache/' + file + '.rgba');
      const sha256 = createHash('sha256').update(rgba).digest('hex');
      assert.equal(rgba.length, 800 * 1132 * 4);
      const png = await page.evaluate((data) => {
        const c = document.createElement('canvas');
        c.width = 800;
        c.height = 1132;
        const pixels = Uint8ClampedArray.from(atob(data), (ch) => ch.charCodeAt(0));
        c.getContext('2d').putImageData(new ImageData(pixels, c.width, c.height), 0, 0);
        return c.toDataURL().split(',')[1];
      }, rgba.toString('base64'));
      await page.setInputFiles('#file', {
        name: 'input.png',
        mimeType: 'image/png',
        buffer: Buffer.from(png, 'base64'),
      });
      await page.waitForFunction(
        () => document.querySelector('#output').getAttribute('aria-busy') === 'true',
      );
      await ready();
      const hash = await page.evaluate(async () => {
        const photo = document.querySelector('#photo');
        const pixels = photo.getContext('2d').getImageData(0, 0, photo.width, photo.height).data;
        const bytes = await crypto.subtle.digest('SHA-256', pixels);
        return Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, '0')).join('');
      });
      assert.equal(hash, sha256, 'Displayed pixels differ from input');
      const kana = (await page.locator('#output').inputValue()).split('\n');
      const score = measure(reference, kana);
      if (previous) {
        assert.equal(previous.sha256, sha256);
        assert.deepEqual(kana, previous.kana, 'Node and browser disagree on ' + id);
      }
      pages.push({ id, size, sha256, ...score, kana });
      console.error(id, size, score);
    }
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ chromium: browser.version(), pages }, null, 2));
  } finally {
    await browser.close();
  }
}
run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
