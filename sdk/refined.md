# Kana Power Context　1文字専用版（評価用）

手書きの漢字・かなの画像を端末内で処理し、上位5候補を返します。画像モデル3点の合計は879,857バイトです。WebAssembly SIMD対応のブラウザを使ってください。

ZIPを展開し、親ディレクトリで `python -m http.server 8000 --bind 127.0.0.1` を実行して[見本](http://127.0.0.1:8000/kana-single/example.html)を開きます。

```js
import { recognize } from './kana-single/kana.js';
const { text, candidates } = await recognize(file);
```

画像のFile、Blob、Canvas、ImageDataを渡せます。通常モードは右上に濁点・半濁点らしい筆画があるときに、文字の本体を再認識します。候補が競った場合は、点の並び、横棒の本数、線の交差や輪も確認します。「へ」と「ヘ」のように字形が似る組み合わせでは上位候補も確認してください。元の判定がかななら維持します。それ以外で候補が競っている場合は、実際の手書き原稿で学習した設定でも読み直します。濁点の処理を含めると最大4回の推論になります。点がつながっている字や似た字形は誤ることがあります。

字種が決まっている入力欄では `script` に `hiragana`、`katakana`、`kana`（両方）を指定できます。長音符「ー」は共通です。初期値 `all` は漢字・かなを一括判定します。

原稿から切り出した1文字には `paper: true` を試せます。元の判定がかなの場合も再検討するため、単独で書いた字では誤りが増える場合があります。`rough` との併用はできません。

白文字には `invert: true`、走り書きには `rough: true` を指定します。走り書きモードは従来の傾き補正を使います。全文認識・前後の文字による補正は含みません。再配布時は LICENSE.txt と NOTICE.txt を同梱してください。

この評価版では、2つのかな認識器の各層の倍率とオフセットを追加学習しました。重みは11〜20乗した整数の下位64ビットから従来どおり生成します。推論には2組のWebAssembly作業領域を使うため、展開後のファイルサイズより多くの実行メモリを使います。

追加学習のデータは Koki Maeda、Naoaki Okazaki による [JaWildText](https://huggingface.co/datasets/llm-jp/jawildtext)（ICDAR 2026、Apache License 2.0）です。実筆原稿の行と正解文を対応付け、かなを切り出して使用しました。原画像と原文は同梱していません。

[開発ガイド](https://tsuyoshi-otake.github.io/kana-power-context/developer.html)
