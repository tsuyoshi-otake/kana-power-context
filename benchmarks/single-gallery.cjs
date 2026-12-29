// Capture the public UI and its unedited Wasm output, using the same local server as gallery.cjs.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');

async function capture() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_BIN,
    headless: true,
  });
  try {
    const page = await browser.newPage({
      locale: 'ja-JP',
      viewport: { width: 1280, height: 950 },
      deviceScaleFactor: 1.25,
    });
    await page.goto('http://127.0.0.1:8250/');
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => document.querySelector('#method').textContent === '画像のみ');
    const text = page.locator('#sentence');
    const waitFor = (ch) =>
      page.waitForFunction(
        (expected) =>
          document.querySelector('#glyph').textContent === expected &&
          !document.querySelector('#commit').disabled,
        ch,
      );
    assert.equal(await text.inputValue(), '');
    for (const ch of 'あの山') {
      await page.getByRole('button', { name: '見本 ' + ch, exact: true }).click();
      await waitFor(ch);
      await page.locator('#commit').click();
      assert.equal(await page.locator('#glyph').textContent(), '');
    }
    await page.locator('#period').click();
    assert.equal(await text.inputValue(), 'あの山。');
    await page.getByRole('button', { name: '見本 あ', exact: true }).click();
    await waitFor('あ');
    assert.equal(await text.inputValue(), 'あの山。');
    assert.equal(await page.locator('#method').textContent(), '画像のみ');
    assert.equal(await page.locator('#choices button').count(), 5);
    const { y, height } = await page.locator('.caption').boundingBox();
    mkdirSync('docs', { recursive: true });
    await page.screenshot({
      path: 'docs/ocr-single.png',
      clip: { x: 0, y: 0, width: 1280, height: Math.ceil(y + height + 18) },
    });
    await page.locator('#roughExample').click();
    await waitFor('ね');
    await page.locator('#roughMode').uncheck();
    await waitFor('高');
    await page.locator('#roughMode').check();
    await waitFor('ね');
    assert.equal(await text.inputValue(), 'あの山。');
    await page.locator('.panels').screenshot({ path: 'docs/ocr-rough.png' });
    await page.locator('#roughMode').uncheck();
    await page.locator('#inkMode').click();
    await waitFor('む');
    await page.locator('#inkAnswer').click();
    await page.mouse.move(0, 0);
    await page.locator('.panel.input').screenshot({ path: 'docs/ocr-handwriting.png' });
  } finally {
    await browser.close();
  }
}
capture().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
