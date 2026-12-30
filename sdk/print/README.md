# Kana Power Context　1文字認識SDK（評価版）

手書きと印字の漢字・かなを端末内で判定し、上位5候補を返します。画像モデルは3点合計879,857バイトです。WebAssembly SIMDと、EUC-JPまたはShift_JISのデコードに対応したブラウザを使ってください。

## 試す

ZIPを展開し、親ディレクトリで `python -m http.server 8000 --bind 127.0.0.1` を実行して[見本](http://127.0.0.1:8000/kana-single/example.html)を開きます。画像には1文字だけを余白付きで入れてください。

```js
import { recognize } from './kana-single/kana.js';
const { text, candidates } = await recognize(file);
```

File、Blob、Canvas、ImageDataなどを渡せます。実際の配備ではHTTPSを使用し、SDKのディレクトリ構造を維持してください。

## 入力に合わせた設定

- 通常はオプション不要です。まず11〜20乗の整数の下位64ビットから重みを作る認識器で判定します。濁点や筆画を確認し、候補が競った場合は実筆原稿で調整した認識器でも読み直します。
- 通常設定では、端末の明朝体・ゴシック体で候補を描画し、字形がはっきり一致した場合だけ順位を変えます。追加のフォントやモデルはダウンロードしません。利用できるフォント、画像の大きさ、撮影条件によって効果は異なります。Worker内のCanvasを利用できないときは従来の判定を返します。
- `script` は `all`（初期値）、`hiragana`、`katakana`、`kana` のいずれかです。字種が決まっている欄では候補を絞れます。長音符「ー」は共通です。
- 白文字には `invert: true` を指定します。手書き原稿から切り出した字には `paper: true`、走り書きの傾き補正には `rough: true` を使えます。この2つは同時に使えず、どちらも印字照合を行いません。

「へ」と「ヘ」のように似た文字は上位候補も確認してください。全文認識や前後の文脈は使いません。実行時は2組のWebAssembly作業領域と、照合用の一時的な画像を使います。ファイルサイズは消費メモリの上限ではありません。

実筆原稿の追加学習に Koki Maeda、Naoaki Okazaki による [JaWildText](https://huggingface.co/datasets/llm-jp/jawildtext)（ICDAR 2026、Apache License 2.0）を使用しました。原画像や原文は同梱していません。再配布時は LICENSE.txt と NOTICE.txt を同梱してください。

[公開版の開発ガイド](https://tsuyoshi-otake.github.io/kana-power-context/developer.html)
