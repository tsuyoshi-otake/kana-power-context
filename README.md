# Kana Power Context

ブラウザーで漢字・ひらがな・カタカナを読み取ります。**1文字専用の画像モデルは0.88 MB（879,857バイト）、全文OCRの統合SDKはデモを含めて展開後8.99 MB**です。

[**1文字書いてみる**](https://tsuyoshi-otake.github.io/kana-power-context/) · [**全文OCRを試す**](https://tsuyoshi-otake.github.io/kana-power-context/a4.html) · [開発ガイド](https://tsuyoshi-otake.github.io/kana-power-context/developer.html) · [v1.2.0のSDKを入手](https://github.com/tsuyoshi-otake/kana-power-context/releases/tag/v1.2.0)

- **1文字専用**　印字かなの正解率は **99.83%**（同じ書体を使える端末でPNGを直接入力）、手書きかなは **97.25%**（Omniglotの5分割評価）です。[印字見本を試す](https://tsuyoshi-otake.github.io/kana-power-context/#print)
- **統合版**　手書き原稿、横書きの印刷文書、罫線付き帳票を自動判定します。実筆16枚・2,767字の文字誤り率は **10.44%**、同じ書体を使える環境での合成印刷原稿18枚・2,395字は **0.00%** です。[検証結果](benchmarks/unified/README.md)

> **印字かな99.83%は、文脈を使わない1文字認識の通常設定での結果です。**
> 全文OCRは行と文字の位置も推定します。読み違い・抜け・余分な文字を含む文字誤り率（CER）で評価し、値が小さいほど正確です。

1バイトの種を11〜20乗し、**64ビット整数のオーバーフロー**を利用して出力層の重みを10個ずつ作ります。畳み込みにはWebAssembly SIMDを使い、画像も認識結果も端末内で処理します。APIキーや推論用サーバーは不要です。

| 用途 | できること | 印字かな99.83%の対象 |
|---|---|---|
| [1文字認識・通常設定](https://tsuyoshi-otake.github.io/kana-power-context/) | 手書き・写真・[印字見本](https://tsuyoshi-otake.github.io/kana-power-context/#print)から1文字を読み、候補を選んで文章を作る | **対象** |
| [1文字認識・文脈補正](https://tsuyoshi-otake.github.io/kana-power-context/#context) | 前後の文字から候補を並べ替える | 対象外 |
| [手書き原稿・Recheck 9](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#vertical) | 縦書きの手紙や横書きのノートを読み取り、文字位置と候補を確認する | 対象外 |
| [A4全文OCR](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#write) | 横書きで複数行を書く、写真を回転・切り抜き、候補を差し替える | 対象外 |
| [納品書・見積書](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#form) | 表をセル単位で編集し、数量と金額を検算してCSV保存 | 対象外 |

## 1文字認識の評価

| [印字見本を読む](https://tsuyoshi-otake.github.io/kana-power-context/#print) | [手書きで文章を作る](https://tsuyoshi-otake.github.io/kana-power-context/) |
|---|---|
| [![印字の1文字と認識候補](docs/ocr-print.png)](https://tsuyoshi-otake.github.io/kana-power-context/#print) | [![手書きの1文字と認識候補。選んだ文字を上の文章欄に追加できる](docs/ocr-single.png)](https://tsuyoshi-otake.github.io/kana-power-context/) |

| 通常設定の入力 | モデル | 第1候補の正解率 | 正解数 |
|---|---:|---:|---:|
| 印字かな・PNGをブラウザで直接入力 | 0.88 MB | **99.83%** | 583 / 584 |
| 同じ印字かなを事前に正規化 | 0.88 MB | 100% | 584 / 584 |
| 印字かな・追加3サイズを事前に正規化 | 0.88 MB | 99.71% | 1,747 / 1,752 |
| 手書きかな・Omniglot | 0.88 MB | **97.25%** | 1,770 / 1,820 |
| 漢字・Tomoeの筆跡を描画 | 0.88 MB | 98.96% | 2,951 / 2,982 |

**印字**は端末のフォントで候補を描き、入力画像に非常によく似ているときだけ順位を変えます。画像モデルの重みとサイズを維持し、PNGの正解数は照合前の556枚（95.21%）から583枚（99.83%）に増えました。Noto CJK JPの明朝体・ゴシック体を標準と太字で描いた584枚（84px）を使って調整しました。PNGで残った誤りは太字の「へ」を「ヘ」と読んだ1件です。追加の48・67・112pxも同じ4条件です。

**端末にない別の書体**では、M PLUS 1p Mediumが133 / 146枚、しっぽり明朝 B1 Boldが138 / 146枚で、照合による改善はありませんでした。印字の評価に紙を撮影・スキャンした画像は含みません。

**手書き**は[Omniglot](https://github.com/brendenlake/omniglot)のひらがな46種・カタカナ45種を各20枚使い、学習から外した画像を順に採点しました。正解数は[v1.1.0の1,758枚](results/v4.json)から1,770枚に増え、印字照合を加えた後も同数でした。筆者単位の分離は保証していません。手書きなどの9組・16,306件で、印字照合を加える前後の上位5候補がすべて一致しました。

[評価結果](results/print/scores.json) · [印字と手書きの評価手順](benchmarks/print/README.md) · [手書き原稿からの追加学習](benchmarks/adapt/README.md) · [認識の仕組み](docs/recognition.md)

[前後の文脈を使うデモ](https://tsuyoshi-otake.github.io/kana-power-context/#context)では、画像と言語のモデルが合計 **1.42 MB** になります。v1.1.0の文脈判定は、手書きかなに前後の正しい文字を与えた条件で **99.45%**（[1,810 / 1,820枚](results/v4.json)）でした。1文字専用SDKは文脈を使いません。

### 1文字版の使い方

1. [手書き](https://tsuyoshi-otake.github.io/kana-power-context/)で入力するか、[写真](https://tsuyoshi-otake.github.io/kana-power-context/#photo)から1文字を囲みます。[印字見本](https://tsuyoshi-otake.github.io/kana-power-context/#print)でも試せます。
2. 候補を選び「文章に追加」を押します。上部の「入力した文章」は直接編集できます。「文末を使う」で次の文字の判定に利用できます。
3. 「全文コピー」で文章を取り出せます。[走り書き補正](https://tsuyoshi-otake.github.io/kana-power-context/#rough)や[前後の文脈を使う例](https://tsuyoshi-otake.github.io/kana-power-context/#context)も試せます。

## 統合版の全文OCR

[![印刷原稿の入力と認識結果。別候補を本文と分けて表示](docs/ocr-unified.png)](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#print)

1. [統合デモ](https://tsuyoshi-otake.github.io/kana-power-context/a4.html)で「画像を選ぶ」「撮影」「貼り付け」のいずれかを使います。画面に直接書くときは「手書き」を選びます。
2. 取り込んだ画像は1ページ単位で判定します。罫線で囲まれた表があれば帳票、行と字間が整った横書きはA4、縦書きや不揃いな手書きはRecheck 9で読みます。混在原稿や短文では「読み方」を選んで再認識できます。
3. 文章では、読みが競った字を前後の文脈と字形で再判定します。「候補を確認」から別の読みを選ぶと、その字だけが変わります。帳票にはこの再判定をかけません。編集後の文章はTXT、表はCSVに保存できます。

### 自動判定と本文の評価

開発時から参照している原稿を使い、読み方の選択と文字の認識を別々に確認しました。

| 確認した内容 | 結果 |
|---|---|
| 読み方の自動判定 | 実筆73枚と印刷18枚の計91枚すべてで想定した認識器を選択 |
| 手書き原稿の本文 | 原寸で入力した16枚の全文がRecheck 9単体と改行まで一致。2,767字中289件の誤り |
| 印刷文書の本文 | 端末に同じ書体がある合成原稿18枚・2,395字で誤り0件 |
| 罫線付き帳票 | 見積書の見本で合計5,280円の照合とCSV出力を確認。撮影した帳票の精度は未測定 |

**別候補は原稿を見ながら選べます。** 実筆の別候補125件を個別に試すと、誤りが減ったのは36件、増えたのは64件でした。一括で置き換えると誤りが289件から317件に増えるため、再判定で見つけた別候補は選択したときだけ本文に反映します。

複雑な筆跡では処理に時間がかかります。共有環境でNode.jsを使って再試行した際、59字のメモ1枚に起動・採点などを含め約4分かかった例があります。[測定条件と再現手順](benchmarks/unified/README.md)

## 手書き原稿の全文OCR

[![Recheck 9で縦書きの買い物メモを読み取った画面。左が入力、右がテキスト](docs/ocr-hand-page.png)](https://tsuyoshi-otake.github.io/kana-power-context/hand.html#vertical)

統合版の「手書き原稿」はRecheck 9を使います。上の画像は手書き専用の詳細画面です。行画像から文字列を直接読む処理と、文字を切り分けて候補を探す処理を組み合わせます。続け字や離れた濁点は、分割・結合した候補を行全体で比較します。デモの見本は単文字画像を並べた合成メモです。次の表は実際に人が書いた原稿で測定しました。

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

## A4全文OCRと帳票

[![見積書の入力とOCR結果。明細3行と合計5,280円を照合](docs/ocr-form.png)](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#form)

A4版は横書きの文章と罫線付きの表に対応します。印刷原稿は行や文字の配置を使うA4版独自の処理で読み取ります。用紙に直接書くこともできます。横書きの基本モデルは1.89 MBで、候補の再判定を含めて約2.00 MBです。帳票の英数字を含めたモデルは1.90 MBです。印影や罫線が文字に重なる箇所、金額、口座番号は目視で確認してください。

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

[v1.2.0のリリース](https://github.com/tsuyoshi-otake/kana-power-context/releases/tag/v1.2.0)から、用途に合うZIPを1本選んでください。[開発ガイド](https://tsuyoshi-otake.github.io/kana-power-context/developer.html#auto)では、手元の画像で実行した結果と組み込み用コードを確認できます。

| SDK | ダウンロード | ZIP | 展開後 | 検証値 |
|---|---|---:|---:|---|
| [1文字専用・印字照合対応](sdk/refined.md) | [kana-single-print.zip](https://github.com/tsuyoshi-otake/kana-power-context/releases/download/v1.2.0/kana-single-print.zip) | 909,157 B | **935,304 B** | [SHA-256](https://github.com/tsuyoshi-otake/kana-power-context/releases/download/v1.2.0/kana-single-print.zip.sha256) |
| [統合版・全文OCR](unified/README.md) | [kana-unified.zip](https://github.com/tsuyoshi-otake/kana-power-context/releases/download/v1.2.0/kana-unified.zip) | 8,907,123 B | **8,994,479 B** | [SHA-256](https://github.com/tsuyoshi-otake/kana-power-context/releases/download/v1.2.0/kana-unified.zip.sha256) |

1 MBは1,000,000バイトです。展開後はモデル、辞書、Wasm、実行例、型定義、ライセンスなどを含めたファイルの合計です。統合版は推論コードをgzipで格納し、Worker内で復元します。実行時のメモリ使用量はこれより大きくなります。ZIPの数値はNode.jsビルドの結果で、ブラウザーの圧縮方式によって変わります。

### 付属デモを起動する

ZIPを展開し、`kana-single` または `kana-unified` がある親フォルダーで次のコマンドを実行します。

```sh
python -m http.server 8000 --bind 127.0.0.1
```

[1文字のデモ](http://127.0.0.1:8000/kana-single/example.html) または [全文OCRのデモ](http://127.0.0.1:8000/kana-unified/example.html) を開きます。Webアプリへ組み込むときはフォルダーの構成を保ち、HTTPSまたはlocalhostから配信してください。

### 手書き原稿を読み取る

ブラウザーのESモジュールから画像の `File` を渡します。統合版は帳票と印刷文書にも同じ関数を使います。

```js
import { recognize } from './kana-unified/kana.js';

const page = await recognize(file);
console.log(page.engine, page.text);
if (page.kind === 'form') console.log(page.csv, page.checks);
if (page.kind === 'text') console.log(page.lines[0]?.characters[0]);
```

`mode` は `auto` が既定で、`hand`、`text`、`form` を指定して読み方を固定できます。切り抜いた1字には `recognize(crop, { mode: 'single', left: '富士', right: 'に登る' })` のように前後の文字を渡せます。[配信要件・オプション](unified/README.md) · [型定義](unified/kana.d.ts)

### 1文字の候補を取得する

[印字照合対応の1文字SDK](sdk/refined.md)を展開し、画像の `File` を渡します。初期設定で手書きと印字の両方を判定します。

```js
import { recognize } from './kana-single/kana.js';

const result = await recognize(file, { mode: 'single' });
console.log(result.text, result.candidates);
```

手書き原稿から切り出した字には `paper: true`、走り書きには `rough: true` を指定できます。どちらも印字照合を行わず、併用はできません。

[1文字版はGitHub Pagesからも入手できます](https://tsuyoshi-otake.github.io/kana-power-context/downloads/kana-single-print.zip)。統合版をソースから組み立てる場合は、Node.js 22以降で `npm run build:unified` を実行すると `run/kana-unified.zip` ができます。

<details>
<summary>v1.1.0から移行する場合</summary>

[従来の配布物](https://github.com/tsuyoshi-otake/kana-power-context/releases/tag/v1.1.0)を使っている場合は、展開先ごと差し替えてください。旧1文字版（959,367 B）は1文字専用版、旧原稿版（8,903,757 B）と旧A4版（3,195,756 B）は統合版が対応します。手書き原稿を固定で読むときは、統合版で `await recognize(file, { mode: 'hand' })` を使えます。

</details>

[帳票をCSVにする](https://tsuyoshi-otake.github.io/kana-power-context/developer.html#form) · [Pythonでの実験と学習](docs/python.md)

## 整数オーバーフローで重みを作る

[Miles CranmerのMNIST実験](https://x.com/MilesCranmer/status/2137236204248764563)を日本語OCRに応用しました。1文字認識の出力層では、1バイトの種を11乗から20乗まで計算して下位64ビットを符号付き整数として読み、10個の重みを作ります。

```js
const seed = BigInt('5'.charCodeAt(0));
const weights = Array.from({ length: 10 }, (_, i) =>
  Number(BigInt.asIntN(64, seed ** BigInt(11 + i))) / 2 ** 63
);
```

1文字版は6,540文字と棄却用の1候補を一括判定します。デモで前後の文脈を指定すると、画像の上位64候補を再評価します。Recheck 9 でも行認識や位置推定にべき乗から復元した重みを使います。[重みを変えて試す](https://tsuyoshi-otake.github.io/kana-power-context/#mechanism) · [認識の仕組み](docs/recognition.md) · [前処理のLean証明](proof/Contrast.lean)

## 商用利用と再配布

本プロジェクトが権利を持つコードと学習済み重みは [Apache License 2.0](LICENSE.txt) で商用利用できます。再配布時は [NOTICE.txt](NOTICE.txt) と各SDKの帰属表示・ライセンスを残してください。辞書や画像などの第三者素材にはそれぞれの条件が適用されます。[利用条件と出典](docs/recognition.md#利用条件と出典) · [手書き原稿の学習データ](models/pen/NOTICE.txt)
