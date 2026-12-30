# Kana Power Context

**1文字なら画像モデルは0.89 MB。手書き原稿は、デモを含む8.90 MBのSDKで縦書きも横書きも読めます。** 1文字の手書きかな1,820枚で正解率 **96.59%**、手書き全文OCR「Recheck 9」は横書きの実筆16枚・2,767字で文字誤り率 **10.44%** でした。

[**1文字書いてみる**](https://tsuyoshi-otake.github.io/kana-power-context/)　·　[**手書き原稿を読む**](https://tsuyoshi-otake.github.io/kana-power-context/hand.html)　·　[A4・帳票](https://tsuyoshi-otake.github.io/kana-power-context/a4.html)　·　[開発ガイド](https://tsuyoshi-otake.github.io/kana-power-context/developer.html)　·　[**v1.1.0 をダウンロード**](https://github.com/tsuyoshi-otake/kana-power-context/releases/tag/v1.1.0)

ブラウザ上で動く日本語OCRです。画像と認識結果は端末内で処理します。APIキーや推論用サーバーは不要です。重みの一部を整数オーバーフローで復元し、畳み込みには WebAssembly SIMD を使います。

| 読みたいもの | デモで試せること |
|---|---|
| [漢字・ひらがな・カタカナの1文字](https://tsuyoshi-otake.github.io/kana-power-context/) | 指やマウスで書く、写真から切り抜く、候補を選んで文章を作る |
| [縦書きの手紙](https://tsuyoshi-otake.github.io/kana-power-context/hand.html#vertical)・[横書きのノート](https://tsuyoshi-otake.github.io/kana-power-context/hand.html#horizontal) | 撮影・貼り付け、文字枠と本文の照合、編集、TXT保存 |
| [A4用紙に直接書いた文章](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#write) | 横書きで複数行を書く、写真を回転・切り抜き、候補を差し替える |
| [納品書・見積書](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#form) | 表をセル単位で編集し、数量と金額を検算してCSV保存 |

## 手書き原稿の全文OCR

[![Recheck 9で縦書きの買い物メモを読み取った画面。左が入力、右がテキスト](docs/ocr-hand-page.png)](https://tsuyoshi-otake.github.io/kana-power-context/hand.html#vertical)

Recheck 9 は行画像から文字列を直接読む処理と、文字を切り分けて候補を探す処理を組み合わせます。続け字や離れた濁点は、分割・結合した候補を行全体で比較します。デモの見本は単文字画像を並べた合成メモです。次の表は実際に人が書いた原稿で測定しました。

### 同じ画像で YomiToku と比較

文字誤り率（CER）は、置換・脱落・挿入の合計を正解文字数で割った値です。**低いほど正確です。** 比較相手には同じ原稿を YomiToku 0.16.2 通常版で読み取った結果を使いました。

| 評価対象 | 枚数 | 正解文字数 | Recheck 9 | YomiToku |
|---|---:|---:|---:|---:|
| 配布モデルで読んだ横書きの手紙・カード・メモ | 16 | 2,767 | 10.44% | **1.77%** |
| JaWildTextの筆者別5分割・全体 | 1,065 | 116,075 | 8.62% | **8.01%** |
| うち縦書き | 293 | 32,044 | **8.61%** | 10.75% |
| うち横書き | 772 | 84,031 | 8.62% | **6.96%** |

JaWildTextの縦書きではRecheck 9が上回り、横書きと全体ではYomiTokuが上回りました。実筆16枚のうち走り書き・メモ3枚では、Recheck 9のCERは27.68%でした。崩した字や数字、固有名詞は原稿と照合してください。

- **実筆16枚**は同じグレースケール画像で、空白・改行を除いて採点しました。11枚は同じ代筆サイトの見本です。正解文は認識前に別のAIが転記し、人による校正は受けていません。[原稿別の記録と検算方法](results/recheck9/README.md)
- **JaWildText**は筆者51人を5組に分け、各組の筆者を学習から除いた5モデルで評価しました。配布するのは組0用の1モデルです。改行も採点し、処理条件の選定にもこのデータを使っています。両試験の数値は合算していません。[評価手順と原稿ごとの誤り数](benchmarks/jawildtext/recheck9/README.md)

## 1文字認識の評価

[![手書きの1文字と認識候補。選んだ文字を上の文章欄に追加できる](docs/ocr-single.png)](https://tsuyoshi-otake.github.io/kana-power-context/)

| 入力 | 読み込むモデル | 第1候補の正解率 | 正解数 |
|---|---:|---:|---:|
| 画像のみ（初期設定） | **0.89 MB** | **96.59%** | 1,758 / 1,820 |
| 画像と前後の正解文字 | 1.43 MB | **99.45%** | 1,810 / 1,820 |

[Omniglot](https://github.com/brendenlake/omniglot) のひらがな46種・カタカナ45種を各20枚、5分割で評価しました。筆者ごとの分離は保証していません。99.45%は例文の正しい前後の文字を与えた場合です。漢字を含む全字種での正解率や、全文OCRの精度とは区別してください。[評価結果](results/v4.json) · [測定条件](docs/recognition.md)

### 1文字版の使い方

1. [デモ](https://tsuyoshi-otake.github.io/kana-power-context/)で文字を書くか、[写真](https://tsuyoshi-otake.github.io/kana-power-context/#photo)で1文字を囲みます。
2. 候補を選び「文章に追加」を押します。上部の「入力した文章」は直接編集できます。「文末を使う」で次の文字の判定に利用できます。
3. 「全文コピー」で文章を取り出せます。[走り書き補正](https://tsuyoshi-otake.github.io/kana-power-context/#rough)や[前後の文脈を使う例](https://tsuyoshi-otake.github.io/kana-power-context/#context)も試せます。

## A4全文OCRと帳票

[![見積書の入力とOCR結果。明細3行と合計5,280円を照合](docs/ocr-form.png)](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#form)

A4版は横書きの文章と罫線付きの表に対応します。用紙に直接書くこともできます。横書きのモデルは1.89 MB、帳票の英数字を含めると1.90 MBです。印影や罫線が文字に重なる箇所、金額、口座番号は目視で確認してください。

| 合成原稿 | 正解文字数 | 文字誤り率 |
|---|---:|---:|
| 手書き風の同文を3条件で描画 | 302字 × 3 | 文脈補正なし 1.55% ／ あり **0.11%** |
| 印刷文字、端末に同じフォントがある場合 | 18枚・2,395字 | **0.00%（0件）** |

印刷文字の誤りが0件だったのは、この18枚での結果です。撮影した帳票の精度は未測定です。[評価手順](benchmarks/README.md)

<details>
<summary>A4の入力例と合成原稿での比較を開く</summary>

![合成した横書きの手紙と行ごとの認識結果](docs/ocr-letter.png)

| 合成原稿 | 文字数 | Kana Power Context | YomiToku 0.16.3 |
|---|---:|---:|---:|
| 旅行記など3文書を手書き風と印刷で描画 | 720 | 0.28%（2件） | 1.94%（14件） |
| うち手書き風3枚 | 360 | 0.56%（2件） | 3.89%（14件） |
| うち印刷3枚 | 360 | 0.00%（0件） | 0.00%（0件） |
| 手紙など別の3文書を手書き風と印刷で描画 | 726 | 0.00%（0件） | 0.14%（1件） |

段落化後の本文で比較しました。旅行記などの6枚で、YomiTokuの段落化前の検出枠を順に並べると0.14%（1件）です。合成原稿は開発にも使っています。[旅行記などの出力](results/ocr-holdout.json) · [手紙などの出力](results/ocr-comparison.json)

</details>

## Webアプリに組み込む

[実行できるコード例](https://tsuyoshi-otake.github.io/kana-power-context/developer.html)　·　[配布ファイルとSHA-256](https://github.com/tsuyoshi-otake/kana-power-context/releases/tag/v1.1.0)

| 用途・API | ダウンロード | ZIP | 展開後 |
|---|---|---:|---:|
| [手書き原稿・Recheck 9](sdk/hand/README.md) | [kana-power-hand.zip](https://github.com/tsuyoshi-otake/kana-power-context/releases/download/v1.1.0/kana-power-hand.zip) | 8.70 MB | **8,903,757 B** |
| [1文字専用](sdk/single.md) | [kana-single.zip](https://github.com/tsuyoshi-otake/kana-power-context/releases/download/v1.1.0/kana-single.zip) | 0.92 MB | **959,367 B** |
| [1文字・文脈・A4・帳票](sdk/README.md) | [kana-ocr.zip](https://github.com/tsuyoshi-otake/kana-power-context/releases/download/v1.1.0/kana-ocr.zip) | 3.02 MB | **3,195,756 B** |

1 MBは1,000,000バイトです。展開後の合計にはモデル、辞書、Wasm、実行例、型定義、ライセンスを含みます。実行時には画像や復元した重みを保持するメモリも必要です。

### 手書き原稿を読み取る

ZIPを展開し、親フォルダーで `python -m http.server 8000 --bind 127.0.0.1` を実行すると、[付属デモ](http://127.0.0.1:8000/kana-power-hand/)を開けます。ブラウザのESモジュールから使う場合は、画像を描いた `canvas` を用意してください。

```js
import { createHandwritingReader } from './kana-power-hand/web/reader.mjs';

const reader = await createHandwritingReader();
const { width, height } = canvas;
const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
const page = reader(data, width, height);
console.log(page.text, page.vertical);
```

初期化した `reader` は繰り返し使えます。画面操作を止めないために、実運用では[付属デモのようにWeb Workerで実行](sdk/hand/worker.mjs)してください。WebAssembly SIMD対応のブラウザで、HTTPSまたはlocalhostから配信します。

### 1文字の候補を取得する

```js
import { recognize } from './kana-single/kana.js';

const result = await recognize(file, { mode: 'single' });
console.log(result.text, result.candidates);
```

[帳票をCSVにする](https://tsuyoshi-otake.github.io/kana-power-context/developer.html#form) · [Pythonでの実験と学習](docs/python.md)

## 整数オーバーフローで重みを作る

[Miles CranmerのMNIST実験](https://x.com/MilesCranmer/status/2137236204248764563)を日本語OCRに応用しました。1文字認識の出力層では、1バイトの種を11乗から20乗まで計算して下位64ビットを符号付き整数として読み、10個の重みを作ります。

```js
const seed = BigInt('5'.charCodeAt(0));
const weights = Array.from({ length: 10 }, (_, i) =>
  Number(BigInt.asIntN(64, seed ** BigInt(11 + i))) / 2 ** 63
);
```

1文字版は6,540文字と棄却用の1候補を一括判定し、文脈を使う場合は画像の上位64候補を再評価します。Recheck 9 でも行認識や位置推定にべき乗から復元した重みを使います。[重みを変えて試す](https://tsuyoshi-otake.github.io/kana-power-context/#mechanism) · [認識の仕組み](docs/recognition.md) · [前処理のLean証明](proof/Contrast.lean)

## 商用利用と再配布

本プロジェクトが権利を持つコードと学習済み重みは [Apache License 2.0](LICENSE.txt) で商用利用できます。再配布時は [NOTICE.txt](NOTICE.txt) と各SDKの帰属表示・ライセンスを残してください。辞書や画像などの第三者素材にはそれぞれの条件が適用されます。[利用条件と出典](docs/recognition.md#利用条件と出典) · [手書き原稿の学習データ](models/pen/NOTICE.txt)
