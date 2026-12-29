# Kana Power Context • 手書き原稿版 v1.0.0

縦書きと横書きのどちらか一方向で書かれた日本語の手書き原稿を、端末内で読み取ります。連続した筆跡、数式、英小文字、罫線、混在レイアウトは苦手です。重要な数値や固有名詞は原稿と照合してください。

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

モデルと辞書は **3,673,511 バイト**です。JavaScript、WebAssembly、デモ、説明書を含めた展開後の合計も4 MB以内です。実行時のメモリ使用量は別です。

1バイトの値を11～20乗し、整数オーバーフロー後の下位64ビットを符号付き整数として重みに復元します。行認識器の出力と文字ごとの候補を使い、つながった字を分ける場合と離れた筆画をまとめる場合を比較し、行全体の境界と読みを同時に選びます。

## 実筆での評価

このZIPには組0のモデル1個を収録しています。JaWildTextの42人・852枚を学習側とし、別の9人・213枚で測った全文スコアは **0.8331** です。同じ213枚でYomiToku 0.16.2は0.8762でした。全文スコアは正解文との編集距離を正解文字数で割って1から引き、下限を0として画像ごとに平均します。

51人・1,065枚の書き手別5分割交差検証では、各人を学習から外したモデルを使って0.8127でした。開発中にこのコーパスで結果を確認しています。他の書き手や用紙での精度は原稿の種類によって変わります。

[元リポジトリ](https://github.com/tsuyoshi-otake/kana-power-context) · [手書き原稿の実行例](https://tsuyoshi-otake.github.io/kana-power-context/developer.html#hand) · [評価条件](https://github.com/tsuyoshi-otake/kana-power-context/tree/main/benchmarks/jawildtext)

再配布時は LICENSE.txt、NOTICE.txt と、同梱の data/TATOEBA-AUTHORS.txt、data/MOZC-LICENSE.txt、data/MOZC-DICTIONARY-NOTICE.txt、web/handwriting/LICENSE.txt、models/pen/NOTICE.txt を保持してください。評価用の画像・正解文は含んでいません。

## 辞書と学習データ

- `models/packed/terms.bin` は [Mozcオープンソース辞書](https://github.com/google/mozc/tree/master/src/data/dictionary_oss) からカタカナ語と漢字の組を選び、語の先頭の重複部分を省き、出現数や変換コストを量子化したデータです。辞書原本は含んでいません。利用条件は data/MOZC-LICENSE.txt と data/MOZC-DICTIONARY-NOTICE.txt にあります。
- 英数字の認識器は、自作の筆画、Brenden LakeのOmniglot（MIT）の英字と日本語、SIL Open Font License表記の30書体で描いた文字から学習しました。書体の一覧とSHA-256はリポジトリの src/hand-latin-fonts.json にあります。フォントと学習画像は同梱していません。
- 文字の境界と中心を推定する畳み込みネットワークは、Zen Kurenaido、Zen Maru Gothic、Hina MinchoとOmniglotの単文字から構成した行画像で学習しました。元の文字画像とフォントは同梱していません。
- [JaWildText](https://huggingface.co/datasets/llm-jp/jawildtext) の実筆原稿と正解文から、行認識器の追加重み、分割と結合を選ぶための重み、文字と文字対の頻度を学習しました。出典と加工内容は models/pen/NOTICE.txt にあります。
