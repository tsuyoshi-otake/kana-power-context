// Serve the repository root on 127.0.0.1:8250 and use the same Playwright
// installation as tests/demo.cjs. All inputs are generated locally.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = 'http://127.0.0.1:8250/a4.html';
const memo = 'かいものメモ\nトマトとレタス\nハムとチキン\nみかんとレモン';

async function exercise(browser) {
  const page = await browser.newPage({
    locale: 'ja-JP',
    viewport: { width: 1280, height: 920 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if (!r.ok() && r.status() !== 304) errors.push([r.status(), r.url()]);
  });
  const el = (name) => page.locator('#' + name);
  const click = (name) => el(name).click();
  const value = () => el('output').inputValue();
  page.setDefaultTimeout(90000);

  async function ready(label) {
    await page.waitForFunction(() => {
      const state = document.querySelector('#state');
      return state.textContent.includes('認識完了') || state.classList.contains('error');
    });
    assert.match(await el('state').textContent(), /認識完了/);
    assert.match(await el('engine').textContent(), label);
  }
  async function checkLayout() {
    for (const width of [320, 390, 768, 831, 890, 1024, 1280]) {
      await page.setViewportSize({ width, height: 920 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), width);
    }
  }

  await page.goto(base + '#vertical');
  await ready(/手書き・縦書き/);
  assert.equal(await value(), memo);
  assert.ok(await el('context').isHidden());
  const png = await el('photo').evaluate((canvas) => canvas.toDataURL().split(',')[1]);
  await el('file').setInputFiles({
    name: 'memo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await page.waitForFunction(() => document.querySelector('#source').textContent === '入力画像');
  await ready(/自動判定.*手書き・縦書き/);
  assert.equal(await value(), memo);
  assert.ok(await el('memoHint').isHidden());
  await checkLayout();

  // The raw horizontal result can differ from the reference on line 4.
  await click('memoSample');
  await page.waitForFunction(() => document.querySelector('#source').textContent === '実筆の合成メモ');
  await ready(/手書き・横書き/);
  const actual = await value();
  assert.equal(actual.slice(0, -1), memo.slice(0, -1));
  assert.match(await el('sampleFeedback').textContent(), actual === memo ? /一致/ : /4行目/);
  await el('format').selectOption('text');
  await click('run');
  await ready(/A4横書き/);
  assert.equal(await value(), memo);
  assert.ok(await el('context').isVisible());

  await click('printSample');
  await ready(/自動判定.*A4横書き/);
  const printed = await value();
  assert.ok(printed.length > 0);
  await click('copy');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), printed);
  await click('context');
  assert.ok(await el('suggestionBar').isHidden());
  assert.equal(await page.locator('#choices button.suggested').count(), 0);
  await click('context');
  assert.equal(await value(), printed);
  if (await el('nextSuggestion').isVisible()) {
    await click('nextSuggestion');
    assert.equal(await value(), printed);
    await page.locator('#choices button.suggested').click();
    assert.notEqual(await value(), printed);
    await el('choices').locator('button').first().click();
    assert.equal(await value(), printed);
    await el('output').fill(printed + '追記');
    assert.ok(await el('nextSuggestion').isHidden());
    await el('output').fill(printed);

    // A missing optional model must not discard a completed transcription.
    await page.route('**/models/packed/long.kpc', (route) => route.abort());
    await click('run');
    await ready(/自動判定.*A4横書き/);
    assert.equal(await value(), printed);
    assert.ok(await el('reviewNote').isVisible());
    assert.match(await el('reviewNote').textContent(), /再判定/);
    await page.unroute('**/models/packed/long.kpc');
  }
  await checkLayout();

  await click('formSample');
  await ready(/帳票/);
  await el('format').selectOption('auto');
  await click('run');
  await ready(/自動判定.*帳票/);
  assert.ok(await el('context').isHidden());
  assert.ok(await el('suggestionBar').isHidden());
  assert.match(await el('arithmetic').textContent(), /一致/);
  const [csv] = await Promise.all([page.waitForEvent('download'), click('csv')]);
  assert.equal(csv.suggestedFilename(), 'kana-ocr.csv');
  await checkLayout();

  await click('run');
  await click('cancel');
  assert.equal(await el('state').textContent(), '中止しました');
  assert.deepEqual(errors, []);
  await page.close();
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
  try {
    await exercise(browser);
    console.log('Unified document demo passed');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
