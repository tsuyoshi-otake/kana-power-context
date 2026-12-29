# Kana Power Context • 手書き原稿版

縦書きと横書きのどちらか一方向で書かれた日本語の手書き原稿を、端末内で読み取ります。試作版です。連続した筆跡、数式、英小文字、罫線、混在レイアウトは苦手です。重要な数値や固有名詞は原稿と照合してください。

## ブラウザで試す

ZIPを展開し、index.html のある場所で次のコマンドを実行します。Python の標準機能だけを使います。

```sh
python -m http.server 8000 --bind 127.0.0.1
```

[デモを開く](http://127.0.0.1:8000/) と、写真の選択・貼り付け・撮影、テキストの編集と保存ができます。長辺は最大1,600ピクセルに縮小します。画像を外部に送信しません。終了は Ctrl+C です。公開環境では HTTPS を使ってください。

## JavaScript から使う

```js
import { createHandwritingReader } from './web/reader.mjs';
const recognize = await createHandwritingReader();
const { data, width, height } = canvas.getContext('2d')
  .getImageData(0, 0, canvas.width, canvas.height);
const page = recognize(data, width, height);
console.log(page.vertical, page.text, page.lines);
```

Node.js 22 以降では、展開先を作業ディレクトリにして `createHandwritingReader(readFile)` に `node:fs/promises` の readFile を渡します。入力は8ビットRGBAで各辺8px以上、合計650万画素以下です。推論は同期処理です。画面を止めない使い方は worker.mjs を参照してください。候補の confidence は正解確率を表しません。

## 容量と処理

11～20乗の下位64ビットを符号付き整数として重みに変換します。5個のKPCファイルと英数字用の埋め込み重み、文字表、Wasm、コード、デモ、ライセンスを合わせて展開時に2,000,000バイト以内です。実行時には各重みを展開するため、これより多くのメモリが必要です。

[元リポジトリ](https://github.com/tsuyoshi-otake/kana-power-context) の v0.5.0 から派生した実験版です。同梱の LICENSE.txt、NOTICE.txt、data/TATOEBA-AUTHORS.txt を参照してください。評価用の画像・正解文は含んでいません。
