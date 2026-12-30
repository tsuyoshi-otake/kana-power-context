// Run with Playwright against the local demo as described in benchmarks/README.md.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = 'http://127.0.0.1:8250/';

async function exercise(browser, width) {
  const mobile = width < 600;
  const page = await browser.newPage({
    locale: 'ja-JP',
    viewport: { width, height: mobile ? 844 : 900 },
    deviceScaleFactor: !mobile && process.env.KANA_GALLERY ? 1.25 : 1,
    isMobile: mobile,
    hasTouch: mobile,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const errors = [],
    models = [];
  page.setDefaultTimeout(15000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if (!r.ok() && r.status() !== 304) errors.push([r.status(), r.url()]);
    if (r.url().endsWith('.kpc')) models.push(r.url());
  });
  const el = (id) => page.locator('#' + id);
  const click = (id) => (mobile ? el(id).tap() : el(id).click());
  const current = () => el('sentence').inputValue();
  const wait = (ch) =>
    page.waitForFunction(
      (expected) =>
        !document.querySelector('#commit').disabled &&
        (!expected || document.querySelector('#glyph').textContent === expected),
      ch,
    );
  const sample = async (ch) => {
    await page.getByRole('button', { name: '見本 ' + ch, exact: true }).click();
    await wait(ch);
  };
  await page.goto(base);
  await wait('あ');
  assert.equal(await current(), '');
  assert.equal(models.length, 3);
  // Samples use the photo pipeline. Hiding or revealing the answer doesn't change recognition.
  assert.equal(await el('inkStrip').locator('img').count(), 0);
  await click('inkMode');
  await wait('む');
  assert.equal(await el('inkStrip').locator('img').count(), 12);
  assert.equal(await el('inkAnswer').textContent(), '正解を見る');
  await el('inkStrip').locator('button').nth(10).click();
  await wait('丁');
  await click('inkAnswer');
  assert.equal(await el('inkAnswer').textContent(), '正解は「フ」');
  assert.equal(await el('glyph').textContent(), '丁');
  assert.match(await el('inkOriginal').getAttribute('href'), /0622_07\.png$/);
  await click('roughMode');
  await wait('フ');
  assert.equal(await current(), '');
  await click(mobile ? 'quickAdd' : 'commit');
  await wait('ツ');
  assert.equal(await current(), 'フ');
  assert.equal(await el('inkAnswer').textContent(), '正解を見る');
  await click('roughMode');
  await wait('シ');
  await click('inkNext');
  await wait('む');
  await click('inkPrev');
  await wait('シ');
  await click('removeLast');
  await click('drawMode');
  await wait('あ');
  assert.equal(await current(), '');
  assert.equal(models.length, 3);
  // Switch modes on the same raster. The worker must not reuse the previous ranking.
  await click('roughExample');
  await wait('ね');
  assert.ok(await el('roughMode').isChecked());
  await click('roughMode');
  await wait('高');
  await click('roughMode');
  await wait('ね');
  assert.equal(models.length, 3);
  await click(mobile ? 'quickAdd' : 'commit');
  assert.equal(await current(), 'ね');
  await click('roughMode');
  await click('removeLast');
  await sample('あ');
  await el('choices').locator('button').nth(1).click();
  const alt = await el('glyph').textContent();
  assert.notEqual(alt, 'あ');
  assert.equal(await el('quickAdd').textContent(), '「' + alt + '」を追加');
  assert.equal(await current(), '');
  await click(mobile ? 'quickAdd' : 'commit');
  assert.equal(await current(), alt);
  assert.ok(await el('commit').isDisabled());
  await click('removeLast');
  await sample('あ');
  await click(mobile ? 'quickAdd' : 'commit');
  await sample('の');
  await click('commit');
  await sample('山');
  assert.equal(models.length, 3);
  await click('useSentence');
  await page.waitForFunction(() => document.querySelector('#method').textContent === '文脈で補正');
  assert.equal(await el('left').inputValue(), 'あの');
  assert.equal(models.length, 6);
  await click('resetContext');
  await wait('山');
  await click('commit');
  await click('period');
  if (process.env.KANA_GALLERY && !mobile) {
    await sample('あ');
    await page.mouse.move(5, 5);
    await page.evaluate(() => window.scrollTo(0, 0));
    const panels = await page.locator('.panels').boundingBox();
    await page.screenshot({
      path: 'docs/ocr-single.png',
      fullPage: true,
      clip: { x: 0, y: 0, width, height: Math.ceil(panels.y + panels.height + 56) },
    });
  }
  await click('printMode');
  await wait();
  assert.equal(await el('printText').inputValue(), 'ニ');
  assert.equal(await el('size').textContent(), '0.88 MB');
  assert.ok(await el('penOptions').isHidden());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.KANA_GALLERY && !mobile) {
    await page.mouse.move(5, 5);
    await page.evaluate(() => window.scrollTo(0, 0));
    const panels = await page.locator('.panels').boundingBox();
    await page.screenshot({
      path: 'docs/ocr-print.png',
      fullPage: true,
      clip: { x: 0, y: 0, width, height: Math.ceil(panels.y + panels.height + 56) },
    });
  }
  await page.getByRole('button', { name: '印字見本 ガ', exact: true }).click();
  await wait('ガ');
  await click(mobile ? 'quickAdd' : 'commit');
  assert.equal(await current(), 'あの山。ガ');
  assert.equal(await el('printText').inputValue(), 'エ');
  await click('removeLast');
  await el('printFace').selectOption('1');
  await click('printBold');
  await el('printText').fill('');
  assert.ok(await el('commit').isDisabled());
  await el('printText').fill('山');
  await wait('山');
  await el('left').fill('富士');
  await wait('山');
  assert.match(await el('printNote').textContent(), /文脈補正中/);
  await click('resetContext');
  await wait('山');
  assert.equal(models.length, 6);
  await click('drawMode');
  await click('newLine');
  assert.equal(await current(), 'あの山。\n');
  await click('copyAll');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), await current());
  await page.reload();
  await wait('あ');
  await click('clear');
  assert.equal(await current(), 'あの山。\n');
  await el('sentence').fill('文𠮷は\u3099');
  assert.equal(await el('count').textContent(), '3文字');
  await click('removeLast');
  assert.equal(await current(), '文𠮷');
  await click('removeLast');
  await click('comma');
  await click('clearAll');
  assert.equal(await current(), '');
  await click('clearAll');
  assert.equal(await current(), '文、');

  // Draw three separate strokes. No intermediate prediction enters the text.
  await el('pad').scrollIntoViewIfNeeded();
  const box = await el('pad').boundingBox();
  const point = ([x, y]) => [
    box.x + box.width / 2 + ((x - 160) * box.height) / 320,
    box.y + (y * box.height) / 320,
  ];
  for (const [from, ...points] of [
    [
      [155, 44],
      [155, 244],
    ],
    [
      [67, 119],
      [68, 248],
      [250, 241],
    ],
    [
      [252, 114],
      [250, 262],
    ],
  ]) {
    await page.mouse.move(...point(from));
    await page.mouse.down();
    for (const xy of points) await page.mouse.move(...point(xy), { steps: 5 });
    await page.mouse.up();
  }
  await wait('山');
  assert.equal(await current(), '文、');
  await click('commit');
  assert.equal(await current(), '文、山');

  // The same photo stays available for the next crop.
  const bytes = await page.evaluate(async () => {
    const { drawSample } = await import('./web/samples.js');
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 320;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 640, 320);
    drawSample(ctx, 'あ', 320);
    ctx.translate(320, 0);
    drawSample(ctx, '山', 320);
    return c.toDataURL().split(',')[1];
  });
  await el('file').setInputFiles({
    name: 'two.png',
    mimeType: 'image/png',
    buffer: Buffer.from(bytes, 'base64'),
  });
  await el('photoCanvas').waitFor({ state: 'visible' });
  for (const [i, ch] of ['あ', '山'].entries()) {
    await el('photoCanvas').scrollIntoViewIfNeeded();
    const r = await el('photoCanvas').boundingBox();
    await page.mouse.move(r.x + (i * r.width) / 2 + 1, r.y + 2);
    await page.mouse.down();
    await page.mouse.move(r.x + ((i + 1) * r.width) / 2 - 1, r.y + r.height - 2, { steps: 5 });
    await page.mouse.up();
    await wait(ch);
    await click('commit');
    assert.ok(await el('photoCanvas').isVisible());
  }
  assert.equal(await current(), '文、山あ山');
  await click('clearAll');
  await page.reload();
  await wait('あ');
  assert.equal(await current(), '');
  await click('tryContext');
  await wait('山');
  assert.equal(await el('size').textContent(), '1.42 MB');
  assert.equal(await current(), '');
  await click('how');
  await page.locator('[data-byte="64"]').click();
  assert.ok(
    await el('values')
      .locator('div')
      .evaluateAll(
        (rows) => rows.length === 10 && rows.every((r) => r.lastChild.textContent === '0'),
      ),
  );
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.goto(base + '#print');
  await page.reload();
  await wait();
  assert.equal(await el('printMode').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Single demo passed at ' + width + 'px');
}
async function exerciseMemo(browser) {
  const page = await browser.newPage({ locale: 'ja-JP', viewport: { width: 390, height: 844 } });
  const el = (id) => page.locator('#' + id);
  const waitForMemo = () =>
    page.waitForFunction(
      () =>
        document.querySelector('#source').textContent === '実筆の合成メモ' &&
        document.querySelector('#state').textContent.includes('認識完了'),
    );
  await page.goto(base + 'a4.html#memo');
  await waitForMemo();
  assert.equal(
    await el('output').inputValue(),
    'かいものメモ\nトマトとレタス\nハムとチキン\nみかんとレモン',
  );
  assert.equal(await el('memoHint').getAttribute('open'), null);
  await el('memoHint').locator('summary').click();
  assert.ok(await el('memoHint').locator('p').isVisible());
  await el('sample').click();
  assert.ok(await el('memoHint').isHidden());
  await el('memoSample').click();
  await waitForMemo();
  assert.equal(await el('memoHint').getAttribute('open'), null);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.close();
  console.log('Assembled memo passed at 390px');
}

async function check() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_BIN,
    headless: true,
  });
  try {
    await exercise(browser, 1280);
    await exercise(browser, 390);
    await exerciseMemo(browser);
  } finally {
    await browser.close();
  }
}
check().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
