# Kana Power Context

**ブラウザで動く日本語OCR。手書きの1文字から縦書きの手紙、横書きのA4文書、罫線付きの帳票まで、画像を端末内で処理します。** [v1.0.0をダウンロード](https://github.com/tsuyoshi-otake/kana-power-context/releases/tag/v1.0.0)

- **手書き原稿**　漢字交じりの実筆文で学習し、つながった文字を分けるか、離れた筆画をまとめるかを行全体で決めます。配布モデルは実筆213枚で全文スコア **0.8331**。モデルと辞書は **3.67 MB**、デモを含むSDKは展開後 **3.97 MB** です。
- **1文字認識**　**0.89 MB** の画像モデルで漢字・かななど6,540文字に対応。手書きかな1,820枚で正解率 **96.59%**、前後の正しい文字を与えると **99.45%** です。

どちらも、1バイトの値を11～20乗し、64ビット整数のオーバーフローを利用して重みを復元します。

[**1文字書いてみる**](https://tsuyoshi-otake.github.io/kana-power-context/)　·　[**手書きの原稿を読む**](https://tsuyoshi-otake.github.io/kana-power-context/hand.html)　·　[**A4文書・帳票を読む**](https://tsuyoshi-otake.github.io/kana-power-context/a4.html)　·　[**開発ガイド**](https://tsuyoshi-otake.github.io/kana-power-context/developer.html)

[![手書きの「あ」と上位5候補。確定した「あの山。」が上部の文章欄に残る](docs/ocr-single.png)](https://tsuyoshi-otake.github.io/kana-power-context/)

## 用途に合わせて試す

| 入力したいもの | デモ | できること |
|---|---|---|
| 手書きや写真の1文字 | [書く](https://tsuyoshi-otake.github.io/kana-power-context/) · [写真を貼る](https://tsuyoshi-otake.github.io/kana-power-context/#photo) · [実筆12字](https://tsuyoshi-otake.github.io/kana-power-context/#handwriting) | 上位5候補から選択、文章に追加、全文コピー |
| 前後の文字が分かる1文字 | [「富士□に登る」で試す](https://tsuyoshi-otake.github.io/kana-power-context/#context) | 前後各4文字まで使って候補を並べ替え |
| ノートや手紙の写真 | [縦書き](https://tsuyoshi-otake.github.io/kana-power-context/hand.html#vertical) · [横書き](https://tsuyoshi-otake.github.io/kana-power-context/hand.html#horizontal) | 書字方向の自動判定、文字枠と本文の照合、TXT保存 |
| 横書きのA4文書 | [用紙に書く](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#write) · [メモを読む](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#memo) | 手書き入力、切り抜き・回転、候補の修正、TXT保存 |
| 罫線のある見積書や納品書 | [見積書を読む](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#form) | セルの編集、単価と数量の検算、CSV保存 |

## 1文字認識の評価

| 入力条件 | 読み込むモデル | 第1候補の正解率 | 正解数 |
|---|---:|---:|---:|
| 画像のみ（初期設定） | **0.89 MB** | **96.59%** | 1,758 / 1,820 |
| 画像と前後の正解文字 | 1.43 MB | **99.45%** | 1,810 / 1,820 |

[Omniglot](https://github.com/brendenlake/omniglot)のひらがな46字種とカタカナ45字種を各20枚使った5分割交差検証です。筆者ごとに分離した評価ではありません。文脈には例文の正しい前後の文字を使いました。漢字を含む全字種や、写真から読み取る文章の精度は別に評価します。[分割ごとの正解数](results/v4.json) · [評価条件](docs/recognition.md)

### 1文字版の使い方

1. 見本の上から指・ペン・マウスで書きます。写真は「写真・画像」に貼り付け、読みたい1文字を囲みます。
2. 候補を選んで「文章に追加」を押します。上部の「入力した文章」は直接編集できます。次の字に文脈を使うときは「文末を使う」を押します。
3. 「全文コピー」で保存先に移します。文章は同じタブに保持されます。ブラウザの設定で保存できない場合は、ページを閉じる前にコピーしてください。

### 走り書き補正

[傾いた「ね」で試す](https://tsuyoshi-otake.github.io/kana-power-context/#rough)と、同じ画像を補正前後で比較できます。追加モデルは不要です。太い続け字や画の省略には誤りが残ります。[補正の仕組みと評価](docs/recognition.md#走り書き補正)

## 手書き原稿の全文OCR

[**縦書きの見本を開く**](https://tsuyoshi-otake.github.io/kana-power-context/hand.html#vertical)　·　[横書きの見本](https://tsuyoshi-otake.github.io/kana-power-context/hand.html#horizontal)　·　[写真を選ぶ・撮影・貼り付け](https://tsuyoshi-otake.github.io/kana-power-context/hand.html)

[![合成した縦書きメモの認識結果。原稿の文字枠と本文の「ハ」を照合している画面](docs/ocr-hand-page.png)](https://tsuyoshi-otake.github.io/kana-power-context/hand.html#vertical)

「文字枠」をオンにして原稿上の文字を押すと、本文の対応する文字が選択されます。本文で1文字選んでも位置を確認できます。編集で元の文章とずれると連動を停止します。見本は単文字を並べた合成メモです。

### 実筆原稿を同じ画像で比較

[JaWildText](https://huggingface.co/datasets/llm-jp/jawildtext) の原稿を両方のOCRに入力し、同じ正解文と採点処理で比較しました。**配布版は42人・852枚を学習側に使い、別の9人・213枚で評価しました。** 1,065枚の評価では、各原稿の書き手を学習から外すために5個のモデルを使い分けています。デモとSDKは配布モデル1個だけを使います。

| 全文スコア（1に近いほど良好） | 本作 | YomiToku 0.16.2 実測 |
|---|---:|---:|
| **配布版と同じモデル** · 9人・213枚 | **0.8331** | 0.8762 |
| 書き手別5分割 · 51人・1,065枚 | **0.8127** | 0.9217 |
| うち横書き · 772枚 | 0.8063 | 0.9307 |
| うち縦書き · 293枚 | 0.8296 | 0.8981 |

画像ごとに文字の置換・削除・挿入と改行の違いを数え、`max(0, 1 − 編集距離 / 正解文字数)` を平均しました。全1,065枚での文字誤り率は本作 **18.60%**、YomiToku **8.01%** です。特に漢字の誤読と読み落としに差があります。続け字、固有名詞、数字は原稿と照合してください。

[配布版と5分割の評価・再現方法](benchmarks/jawildtext/README.md) · [画像別の編集距離](benchmarks/jawildtext/paired.csv) · [文字の分割・結合と学習方法](benchmarks/jawildtext/handwritten-lattice.md)

## A4全文OCRと帳票

[![見積書の入力画像と認識結果。明細3行と合計5,280円を読み取り、金額を照合](docs/ocr-form.png)](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#form)

「手書き」でA4用紙に直接書けます。撮影した原稿は回転・切り抜き後に再認識できます。横書きは日本語モデル1.89 MB、帳票は英数字の補助モデル込みで1.90 MBです。金額や番号は必ず原稿と照合してください。

| 合成原稿の評価 | 正解文字数 | 文字誤り率（小さいほど高精度） |
|---|---:|---:|
| 手書き風・同じ文章を3条件で描画 | 302字 × 3 | 文脈補正なし 1.55% ／ あり **0.11%** |
| 印刷・端末に同じフォントがある18枚 | 2,395字 | **0.00%（0件）** |

**印刷の0件はこの18枚に限った結果です。** 実際の写真や帳票の精度は未測定です。試験条件と出力は[評価手順](benchmarks/README.md)で確認できます。

<details>
<summary>手紙の入出力と、同じ合成原稿でのYomiTokuとの比較</summary>

![合成した横書きの手紙と行ごとの読み取り結果](docs/ocr-letter.png)

| 合成原稿 | 文字数 | Kana Power Context | YomiToku 0.16.3 |
|---|---:|---:|---:|
| 旅行記など3文書・手書き風と印刷 | 720 | 0.28%（2件） | 1.94%（14件） |
| うち手書き風3枚 | 360 | 0.56%（2件） | 3.89%（14件） |
| うち印刷3枚 | 360 | 0.00%（0件） | 0.00%（0件） |
| 手紙など別の3文書・手書き風と印刷 | 726 | 0.00%（0件） | 0.14%（1件） |

段落化後の本文を採点しました。旅行記などの6枚でYomiTokuの段落化前の検出枠を順に並べると0.14%（1件）です。調整に用いた小規模な比較です。[旅行記などの出力](results/ocr-holdout.json) · [手紙などの出力](results/ocr-comparison.json)

</details>

## Webアプリに組み込む

[**見本を動かしてコードをコピー**](https://tsuyoshi-otake.github.io/kana-power-context/developer.html)　·　[リリースとSHA-256](https://github.com/tsuyoshi-otake/kana-power-context/releases/latest)

| 用途とAPI | ZIPをダウンロード | 圧縮時 | 展開後 |
|---|---|---:|---:|
| [1文字専用](sdk/single.md) | [kana-single.zip](https://github.com/tsuyoshi-otake/kana-power-context/releases/latest/download/kana-single.zip) | 0.92 MB | **958,972 B** |
| [縦書き・横書きの手書き原稿](sdk/hand/README.md) | [kana-power-hand.zip](https://github.com/tsuyoshi-otake/kana-power-context/releases/latest/download/kana-power-hand.zip) | 3.58 MB | **3,971,731 B** |
| [1文字・文脈・A4・帳票](sdk/README.md) | [kana-ocr.zip](https://github.com/tsuyoshi-otake/kana-power-context/releases/latest/download/kana-ocr.zip) | 3.02 MB | **3,194,454 B** |

展開後の容量にはモデルのほか、Wasm・型定義・実行例・ライセンスを含みます。1 MBは1,000,000バイトです。実行時には画像や復元した重みのメモリも使います。

1文字専用SDKを展開し、`kana-single/` の親フォルダで `python -m http.server 8000 --bind 127.0.0.1` を実行すると、[サンプル](http://127.0.0.1:8000/kana-single/example.html)を開けます。公開時はHTTPSを使います。

```js
import { recognize } from './kana-single/kana.js';

// file は1文字を切り出した画像ファイルか、描画済みのCanvas
const result = await recognize(file, { mode: 'single' });
console.log(result.text, result.candidates);
```

[手書き原稿の文字枠を取得する](https://tsuyoshi-otake.github.io/kana-power-context/developer.html#hand) · [帳票をCSVにする](https://tsuyoshi-otake.github.io/kana-power-context/developer.html#form) · [Python版の実験と再学習](docs/python.md)

## 整数オーバーフローで重みを作る

[Miles CranmerのMNIST実験](https://x.com/MilesCranmer/status/2137236204248764563)を日本語の認識に応用しました。出力層ではASCIIコードを11乗から20乗まで計算し、下位64ビットを符号付き整数として解釈します。これで1バイトから10個の重みを復元します。

```js
const code = BigInt('5'.charCodeAt(0));
const weights = Array.from({ length: 10 }, (_, i) =>
  Number(BigInt.asIntN(64, code ** BigInt(11 + i))) / 2 ** 63
);
```

漢字・かななど6,540文字と棄却用の1候補を一括判定します。文脈を使うときは画像の上位64候補を再評価します。[ブラウザで重みを変えてみる](https://tsuyoshi-otake.github.io/kana-power-context/#mechanism) · [実装と評価](docs/recognition.md) · [白黒反転に対する前処理のLean証明](proof/Contrast.lean)

## 商用利用と再配布

本プロジェクトが権利を持つコードと学習済み重みは[Apache License 2.0](LICENSE.txt)で商用利用できます。再配布時は[NOTICE.txt](NOTICE.txt)と各SDKに同梱した帰属表示・ライセンスを保持してください。手書き原稿版には[実筆の学習データの出典](models/pen/NOTICE.txt)も同梱しています。辞書や画像などの第三者素材は個別の条件に従います。[学習データ、参考文献と利用条件](docs/recognition.md#利用条件と出典)
