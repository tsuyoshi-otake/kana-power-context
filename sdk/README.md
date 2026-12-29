# Kana Power Context をWebアプリに組み込む

画像を `recognize()` に渡すと、認識結果を返すブラウザ用のJavaScriptライブラリです。TypeScript用の型定義も同梱しています。APIキーや外部CDN、推論サーバーは不要です。

[開発ガイドとSDKのダウンロード](https://tsuyoshi-otake.github.io/kana-power-context/developer.html) · [動作サンプル](https://tsuyoshi-otake.github.io/kana-power-context/example.html) · [評価条件](https://github.com/tsuyoshi-otake/kana-power-context#a4全文ocrと帳票)

モデルの合計は1文字の画像だけで **0.89 MB**、前後の文字を指定すると **1.43 MB**、A4の横書きで **1.89 MB** です。帳票の英数字を含めると **1.90 MB** です。

フル版のZIPは約3.02 MBです。1文字用とA4用の画像モデルを別々に同梱し、実行時には選んだモードの重みだけを読み込みます。画像1文字だけを扱う場合は[開発ガイド](https://tsuyoshi-otake.github.io/kana-power-context/developer.html)から1文字専用SDK（ZIPで1 MB未満）も入手できます。

**静的ファイルの配信**　フォルダの構成を保ったまま配信してください。`models/packed/*.kpc` はブラウザが可逆展開します。未知の拡張子が拒否されるサーバーでは `.kpc` のMIMEタイプを `application/octet-stream` に設定します。

縦書きや横書きの手書き写真には別パッケージの[手書き原稿版](https://tsuyoshi-otake.github.io/kana-power-context/developer.html#hand)を使います。行ごとの文字枠と候補も確認できます。

## まず見本を動かす

1. 開発ガイドからZIPを取得して展開します。
2. `kana-ocr` フォルダの**親**で以下を実行します。既存のWebサーバーでも動きます。

```sh
python -m http.server 8000 --bind 127.0.0.1
```

3. [組み込み例を開きます](http://localhost:8000/kana-ocr/example.html)。種類と画像を選び、読み取ると本文とJSONを確認できます。1文字だけの画像は「1文字」を選びます。

## 自分のページから呼ぶ

展開した `kana-ocr/` をそのまま静的ファイルの公開先にコピーしてください。例えば `public/kana-ocr/kana.js` と `public/index.html` を配置します。下記は `index.html` の全内容です。

```html
<!doctype html>
<meta charset="utf-8">
<input id="file" type="file" accept="image/png,image/jpeg,image/webp">
<pre id="output"></pre>
<script type="module">
  import { recognize } from './kana-ocr/kana.js';
  const output = document.querySelector('#output');
  document.querySelector('#file').onchange = async ({ target }) => {
    const file = target.files[0];
    if (!file) return;
    target.disabled = true;
    output.textContent = '認識中…';
    try {
      const result = await recognize(file);
      output.textContent = result.text;
    } catch (error) {
      output.textContent = error.message;
    } finally {
      target.disabled = false;
    }
  };
</script>
```

`recognize(source, options?)` はPromiseを返します。画像はFile、画像のMIMEタイプ付きBlob、Canvas、OffscreenCanvas、ImageBitmap、ImageData、読み込み済みのimg要素を渡せます。写真はJPEG・PNG・WebPなどの静止画を使ってください。PDF、SVGファイル、画像URL文字列には対応していません。透過部分は白で合成します。

## 用途別の戻り値

| 入力 | mode | 結果の使い方 |
|---|---|---|
| 文章か表か分からない画像 | `auto`（省略時） | `kind` が `text` または `form`。1文字用は明示的に指定 |
| 切り抜いた漢字・かな1文字 | `single` | `text` が先頭候補、`candidates` が候補の配列、`plain` が文脈補正前の文字 |
| 横書きの文章 | `text` | `text` は改行区切り。各行の `lines[i].characters[j]` に文字、候補、座標 |
| 罫線付きの帳票 | `form` | `text` はタブ区切り。ほかに `csv`、`blocks`、金額の検算結果 `checks` |

### 手書き入力を文字にする

```js
const result = await recognize(canvas, { mode: 'single', left: '富士', right: 'に登る' });
console.log(result.text, result.candidates);
```

`left` と `right` は任意で、直前・直後の各4文字までを使います。白地の黒文字が標準です。黒地の白文字は `invert: true` を指定します。

### 走り書きを読み直す

`rough: true` で、候補が競る字を左右に傾けた画像でも判定します。横書きでは、隣の字につながる細い線も切り分けます。1文字用のZIPでも利用できます。通常はオフです。追加のモデルは不要ですが、対象の文字は最大4回追加で判定します。線が太く重なった字や省略した字は読み違えることがあります。

```js
const one = await recognize(canvas, { mode: 'single', rough: true });
const memo = await recognize(file, { mode: 'text', rough: true });
```

`auto` で横書きと判定した場合も有効です。帳票には適用しません。 `plain` は走り書き補正を適用した後、文脈を使う前の候補です。

### 本文と位置を取得する

```js
const result = await recognize(file, {
  mode: 'text',
  onProgress: (done, total) => console.log(done, total)
});
for (const line of result.lines) {
  for (const ch of line.characters) {
    console.log(ch.text, ch.box, ch.candidates);
  }
}
```

`box` は左上が原点の `{ x, y, width, height }` です。画像の向きとサイズを調整した後のピクセル座標で、帳票も同じです。幅300pxのプレビューに重ねるときは全座標に `300 / result.width` を掛けます。長辺の上限は1文字が1,600px、文章・帳票が2,800pxです。文章・帳票はさらに640万画素以内に縮小します。

横書き文では `deskew`（傾き補正）と `context`（文脈補正）が標準で有効です。`context: false` なら各文字の `plain` を本文に採用します。`spacing` は文字幅の倍率で0.65〜1.4（標準1）、`threshold` は濃さのしきい値で1〜254の整数（薄い14、標準25、濃い50）。表を誤検出した場合は `mode: 'text'` で再試行してください。

### 帳票から表やCSVを取り出す

```js
const result = await recognize(file, { mode: 'form' });
const tables = result.blocks.filter(block => block.kind === 'table');
const rows = tables.flatMap(table => table.rows.map(row => row.map(cell => cell.text)));
console.table(rows);
console.log(result.csv, result.checks.filter(check => !check.ok));
```

`block.kind` は表なら `table`、表外の行なら `line` です。各セルは `text`、`box`、見出しかどうかの `field`、手作業での確認を要する `manual`、確認の目安 `confidence` を持ちます。confidenceは正解確率ではありません。CSVとタブ区切りの出力では数式に見える値の先頭にアポストロフィを加えます。生の値は `cell.text` にあります。

`checks` は読み取れた単価・数量・金額などの整合性を調べます。空配列は検算対象なしです。計算が一致しても、転記の前に原本と照合してください。

## 中止とエラー処理

```js
const controller = new AbortController();
cancelButton.onclick = () => controller.abort();
try {
  const result = await recognize(file, { signal: controller.signal });
  console.log(result.text);
} catch (error) {
  if (error.name !== 'AbortError') console.error(error.message);
}
```

画像を読めない、文字を検出できない、帳票指定で表がない、モデルを取得できない場合などはPromiseが失敗します。読み取り中の中止にはAbortSignalが使えます。複数枚を処理する場合は1枚ずつ `await` するとピークメモリを抑えられます。

## TypeScriptと配信設定

- `kana.js` と同じ場所に `kana.d.ts` があります。静的配信での利用を想定しています。フレームワークからはブラウザ側で同じオリジンのURLを参照し、バンドル時にWorkerやモデルの相対位置が変わらないようにしてください。
- HTTPSまたはlocalhostで配信します。HTMLのダブルクリック（file://）では動作しません。ES Modules、Web Worker、WebAssembly SIMD、DecompressionStream、Web Crypto、createImageBitmapが必要です。Node.js上で動かす推論APIではありません。
- `web/`、`ocr/`、`data/`、`models/packed/` 内のファイルを移動せず、.jsはJavaScriptとして、.wasmと.kpcはバイナリのまま配信してください。モデル取得エラーでは、開発者ツールのNetworkで404やHTMLへのリダイレクトがないかを確認してください。
- 画像は端末内で処理し、コードとモデルを配信元から取得します。重みの復元にはJavaScriptの64ビット整数オーバーフロー、畳み込みには同梱のWebAssembly SIMDを使います。`web/conv.wasm` 単体ではOCRを実行できません。

## 商用利用

本プロジェクトのコードと自作重みはApache License 2.0で商用利用できます。再配布時は同梱のLICENSE.txt、NOTICE.txt、該当する帰属表示を保持し、変更したファイルに変更の旨を明記してください。第三者の素材には各提供者の条件があります。詳細は[商用利用と再配布](https://github.com/tsuyoshi-otake/kana-power-context#商用利用と再配布)をご覧ください。
