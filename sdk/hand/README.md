# Recheck 9　日本語の手書き全文OCR

縦書きと横書きの手紙やメモを、ブラウザで画像からテキストに変換します。**SDK全体で約8.90 MB。実筆16枚・2,767文字での文字誤り率は10.44%** でした。画像や認識結果を外部に送信しません。

## 付属デモ

ZIPを展開し、`index.html` があるフォルダーで次を実行します。

```sh
python -m http.server 8000 --bind 127.0.0.1
```

[デモを開き](http://127.0.0.1:8000/)、画像を選ぶか、画面に貼り付けます。ドラッグ＆ドロップや撮影にも対応します。結果を編集し、コピーまたはTXT形式で保存できます。ローカルサーバーの停止は Ctrl+C です。

1. 紙を正面から撮り、余白を減らします。長辺が1,600ピクセルを超える画像はデモが縮小します。
2. 最初は「全文 · 自動判定」を使います。読み取り後に「文字枠」を押すと、画像の各文字と本文の位置を照らし合わせられます。
3. うまく読めない場合は向きを直すか、別の読み取り方法を選んで「同じ画像で再読取」を押します。「1行を直接読む」では横書き1行、または縦書き1列だけの画像を使ってください。

## JavaScript での組み込み

`kana-power-hand` フォルダーを構成ごと配置し、下のコードを同じ階層のESモジュールから実行します。`canvas` は原稿を描画した Canvas です。

```js
import { createHandwritingReader } from './kana-power-hand/web/reader.mjs';

const reader = await createHandwritingReader();
const { data, width, height } = canvas.getContext('2d')
  .getImageData(0, 0, canvas.width, canvas.height);
const page = reader(data, width, height);
console.log(page.vertical, page.text);
const first = page.lines[0]?.characters[0];
if (first) console.log(first.box, first.candidates);
```

`reader` は初期化後に繰り返し使えます。推論は同期処理なので、画面を操作できるようにするには同梱の [worker.mjs](worker.mjs) のように Web Worker から呼び出します。型定義は [web/reader.d.mts](web/reader.d.mts) にあります。Node.js 24 では展開したフォルダーを作業ディレクトリにし、`node:fs/promises` の `readFile` を初期化の第1引数に渡します。

- 入力は各辺8ピクセル以上、合計650万画素以下の8ビットRGBAです。座標は渡した画像を基準にします。
- `page.text` は改行を含む全文、`page.vertical` は縦書きかどうかを示します。`confidence` は候補の比較用の値で、正解確率とは限りません。薄い筆跡を復元して `needsReview` が付いた場合は原稿との照合を推奨します。
- 1行の画像には `reader.line(data, width, height)`、縦書き1列には `reader.line(data, width, height, true)` を使います。
- WebAssembly SIMD、Web Crypto、DecompressionStream が必要です。HTTPSまたは localhost から配信します。辞書と重みは圧縮済みです。`.gz` ファイルをサーバー側で自動展開せず、バイナリのまま返してください。実行時には展開後の重みや画像を保持するため、SDKサイズを超えるメモリを使います。

## 認識方式と設定

行の画像から推定した文字列を、1文字ずつ読み取った候補と照合します。候補が異なる箇所を周囲の字や同じ原稿内の筆跡、辞書を使って再判定します。重みの一部は1バイトの整数を11〜20乗し、64ビットの整数オーバーフローを利用して生成します。

`createHandwritingReader(undefined, options)` の第2引数で設定します。

| options | 動作 |
|---|---|
| `{ mode: 'hybrid' }` | 既定の自動判定。行認識と1文字ずつの候補を照合 |
| `{ mode: 'direct' }` | 行の画像から直接文字列を推定。表示用の文字位置は認識後に推定 |
| `{ mode: 'direct', rescore: false }` | 漢字の候補を再確認する追加分類器を使わずに行認識 |
| `{ mode: 'previous' }` | 1文字ずつの判定を優先 |
| `{ marginLabels: false }` | 方眼紙の余白の目盛り番号の追加認識を省く |
| `{ numericMarks: true }` | 数値の小数点や桁区切りを追加で推定 |
| `{ compare: false }` | 別の濃度や書字方向を使った再判定を省く |
| `{ consensus: false }` | 2経路の照合とそれ以降の読み直しを省く |
| `{ onStage: (name, page) => {} }` | 再判定の各段階を読み取り専用で参照 |

## 実筆での評価

横書きの手紙9枚、カード2枚、同文で異なる筆跡の2枚、走り書きやメモ3枚を既定の自動判定で測定しました。置換197字、脱落83字、挿入9字、計289件の誤りです。文字誤り率はNFKC正規化後に改行を含む空白を除き、誤りの合計を参照文字数で割っています。

16枚のうち11枚が同じ代筆サイトの原稿です。正解文はOCRの出力を見る前に別のAIが転記し、人による校正はありません。走り書き・メモ3枚だけでは文字誤り率が27.68%でした。崩し字や罫線、接触した文字、金額や識別番号の誤読に注意し、必ず原稿と照合してください。

[測定データと比較条件](https://github.com/tsuyoshi-otake/kana-power-context/tree/v1.1.0/results/recheck9)

## 利用条件

再配布時は LICENSE.txt、NOTICE.txt と、同梱の data/TATOEBA-AUTHORS.txt、data/MOZC-LICENSE.txt、data/MOZC-DICTIONARY-NOTICE.txt、web/handwriting/LICENSE.txt、models/pen/NOTICE.txt を保持してください。評価用の画像・正解文は含んでいません。

## 辞書と学習データ

- `models/packed/lexicon.bin.gz` はMozcのオープンソース辞書から漢字を含む15万5,000語を抽出して変換コストを量子化したものです。既存のカタカナ3万6,000語と合わせて19万1,000語を使います。利用条件は下記の辞書と同じです。
- `models/packed/terms.bin.gz` は [Mozcオープンソース辞書](https://github.com/google/mozc/tree/master/src/data/dictionary_oss) からカタカナ語と漢字の組を選び、語の先頭の重複部分を省き、出現数や変換コストを量子化したデータです。辞書原本は含んでいません。利用条件は data/MOZC-LICENSE.txt と data/MOZC-DICTIONARY-NOTICE.txt にあります。
- [JaWildText](https://huggingface.co/datasets/llm-jp/jawildtext) の実筆を筆者ごとに分け、行認識、文脈、併用版の字形・文字位置の追加学習に利用しました。出典と加工内容は models/pen/NOTICE.txt にあります。
- 英数字の認識器は、自作の筆画、Brenden LakeのOmniglot（MIT）の英字と日本語、SIL Open Font License表記の30書体で描いた文字から学習しました。書体の一覧とSHA-256はリポジトリの src/hand-latin-fonts.json にあります。フォントと学習画像は同梱していません。
- 文字の境界と中心を推定する畳み込みネットワークは、Zen Kurenaido、Zen Maru Gothic、Hina MinchoとOmniglotの単文字から構成した行画像で学習しました。元の文字画像とフォントは同梱していません。
