# Kana Power Context • 手書き原稿版

縦書きと横書きのどちらか一方向で書かれた日本語の手書き原稿を、端末内で読み取ります。試作版です。連続した筆跡、数式、英小文字、罫線、混在レイアウトは苦手です。重要な数値や固有名詞は原稿と照合してください。

## ブラウザで試す

読み取り後、「文字枠」を押して原稿上の文字を選ぶと、本文の対応箇所を選択できます。本文を編集すると位置の連動は止まります。枠は読み取りに使った縮小後の画像の座標です。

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
console.log(page.vertical, page.text);
const first = page.lines[0]?.characters[0];
if (first) console.log(first.text, first.box, first.candidates);
```

Node.js 22 以降では、展開先を作業ディレクトリにして `createHandwritingReader(readFile)` に `node:fs/promises` の readFile を渡します。入力は8ビットRGBAで各辺8px以上、合計650万画素以下です。推論は同期処理です。画面を止めない使い方は worker.mjs を参照してください。候補の confidence は正解確率を表しません。

## 容量と処理

11～20乗の下位64ビットを符号付き整数として重みに変換します。文字の境界を複数試し、判定が曖昧な文字は太さと縦横比を補正して再判定します。文字の境界と中心を予測するモデルにも同じ復元方式を使います。モデルと辞書は合計2,373,529バイトです。配布サイズにはさらにWasmやデモなどが含まれ、実行時のメモリ使用量とも異なります。

[元リポジトリ](https://github.com/tsuyoshi-otake/kana-power-context) · [手書き原稿の実行例](https://tsuyoshi-otake.github.io/kana-power-context/developer.html#hand) · [評価条件](https://github.com/tsuyoshi-otake/kana-power-context/tree/main/benchmarks/jawildtext)

再配布時は LICENSE.txt、NOTICE.txt と、同梱の data/TATOEBA-AUTHORS.txt、data/MOZC-LICENSE.txt、data/MOZC-DICTIONARY-NOTICE.txt、web/handwriting/LICENSE.txt を保持してください。評価用の画像・正解文は含んでいません。

## 辞書と学習データ

- `models/packed/terms.bin` は [Mozcオープンソース辞書](https://github.com/google/mozc/tree/master/src/data/dictionary_oss) からカタカナ語と漢字の組を選び、語の先頭の重複部分を省き、出現数や変換コストを量子化したデータです。辞書原本は含んでいません。利用条件は data/MOZC-LICENSE.txt と data/MOZC-DICTIONARY-NOTICE.txt にあります。
- 英数字の認識器は、自作の筆画、Brenden LakeのOmniglot（MIT）の英字と日本語、SIL Open Font License表記の30書体で描いた文字から学習しました。書体の一覧とSHA-256はリポジトリの src/hand-latin-fonts.json にあります。フォントと学習画像は同梱していません。
- 文字の境界と中心を推定する畳み込みネットワークは、Zen Kurenaido、Zen Maru Gothic、Hina MinchoとOmniglotの単文字から構成した行画像で学習しました。JaWildTextの原稿と正解文は学習に使っていません。元の文字画像とフォントは同梱していません。
