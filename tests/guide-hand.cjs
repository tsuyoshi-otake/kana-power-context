// Start a local server at the repository root on port 8250. The HTML sample is
// served in memory next to an unmodified copy of the ZIP the user downloads.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { tmpdir } = require('node:os');
const base = 'http://127.0.0.1:8250/';
const memo = 'かいものメモ\nトマトとレタス\nハムとチキン\nみかんとレモン';

async function test() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
  const folder = await fs.mkdtemp(path.join(tmpdir(), 'kana-guide-'));
  const page = await browser.newPage({ locale: 'ja-JP', viewport: { width: 1280, height: 880 } });
  page.setDefaultTimeout(90000);
  const errors = [];
  const assets = new Set();
  page.on('request', (r) => assets.add(new URL(r.url()).pathname));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if ((!r.ok() && r.status() !== 304) || !r.url().startsWith(base)) errors.push(r.url());
  });
  const el = (id) => page.locator('#' + id);
  const ready = () =>
    page.waitForFunction(() => document.querySelector('#state').textContent.includes('認識完了'));
  const visible = async () =>
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      page.url(),
    );
  try {
    await page.goto(base + 'hand.html#vertical');
    await page.waitForFunction(() =>
      document.querySelector('#status').textContent.includes('完了'),
    );
    const out = page.locator('textarea');
    assert.equal(await out.inputValue(), memo);
    assert.equal(await el('mode').inputValue(), 'hybrid');
    assert.match(await el('sampleFeedback').textContent(), /一致しました/);
    assert.ok(assets.has('/models/recheck9/seq0.bin'));
    assert.ok(assets.has('/sdk/hand/web/reader.mjs'));
    await el('boxes').click();
    await out.selectText();
    await out.evaluate((node) => node.setSelectionRange(15, 16));
    await page.getByText('3行目・1文字目「ハ」').waitFor();
    if (process.env.KANA_GALLERY) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.mouse.move(5, 5);
      const rect = await page.locator('main .grid').boundingBox();
      await page.screenshot({
        path: 'docs/ocr-hand-page.png',
        fullPage: true,
        clip: { x: 0, y: 0, width: 1280, height: Math.ceil(rect.y + rect.height + 12) },
      });
    }
    await el('try-horizontal').click();
    await page.waitForFunction(() =>
      document.querySelector('#count').textContent.includes('横書き'),
    );
    // Chromium reads the final ン as ノ with the release model. Keep the raw OCR
    // visible and compare it with the reference instead of replacing the output.
    const actual = await out.inputValue();
    assert.equal(actual.slice(0, -1), memo.slice(0, -1));
    assert.ok(['ン', 'ノ'].includes(actual.at(-1)));
    assert.equal(await el('reference').textContent(), memo);
    assert.match(
      await el('sampleFeedback').textContent(),
      actual === memo ? /一致しました/ : /4行目です/,
    );
    assert.equal(await el('try-horizontal').getAttribute('aria-pressed'), 'true');
    await el('mode').selectOption('direct');
    await el('again').click();
    await page.waitForFunction(() =>
      document.querySelector('#status').textContent.includes('完了 · 全文・行ごとに読む'),
    );
    assert.ok((await out.inputValue()).length);
    assert.equal(await el('try-horizontal').getAttribute('aria-pressed'), 'true');
    await out.fill('edited');
    page.once('dialog', (d) => d.dismiss());
    await el('try-vertical').click();
    assert.equal(await out.inputValue(), 'edited');
    console.log('Verified orientation switch, linked glyph and edited text protection');
    await page.goto(base + 'developer.html#hand');
    await ready();
    assert.equal(await el('result').textContent(), memo);
    assert.ok((await el('snippet').textContent()).includes('createHandwritingReader'));
    const image = Buffer.from(
      await page.locator('#image canvas').evaluate((c) => c.toDataURL().split(',')[1]),
      'base64',
    );
    await el('json').click();
    const data = JSON.parse(await el('result').textContent());
    assert.ok(data.vertical && data.lines[0].characters[0].box.width > 0);
    assert.equal(data.lines[0].characters[0].text, 'か');
    await el('html').click();
    const html = await el('snippet').textContent();
    const downloaded = page.waitForEvent('download');
    await el('downloadHand').click();
    const zip = await downloaded;
    assert.equal(zip.suggestedFilename(), 'kana-power-hand.zip');
    execFileSync('unzip', ['-q', await zip.path(), '-d', folder]);
    assert.equal((await fs.readdir(folder)).join(''), 'kana-power-hand');
    console.log('Hand mode returns text, direction, boxes and a valid download');
    await page.route(base + 'example-check/**', async (route) => {
      const leaf = new URL(route.request().url()).pathname.slice('/example-check/'.length);
      if (leaf === 'index.html')
        return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
      assert.ok(leaf.startsWith('kana-power-hand/') && !leaf.includes('..'));
      await route.fulfill({
        path: path.join(folder, leaf),
        contentType: leaf.endsWith('.mjs')
          ? 'text/javascript'
          : leaf.endsWith('.wasm')
            ? 'application/wasm'
            : 'application/octet-stream',
      });
    });
    await page.goto(base + 'example-check/index.html');
    await el('file').setInputFiles({ name: 'memo.png', mimeType: 'image/png', buffer: image });
    await page.waitForFunction(() => !document.querySelector('#file').disabled);
    assert.equal(await el('out').textContent(), memo);
    console.log('Copied HTML runs against the extracted ZIP');
    for (const file of ['', 'a4.html#form', 'hand.html', 'developer.html#hand']) {
      await page.goto(base + file);
      if (file.startsWith('developer') || file.startsWith('a4')) await ready();
      for (const width of [320, 390, 768, 1024, 1280]) {
        await page.setViewportSize({ width, height: 880 });
        await visible();
      }
    }
    for (const mode of ['single', 'context', 'form', 'text', 'auto', 'hand']) {
      await page.locator('[data-mode="' + mode + '"]').click();
      await ready();
      assert.ok((await el('result').textContent()).length);
      assert.equal(
        await el('directory').textContent(),
        mode === 'single' ? 'kana-single' : mode === 'hand' ? 'kana-power-hand' : 'kana-ocr',
      );
    }
    assert.deepEqual(errors, []);
    console.log('All four pages fit 320–1280px, all six guide modes work');
  } finally {
    await browser.close();
    await fs.rm(folder, { recursive: true, force: true });
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
