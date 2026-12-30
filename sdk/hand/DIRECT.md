# Kana Power Context　手書き全文OCR 行認識版

**行認識版 約5.22 MB · 全文スコア 82.49%。** 文字枠を入力せず、縦書き・横書きの行から直接文字列を推定します。 端末内で動作する公開前の評価用SDKです。

## デモを試す

ZIPを展開し、index.html があるフォルダーで次を実行します。

```sh
python -m http.server 8000 --bind 127.0.0.1
```

[デモを開く](http://127.0.0.1:8000/) と、画像選択、貼り付け、撮影、原稿の回転、認識結果の編集と保存ができます。画像の長辺が1,600ピクセルを超えると縮小します。読み取り方法を変えた後は「同じ画像で再読取」を押します。終了は Ctrl+C です。

- 「1行を直接読む」は横書きの1行、または縦書きの1列を切り出した画像で使います。
- 「全文 · 文字枠を使わず読む」は筆跡を行にまとめてから、各行を文字列に変換します。表示用の文字枠は文字列を生成した後に推定します。

## JavaScript から使う

```js
import { createHandwritingReader } from './web/reader.mjs';
const reader = await createHandwritingReader();
const { data, width, height } = canvas.getContext('2d')
  .getImageData(0, 0, canvas.width, canvas.height);
const page = reader(data, width, height);
console.log(page.vertical, page.text);
```

1行だけ切り出した画像なら、横書きは `reader.line(data, width, height)`、縦書きは `reader.line(data, width, height, true)` です。どちらも文字枠や正解の文字数を渡す必要はありません。結果の `lines[i].characters[j]` から候補や画像上のおおよその位置を取得できます。confidence は正解確率を表しません。

Node.js では配布フォルダーに移動して、node:fs/promises の readFile を createHandwritingReader の第1引数に指定します。入力は各辺8px以上、合計650万画素以下の8ビットRGBAです。推論は同期処理です。ブラウザでは worker.mjs の利用例を参照してください。WebAssembly SIMD、DecompressionStream、Web Crypto を使用します。公開時にはHTTPSを使ってください。重みや辞書の一部はgzipで保存し、読み込み時に展開します。実行時のメモリは配布サイズを超えます。

### 漢字の再確認を切り替える

既定では、行認識器が決めた文字数と順序を保ち、漢字の可能性がある低確信度の箇所を再確認します。画像上の位置は行の推定から求めます。単独の行認識で追加の漢字分類器を読み込まずに動作させるには、以下のように指定します。

```js
const lineReader = await createHandwritingReader(undefined, {
  mode: 'direct',
  rescore: false
});
```

この条件の全文スコアは81.99%でした。フォルダー全体の容量は変わりません。併用版の自動判定には独立した1文字認識の処理があります。

## 実筆原稿の比較

| JaWildText 1,065枚 | 全文スコア ↑ | 文字誤り率 ↓ | 編集数 ↓ |
|---|---:|---:|---:|
| YomiToku 0.16.2 | 92.17% | 8.01% | 9,295 |
| **併用版・今回** | 91.39% | 8.62% | 10,002 |
| 併用版・前回 | 91.00% | 8.97% | 10,417 |
| 行認識版・前回と同じ | 82.49% | 17.98% | 20,866 |

[JaWildText](https://huggingface.co/datasets/llm-jp/jawildtext) の実筆画像を筆者51人で5分割しました。各組のモデルは評価対象の筆者を除く4組で学習済みです。今回は重みを固定し、5組の予測を集計しました。配布SDKには組0用の1モデルを収録しました。組0の9人213枚を中心に条件を検討し、他の組の画像や認識状態、全体の集計も見て採否を判断しました。過去の開発でも同じデータを使用しています。外部の独立テストは未実施です。

全文スコアは原稿ごとに「1 − 編集数 ÷ 正解文字数」を0以上にして平均した値です。文字誤り率は全置換・脱落・挿入の合計を正解116,075文字で割った値です。NFKCで正規化し、改行を残して他の空白を除きます。YomiTokuの値は同じ原稿で以前に実行した保存記録を再集計したものです。今回の再実行はありません。

横書きの紙原稿582枚の全文スコアは併用版で89.94%から90.24%に上がりました。開発に使った組0を除く852枚では、併用版が90.30%から90.73%に向上し、YomiTokuは93.31%でした。全件で前回の中間結果と元画像を使い、今回の処理を実行しました。検証用キットの geometry.csv に行領域の検出、文字数、5候補の診断を収録しています。

## 認識のしくみ

行画像から筆画の方向と濃さを取り出し、文字候補と文字を出さない位置をCTCで学習します。隣接する同じ文字を考慮して、推定文字数と正解の差も小さくするようにしました。追加学習した行列も1バイトの種を11〜20乗し、下位64ビットを符号付き整数として解釈する整数オーバーフロー方式で展開しています。

写真の左右に写り込んだ背景の文字候補を除く処理も加えました。斜めに撮った紙、罫線、かすれ、文字同士の接触や英数字が混ざった行などでは誤りが残ります。名前、金額、番号は原稿と照合してください。

再配布時は LICENSE.txt、NOTICE.txt と、同梱の data/TATOEBA-AUTHORS.txt、data/MOZC-LICENSE.txt、data/MOZC-DICTIONARY-NOTICE.txt、web/handwriting/LICENSE.txt、models/pen/NOTICE.txt を保持してください。評価用の画像・正解文は含んでいません。

## 辞書と学習データ

- `models/packed/lexicon.bin.gz` はMozcのオープンソース辞書から漢字を含む15万5,000語を抽出して変換コストを量子化したものです。既存のカタカナ3万6,000語と合わせて19万1,000語を使います。利用条件は下記の辞書と同じです。
- `models/packed/terms.bin.gz` は [Mozcオープンソース辞書](https://github.com/google/mozc/tree/master/src/data/dictionary_oss) からカタカナ語と漢字の組を選び、語の先頭の重複部分を省き、出現数や変換コストを量子化したデータです。辞書原本は含んでいません。利用条件は data/MOZC-LICENSE.txt と data/MOZC-DICTIONARY-NOTICE.txt にあります。
- [JaWildText](https://huggingface.co/datasets/llm-jp/jawildtext) の実筆を筆者ごとに分け、行認識、文脈、併用版の字形・文字位置の追加学習に利用しました。出典と加工内容は models/pen/NOTICE.txt にあります。
