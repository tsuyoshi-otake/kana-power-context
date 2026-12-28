// Render the public demo locally. Only pixels cross the file input. Read
// the unedited OCR output before laying it out for the README.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { readFileSync, mkdirSync } = require('node:fs');
const { createHash } = require('node:crypto');
const base = 'http://127.0.0.1:8250/a4.html';

async function gallery() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN, headless: true });
  try {
    const page = await browser.newPage({ locale: 'ja-JP', viewport: { width: 1600, height: 1360 } });
    await page.goto(base + '#form');
    const complete = () =>
      page.waitForFunction(
        () => document.querySelector('#state').textContent.includes('認識完了'),
        null,
        { timeout: 120000 },
      );
    await complete();
    const report = await page.evaluate(() => ({
      table: document
        .querySelector('#output')
        .value.split('\n')
        .map((r) => r.split('\t')),
      check: document.querySelector('#arithmetic').textContent,
      source: document.querySelector('#photo').toDataURL(),
    }));
    assert.match(report.check, /計算が一致/);
    const sample = JSON.parse(readFileSync('results/ocr-comparison.json', 'utf8')).pages.find(
      (p) => p.kind === 'pen' && p.id === 'letter',
    );
    const raw = readFileSync('cache/comparison/letter-pen.rgba');
    assert.equal(createHash('sha256').update(raw).digest('hex'), sample.sha256);
    const source = await page.evaluate((encoded) => {
      const c = document.createElement('canvas');
      c.width = 800;
      c.height = 1132;
      const pixels = Uint8ClampedArray.from(atob(encoded), (x) => x.charCodeAt(0));
      c.getContext('2d').putImageData(new ImageData(pixels, c.width, c.height), 0, 0);
      return c.toDataURL();
    }, raw.toString('base64'));
    await page.setInputFiles('#file', {
      name: 'letter.png',
      mimeType: 'image/png',
      buffer: Buffer.from(source.split(',')[1], 'base64'),
    });
    await page.waitForFunction(() => document.querySelector('#source').textContent === '入力画像');
    await complete();
    const lines = (await page.locator('#output').inputValue()).split('\n');
    assert.deepEqual(lines, sample.kana);
    const card = await browser.newPage({
      viewport: { width: 1600, height: 1360 },
      deviceScaleFactor: 1,
      locale: 'ja-JP',
    });
    await card.setContent(
      '<meta charset=utf-8><main><section><header>入力画像<small></small></header><div class="paper"><img></div></section><section><header>OCR結果<small></small></header><div id="read"></div></section></main>',
    );
    await card.addStyleTag({ content: readFileSync('benchmarks/gallery.css', 'utf8') });
    mkdirSync('docs', { recursive: true });
    for (const kind of ['form', 'letter']) {
      await card.evaluate(
        async ({ kind, report, source, lines }) => {
          const el = (s) => document.querySelector(s);
          const add = (parent, tag, text) => {
            const node = document.createElement(tag);
            node.textContent = text;
            parent.append(node);
            return node;
          };
          const form = kind === 'form';
          el('main').className = kind;
          const img = el('img');
          img.src = form ? report.source : source;
          await img.decode();
          el('section:first-child small').textContent = form ? '見積書の見本' : '合成手書き';
          const body = el('#read');
          body.replaceChildren();
          if (form) {
            const [[title], header, ...rows] = report.table;
            el('section:last-child small').textContent = '表を復元';
            add(body, 'h2', title);
            const table = add(body, 'table', '');
            const tr = table.insertRow();
            for (const label of header) add(tr, 'th', label);
            for (const line of rows) {
              const row = table.insertRow();
              const values = line.filter(Boolean);
              if (values.length === 2) {
                row.className = 'sum';
                add(row, 'td', values[0]).colSpan = header.length - 1;
                add(row, 'td', values[1]);
              } else for (const c of values) add(row, 'td', c);
            }
            add(body, 'p', '✓　' + report.check.split('　')[0]);
          } else {
            el('section:last-child small').textContent =
              lines.length + '行・' + [...lines.join('')].length + '文字';
            for (const line of lines) add(body, 'div', line);
          }
          await document.fonts.ready;
        },
        { kind, source, report, lines },
      );
      await card.locator('main').screenshot({ path: 'docs/ocr-' + kind + '.png' });
    }
  } finally {
    await browser.close();
  }
}
gallery().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
