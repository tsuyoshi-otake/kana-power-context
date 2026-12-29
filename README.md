# Kana Power Context

**0.89 MBで、漢字・ひらがな・カタカナなど6,540文字をブラウザ内で認識。** 手書きかな1,820枚の正解率は、画像のみで **96.59%**、前後の正しい文字を指定すると **99.45%** でした。

> **[手書き原稿版 v0.8.0 を試す](https://tsuyoshi-otake.github.io/kana-power-context/hand.html)**　JaWildTextの実筆1,065枚で全文スコアが **0.6801 → 0.6872** に向上。文字の中心と境界を推定するモデルにも、11〜20乗の64ビット整数オーバーフローを使いました。デモ・辞書込みのSDKは展開後 **2,579,486バイト** です。[YomiTokuの論文値と比較](#手書き原稿の全文ocr)

[**1文字認識を試す ↗**](https://tsuyoshi-otake.github.io/kana-power-context/)　·　[**手書き原稿の写真を読む**](https://tsuyoshi-otake.github.io/kana-power-context/hand.html)　·　[崩れた実筆12字](https://tsuyoshi-otake.github.io/kana-power-context/#handwriting)　·　[走り書き補正](https://tsuyoshi-otake.github.io/kana-power-context/#rough)　·　[写真を貼り付ける](https://tsuyoshi-otake.github.io/kana-power-context/#photo)　·　[A4全文OCR](https://tsuyoshi-otake.github.io/kana-power-context/a4.html)　·　[帳票を試す](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#form)　·　[開発ガイドとSDK](https://tsuyoshi-otake.github.io/kana-power-context/developer.html)

[![実際のデモで「あ」「の」「山」を順に認識して句点を加え、上部に「あの山。」が残った画面。次の「あ」はまだ候補の状態](docs/ocr-single.png)](https://tsuyoshi-otake.github.io/kana-power-context/)

**1文字ずつ書いて、文章にできます。** 見本の上に書いて候補を選び、「文章に追加」を押すと、画面上部に文字が残ります。書き途中の候補は入りません。画像と文章は端末内で処理し、APIキーも推論サーバーも使いません。

## 手書き原稿の全文OCR

[**縦書きの見本を読む**](https://tsuyoshi-otake.github.io/kana-power-context/hand.html#vertical)　·　[同じ文字を横書きで試す](https://tsuyoshi-otake.github.io/kana-power-context/hand.html#horizontal)　·　[自分の写真を使う](https://tsuyoshi-otake.github.io/kana-power-context/hand.html)　·　[手書き原稿版SDK](https://github.com/tsuyoshi-otake/kana-power-context/releases/download/v0.8.0/kana-power-hand.zip)

[![手書き原稿版の実行画面。右から左へ読む縦書きの買い物メモと、認識した4行26字](docs/ocr-hand-page.png)](https://tsuyoshi-otake.github.io/kana-power-context/hand.html#vertical)

写真を選ぶか、撮影、貼り付け、ドラッグ＆ドロップで入力します。縦書きは右の列から、横書きは上の行から読み、結果を編集・コピー・TXT保存できます。1枚に縦横が混ざる場合、続け字、英数字、数式は誤りやすいので原稿と照合してください。

読み取り後に **「文字枠」** をオンにして原稿上の枠を押すと、本文の該当文字を選択します。本文で1文字を選んで原稿の位置を確かめることもできます。本文の編集で対応がずれた場合は選択の連動を止めます。

画面の見本は手書きのかな26字を並べた合成メモです。縦横ともに26字が一致しました。下の実筆評価には含めていません。

### 実筆での評価

JaWildText の `handwriting_ocr` で、正解文と読み取った本文の編集距離から画像ごとにスコアを求め、平均しました。1に近いほど良い指標です。1文字認識の正解率とは集計方法が異なります。

| 方式 | 全1,065枚 | 横書き772枚 | 縦書き293枚 |
|---|---:|---:|---:|
| 従来のA4標準設定 v0.5.0（実測） | 0.1127 | 0.1460 | 0.0248 |
| 手書き原稿版 v0.6.0（実測） | 0.6086 | 0.5669 | 0.7185 |
| 手書き原稿版 v0.7.0（実測） | 0.6801 | 0.6467 | 0.7680 |
| **手書き原稿版 v0.8.0（実測）** | **0.6872** | **0.6526** | **0.7783** |
| YomiToku 0.16.2（[論文の表7](https://arxiv.org/abs/2612.12515)） | 0.9069 | 0.9181 | 0.8776 |

**YomiTokuの論文値まで、あと0.2197です。** YomiTokuは今回再実行していません。手書き原稿版は前版から501枚で改善、325枚で悪化、239枚で同点でした。文字誤り率は32.37%から31.58%に下がりました。開発用32枚を除く1,033枚のスコアは0.6821です。全体の集計や失敗例を開発中に確認したため、完全な初見評価ではありません。[採点条件・再現手順・誤りの内訳](benchmarks/jawildtext/README.md)

[位置推定器](src/hand_position.md) が行に沿って文字の中心と境界を予測します。例えば「ハ」の左右の線を2字に分けるか、1字にまとめるかを、筆画の形と前後の文字も使って選びます。[英数字](src/hand-latin.md) は仮の区切りをまたいで切り直します。画像も本文も外部に送信しません。

**位置推定器だけを外すと0.6857、使うと0.6872** でした。[実筆6,002行の位置の比較](benchmarks/jawildtext/README.md#実筆での行の位置) では行検出のF1が92.69%から92.84%に上がりました（IoU 0.50以上）。一方、すべての行の字数が正解と一致したのは1,065枚中20枚です。実筆の評価データには1文字ごとの正解枠がないため、[英数字の位置テスト](benchmarks/latin-geometry/README.md) は合成画像に限って別に掲載しています。

## 崩れた字、読めますか？

[**実筆12字を試す**](https://tsuyoshi-otake.github.io/kana-power-context/#handwriting)　·　[**4行の買い物メモを読む**](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#memo)

[![「む」の実筆と、線のつぶれや字形の崩れがあるかな12字の一覧](docs/ocr-handwriting.png)](https://tsuyoshi-otake.github.io/kana-power-context/#handwriting)

「実筆見本」で文字を選び、「正解を見る」で答え合わせできます。例えば、前後の文字を空にして「走り書き補正」をオンにすると、[11番の「フ」](https://tsuyoshi-otake.github.io/kana-power-context/#handwriting-11) は「丁」から「フ」に直ります。[12番の「シ」](https://tsuyoshi-otake.github.io/kana-power-context/#handwriting-12) は逆に「ツ」と誤読します。

1文字の見本には [Omniglotの手書き原画像](web/handwriting/README.md) をそのまま使いました。買い物メモは、個別に書かれた26字を4行に並べた合成原稿です。モデル開発に用いたデータから見本を選んでいるため、初見の筆跡に対する精度評価には使っていません。

## 走り書き補正

**v0.5.0で、傾いた字や隣の字まで線がつながったメモを読み直せるようになりました。** [手書きの「ね」で試す](https://tsuyoshi-otake.github.io/kana-power-context/#rough)と、同じ筆跡のまま「走り書き補正」を切り替えられます。見本では第1候補が「高」から「ね」に変わります。

[![走り書き補正のデモ。右に傾いた見本を第1候補の「ね」と認識した画面](docs/ocr-rough.png)](https://tsuyoshi-otake.github.io/kana-power-context/#rough)

- **1文字**　手書きでも写真でも、入力欄の上のチェックを入れるとすぐに読み直します。書いた文字や選んだ範囲はそのままです。
- **[A4の横書き](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#write)**　手書き画面でチェックして「全文を認識」。写真の場合は「読み取り設定」でチェックして「再認識」を押します。帳票には適用しません。
- **SDK**　`recognize(file, { mode: 'single', rough: true })`。横書きなら `mode: 'text'` を指定します。

候補の点差が小さい字だけ、左右への回転や傾き補正を加えた4枚を同じモデルで読みます。元画像の判定を重視しながら、5枚分の候補をまとめます。A4では、字と字を結ぶ細い線も切り分けます。**追加のモデルは不要**です。計算量が増え、補正前のほうが正しい場合もあるので、初期設定はオフです。

| 1文字の第1候補・文脈なし | 通常 | 走り書き補正 | 正解に変化 | 誤答に変化 |
|---|---:|---:|---:|---:|
| 手書きひらがな800枚に傾き・幅の変化・揺れを合成 | 669/800（83.63%） | **684/800（85.50%）** | 26 | 11 |
| 同じ手書きひらがなの原画像 | 751/800（93.88%） | **753/800（94.13%）** | 10 | 8 |
| Tomoeの登録字形304枚に同じ種類の変形を合成 | 287/304（94.41%） | **299/304（98.36%）** | 12 | 0 |
| 同じ登録字形の原画像 | 304/304 | 304/304 | 0 | 0 |

A4の横書きでは、別の2原稿・計84文字に、字の傾き・高さのばらつきと、前の字の終点から次の字の始点に続く線を合成しました。同じ文章を3条件で比較し、文脈補正を有効にして採点しました。

| つなぎ線の条件 | 通常の文字誤り率 | 走り書き補正の文字誤り率 |
|---|---:|---:|
| なし | 1/84（1.19%） | **0/84** |
| 細い線 | 15/84（17.86%） | **0/84** |
| 文字と同じ太さ | 18/84（21.43%） | **11/84（13.10%）** |

**実際に急いで書いたメモでの正解率は未測定です。** 上のテストは変形の影響を見るための小規模な比較です。画を大きく省いた字、重なった字、太い続け字には誤読が残ります。[評価条件と再現手順](benchmarks/README.md#走り書き補正) · [1文字の集計](results/rough.json) · [全文の入出力](results/rough-page.json)

## 画像モデルの小型化

v0.8.0の1文字認識はv0.4.0の重みと通常モードの判定処理を引き継いでいます。

| 1文字認識 | v0.3.0 | v0.4.0 |
|---|---:|---:|
| 画像モデル | 957,533 B | **886,795 B（7.39%削減）** |
| 手書きかな・画像のみ | 96.59% | **96.59%** |
| 手書きかな・前後の正解文字あり | 99.45% | **99.45%** |
| 印刷の太字・Noto Sans CJK JP Bold | 68.17% | **97.71%** |
| 印刷の太字・Zen Kaku Gothic New Bold | 78.63% | **98.36%** |

**1文字専用SDKは、展開後も1 MB未満です。** モデル、JavaScript、WebAssembly、文字表、型定義、実行例、ライセンスを合わせた18ファイルが **958,972バイト**。小型化の鍵は、ASCIIコードを11〜20乗し、**64ビット整数のオーバーフロー**で10個ずつ重みを作る方式です。

[**1文字専用SDKをダウンロード**](https://github.com/tsuyoshi-otake/kana-power-context/releases/download/v0.8.0/kana-single.zip)　·　[フル版SDK](https://github.com/tsuyoshi-otake/kana-power-context/releases/download/v0.8.0/kana-ocr.zip)　·　[全データの比較](#ブラウザ版の小型化)　·　[重みの生成を試す](https://tsuyoshi-otake.github.io/kana-power-context/#mechanism)　·　[商用利用と再配布](#商用利用と再配布)

## 用途に合わせて試す

| やりたいこと | デモ | 読み込むモデル | 結果 |
|---|---|---:|---|
| 書いた字や写真の1文字を読みたい | [1文字認識](https://tsuyoshi-otake.github.io/kana-power-context/) | **0.89 MB** | 最大5候補、文章への追加 |
| 「富士□に登る」の□を読みたい | [文脈補正](https://tsuyoshi-otake.github.io/kana-power-context/#context) | 1.43 MB | 画像のみの第1候補と補正結果 |
| 縦書き・横書きの手書き写真を読みたい | [手書き原稿](https://tsuyoshi-otake.github.io/kana-power-context/hand.html) | 2.37 MB（KPC 5個・英数字・位置推定・辞書） | 書字方向、行ごとの本文、文字枠、TXT |
| 横書きの手紙やメモを読みたい | [A4に書く](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#write)・[写真を使う](https://tsuyoshi-otake.github.io/kana-power-context/a4.html) | 1.89 MB | 行ごとの本文、TXT |
| 見積書や申請書の表を読みたい | [帳票の見本](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#form) | 1.90 MB | セル、CSV、金額の検算 |

A4と帳票は試験版です。手書き風の合成原稿では、文脈補正で文字誤り率が **1.55%から0.11%** に下がりました。印刷の合成原稿18枚では **0.00%** でした。[全文OCRの評価条件](#印刷原稿の認識結果)もご確認ください。

## 1文字認識の評価

[Omniglot](https://github.com/brendenlake/omniglot)の手書きかな91字種を5分割し、各画像で第1候補が正しいかを調べました。誤りは画像だけのときの62枚から、前後の正解文字を与えると10枚に減りました。

| 実行環境と入力 | モデルサイズ | 正解率 | 正解数 |
|---|---:|---:|---:|
| ブラウザ・1文字の画像のみ | **0.89 MB** | **96.59%** | 1,758 / 1,820 |
| ブラウザ・1文字の画像と前後の正解文字 | **1.43 MB** | **99.45%** | 1,810 / 1,820 |
| Python軽量版・前後も画像で認識 | 2.80 MB | 99.12% | 1,804 / 1,820 |

> **99.45%は前後の正しい文字を入力した場合の値です。** 文脈は例文と単文字画像を組み合わせています。漢字を含む全6,540文字の実筆や、写真から文章を切り出す全文OCRの精度は、この表からは分かりません。

[分割別の正解数](results/v4.json) · [Python版の予測CSV](results/compact_cv.csv) · [評価の詳細](#軽量版の評価条件)

### 1文字版の使い方

1. [デモ](https://tsuyoshi-otake.github.io/kana-power-context/)の見本の上から、指・ペン・マウスで1文字書きます。写真なら画像を選ぶか、撮影、ドラッグ＆ドロップ、Ctrl+V / ⌘+V で貼り付け、目的の1文字を囲みます。
2. 候補を選び、**「文章に追加」** を押します。スマホでは画面上部に出る候補付きの追加ボタンも使えます。手書き欄は空になり、次の1文字を書けます。写真はそのまま残るので、次の文字を囲んでください。
3. 画面上部の **「入力した文章」** は直接編集できます。句読点・改行・末尾の1字削除・全文コピーに対応します。手書き欄の「クリア」で文章は消えません。文章の「全消去」は直後に「元に戻す」で取り消せます。
4. 次の文字を文脈で絞りたいときは **「文末を使う」** を押します。最終行の末尾から最大4文字が補正欄に入ります。前後の文字を自分で入れることもできます。[「富士山」の例を開く](https://tsuyoshi-otake.github.io/kana-power-context/#context)

文章は同じタブの `sessionStorage` に保持し、再読み込み時に復元します。保存が使えない環境ではページ内だけで使えます。筆跡と写真は保存しません。長く残したい文章は「全文コピー」で別の場所に保存してください。

## Webアプリに組み込む

[**開発ガイドで実行してみる ↗**](https://tsuyoshi-otake.github.io/kana-power-context/developer.html)　·　[1文字専用の仕様](sdk/single.md)　·　[手書き原稿版のAPI仕様](sdk/hand/README.md)　·　[フル版のAPI仕様とHTML](sdk/README.md)　·　[リリースとSHA-256](https://github.com/tsuyoshi-otake/kana-power-context/releases/tag/v0.8.0)

| v0.8.0の配布ファイル | 用途 | ZIP | 展開後 |
|---|---|---:|---:|
| [**kana-single.zip**](https://github.com/tsuyoshi-otake/kana-power-context/releases/download/v0.8.0/kana-single.zip) | 画像1文字、上位候補 | 約0.92 MB | **958,972 B** |
| [**kana-power-hand.zip**](https://github.com/tsuyoshi-otake/kana-power-context/releases/download/v0.8.0/kana-power-hand.zip) | 手書き原稿、縦横自動判定、専用デモ | 約2.38 MB | **2,579,486 B** |
| [kana-ocr.zip](https://github.com/tsuyoshi-otake/kana-power-context/releases/download/v0.8.0/kana-ocr.zip) | 1文字、文脈補正、A4、帳票 | 約3.02 MB | 3,194,504 B |

手書き原稿版は独立したSDKです。ZIPを展開し、`kana-power-hand/` 内で `python -m http.server 8000 --bind 127.0.0.1` を実行すると、[ローカルデモ](http://127.0.0.1:8000/)が使えます。専用の `createHandwritingReader()` は本文・行・書字方向を返します。各文字の矩形は `result.lines[i].characters[j].box`、候補は同じ文字の `candidates` から取得できます。展開後の容量は21ファイルの合計です。推論時には展開した重みや画像用のメモリも使います。

3種類ともJavaScriptとTypeScriptで使えます。1文字認識の文章欄はデモ側の機能です。1文字専用SDKは画像ごとに候補を返すので、アプリ側で選んだ文字をつなげます。[Apache License 2.0](LICENSE.txt) の条件で商用利用できます。[対象と再配布の条件](#商用利用と再配布)

### 1文字専用SDKで始める

1. ZIPを展開し、`kana-single/` フォルダを丸ごと静的ファイルの公開先に置きます。
2. その親フォルダで `python -m http.server 8000 --bind 127.0.0.1` を実行し、[実行例](http://127.0.0.1:8000/kana-single/example.html)を開きます。既存のHTTPSサーバーでも試せます。
3. アプリでは画像ファイルや描画済みのCanvasを渡します。外部CDNや追加パッケージは不要です。

```js
import { recognize } from './kana-single/kana.js';

const result = await recognize(file, { mode: 'single' });
console.log(result.text);        // 第1候補
console.log(result.candidates);  // 最大5候補
```

### 文脈や文書を扱う場合

フル版を展開し、`./kana-ocr/kana.js` から同じ `recognize` 関数を読み込みます。下のリンクで入力例、戻り値、コピー可能なコードを確認できます。

| 実行例 | 呼び出し | 本文以外の戻り値 |
|---|---|---|
| [文脈補正](https://tsuyoshi-otake.github.io/kana-power-context/developer.html#context) | `recognize(file, { mode: 'single', left: '富士', right: 'に登る' })` | `plain` に画像のみの第1候補 |
| [横書き文](https://tsuyoshi-otake.github.io/kana-power-context/developer.html#text) | `recognize(file, { mode: 'text' })` | `lines` に行と各文字の座標 |
| [罫線付き帳票](https://tsuyoshi-otake.github.io/kana-power-context/developer.html#form) | `recognize(file, { mode: 'form' })` | `blocks` にセル、`csv` にCSV、`checks` に検算結果 |
| [自動判定](https://tsuyoshi-otake.github.io/kana-power-context/developer.html#auto) | `recognize(file)` | `kind` で横書き文と帳票を区別 |

HTTPSかlocalhostで配信してください。ファイルを直接開くとWeb Workerが起動できません。読み込みに失敗した場合は、`.kpc` と `.wasm` の配信設定、フォルダ構成、ブラウザのWebAssembly SIMD対応を確認してください。

## モデルの小型化

### ブラウザ版の小型化

**v0.2.0から39.14%小型化**しました。画像で1文字を認識する際に使うモデルは3つです。文脈モデルは前後の文字を指定したときに追加し、A4用の重みは読み込みません。

| 用途 | v0.2.0 | v0.3.0 | v0.4.0 | v0.3.0からの削減率 |
|---|---:|---:|---:|---:|
| **1文字の画像のみ** | 1,457,021 B | 957,533 B | **886,795 B** | **7.39%** |
| 1文字＋前後の指定文字 | 1,998,409 B | 1,498,921 B | 1,428,183 B | 4.72% |
| A4全文OCR | 1,888,618 B | 1,888,618 B | 1,888,618 B | 0% |
| A4＋帳票の英数字 | 1,899,084 B | 1,899,084 B | 1,899,084 B | 0% |

1文字用の内訳は[主モデル](models/packed/single/power_ascii.kpc) 719,336 B、[かな補助1](models/packed/single/fold5.kpc) 68,578 B、[かな補助2](models/packed/single/hi_5.kpc) 98,881 Bです。[文字表を含む索引](web/single.json)と[Wasm](web/conv.wasm)を足すと **896,790 B** です。ここにはJavaScript、画面、実行時メモリは含みません。1 MBは1,000,000 Bで計算します。実行時のメモリ使用量はファイルサイズより大きくなります。

### 文字と書体ごとの比較

v0.3.0とv0.4.0に同じ画像を渡し、WebAssemblyで第1候補を比較しました。手書き・登録字形・印刷を合わせて10組、計51,629枚です。先頭2行は同じ1,820枚に対して入力条件を変えています。書体ごとの成績と実筆の成績は分けて掲載します。

| 評価対象 | 枚数 | v0.3.0 | v0.4.0 | v0.4.0の正解数 | 正解数の増減 |
|---|---:|---:|---:|---:|---:|
| Omniglot 手書きかな・画像のみ | 1,820 | 96.59% | **96.59%** | 1,758 | 0 |
| 同上・前後の正解文字あり | 1,820 | 99.45% | **99.45%** | 1,810 | 0 |
| Inoue 手書きひらがな | 1,000 | 94.00% | **94.00%** | 940 | 0 |
| Tomoe 登録字形 | 3,035 | 98.42% | **98.88%** | 3,001 | +14 |
| Noto Sans CJK JP Regular | 6,540 | 98.62% | **99.11%** | 6,482 | +32 |
| Klee One | 6,540 | 99.04% | **99.14%** | 6,484 | +7 |
| BIZ UDゴシック | 6,540 | 98.56% | **99.05%** | 6,478 | +32 |
| Noto Sans CJK JP Bold | 6,540 | 68.17% | **97.71%** | 6,390 | +1,932 |
| Zen Kaku Gothic New Bold | 6,534 | 78.63% | **98.36%** | 6,427 | +1,289 |
| しっぽり明朝 Regular | 6,540 | 97.61% | **98.29%** | 6,428 | +44 |
| BIZ UD明朝 Regular（設定固定後） | 6,540 | 98.18% | **98.61%** | 6,449 | +28 |

Omniglotの画像のみの正解数は、両版ともひらがな912/920、カタカナ846/900です。第1候補が変わった5枚のうち、2枚が正解に、2枚が不正解に、1枚が別の誤答になりました。前後の正解文字を与えた場合は、両版ともひらがな919/920、カタカナ891/900です。

学習側の画像だけで各分割の重みを調整しました。設定の選択にはOmniglotと外部8組の集計値も用いています。しっぽり明朝でいったん正解数が6,384枚から6,368枚に減ったため、学習用の4書体で字種間の点数を補正しました。Zen Kaku Gothic New Boldには未収録の6文字があり、両版の評価から除いています。

画像のみの判定方法を固定してから **BIZ UD明朝 Regular** を追加しました。正解率はv0.3.0で98.18%、v0.4.0で**98.61%** です。同系列の書体を含む比較です。実際の手書き文書や未知の書体で同じ精度を保証するものではありません。

初期化後の[1文字あたりの処理時間](benchmarks/latency.mjs)は、v0.3.0で37.11 ms、v0.4.0で39.41 msでした。Node.js 24.24.0（x64）の同一環境で32枚を8回処理した中央値です。実行ごとのばらつきがあり、端末や実行環境によって変わります。

[5分割の内訳](results/v4.json) · [追加9データの内訳](results/v4-glyphs.json) · [再構築と評価](benchmarks/README.md#ブラウザ用モデルの再構築と比較) · [v0.3.0の比較](https://github.com/tsuyoshi-otake/kana-power-context/tree/v0.3.0#ブラウザ版の小型化)

## 軽量版の評価条件

ひらがな46字種とカタカナ45字種を各20枚、計1,820枚使用しました。各字種の画像を4枚ずつ5組に分け、学習に使わなかった1組を順番に評価しています。筆者ごとの分割は保証されません。

ブラウザ版は学習に使わなかった分割の画像で正解数を集計します。設定選びにはその集計値も使いました。配布用のかな補助モデルは全20枚で学習しており、交差検証の際には分割ごとの別の重みを使います。Python版の9枚入力では中央の文字の左右に各4枚を配置し、前後の正解文字を与えずに中央を推定します。[文脈データと分割の内訳](docs/python.md#分割と結果の読み方)

## べき乗と文脈の使い方

[**重みの生成をブラウザで試す ↗**](https://tsuyoshi-otake.github.io/kana-power-context/#mechanism)　·　[重みの復元処理](web/models.js)　·　[出力層の学習](src/single.py)　·　[畳み込みのWasm実装](web/conv.c)

[Miles CranmerのMNIST実験](https://x.com/MilesCranmer/status/2137236204248764563)を日本語に応用しました。出力層では、ASCII文字のコードを11乗から20乗まで計算します。毎回下位64ビットを符号付き整数として読み取り、正規化すると、1バイトから10個の重みが得られます。

```js
// v0.4.0の1文字用主モデルでは、出力層の最初の文字は「5」
const code = BigInt('5'.charCodeAt(0)); // 53
const weights = Array.from({ length: 10 }, (_, j) => {
  const signed = BigInt.asIntN(64, code ** BigInt(11 + j));
  return Number(signed) / 2 ** 63;
});
```

画像を[WebAssembly SIMD](web/conv.wasm)で処理し、漢字・かななど6,540文字と棄却用の `REJECT` を合わせた **6,541クラスを一括判定**します。前後の文字を指定した場合は、左右各4文字までの情報で画像の上位64候補を[再評価](web/language.js)します。画面には上位5件までを表示します。

<details>
<summary>v0.4.0の圧縮方法、字種ごとの補正と太字対策</summary>

- 漢字を中心とする先頭635組について、従来は768個の特徴すべてに共通の28文字を使っていました。今回は特徴を64組に分け、[組ごとに12文字を選択](src/single.py)します。4書体から出力層を再調整し、かなと棄却を含む末尾20組は従来の95文字を利用できます。
- [KPCファイル](src/pack.mjs)は各組の出現頻度順に0〜11の番号を保存し、対応表も内蔵します。主な出力重みの種は、展開すると503,040バイトのASCII列に戻ります。前版から重みを更新した後、ファイルへの保存・復元で全184配列がバイト単位で一致することを検証しています。
- 学習用の4書体から、字種ごとの点数の偏りも推定します。先頭6,350クラスの補正値は、10文字ごとに3個のASCIIコードと全体で共有する3個の係数から同じ整数オーバーフロー方式で復元します。補正の前後でこのグループの最高点をそろえ、かなとの比較に影響しないようにします。
- [単文字の前処理](web/vision.js)でインクの面積と隣接画素の差から線の太さを推定します。太く密な字は輪郭だけを薄くして主モデルに渡します。かな補助モデルには元の画像を渡し、線幅に応じて候補の点数を調整します。追加の推論はありません。

</details>

## A4全文OCRと帳票認識（試験版）

[**A4に直接書く ↗**](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#write)　·　[写真や見本から読む](https://tsuyoshi-otake.github.io/kana-power-context/a4.html)　·　[見積書をCSVにする](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#form)

横書きの文書や罫線で区切られた帳票を1枚ずつ処理します。**A4版は横書き専用で、段組み・PDFには未対応**です。縦書きの手書き写真には[手書き原稿版](https://tsuyoshi-otake.github.io/kana-power-context/hand.html)をお使いください。金額、氏名、番号は元の画像と照合してください。v0.8.0でもA4と帳票の重みは変更していません。

<details>
<summary>手書き・撮影・校正・CSV保存の操作と制限</summary>

### デモの使い方

**画面に書く**　「手書き」を押してA4用紙を開き、字間と行間を少し空けて横書きします。何行か書いたら「全文を認識」を押してください。罫線は表示専用で、認識には筆跡だけを使います。

- 細かい字を書くときは「＋」で拡大し、「移動」で用紙をドラッグしてから「ペン」に戻します。
- 「消しゴム」で部分的に消せます。矢印で1画ずつ元に戻したり、やり直したりできます。「全消去」も元に戻せます。
- 認識後は「書き足す」で同じ用紙に追記できます。筆跡はページを開いている間だけ残ります。再読み込みや別ページへの移動で消えます。

**写真で試す**　A4全文OCRのページではA4縦の見本を自動で読み取ります。自分の原稿は「画像を選ぶ」「撮影」「貼り付け」、ドラッグ＆ドロップ、Ctrl+V / ⌘+V で取り込めます。紙を正面から撮影し、机や余白は「切り抜き」で除いてください。「白黒反転」で黒地に白い文字も試せます。

**読み取り結果を直す**　「文字枠」で区切りを確認します。隣の字とつながったら文字幅を「狭め」、部首が別々の字になったら「広め」にして「再認識」を押します。原稿か本文の文字を選ぶと候補が出ます。「文脈で補正」のオン・オフで結果を比較し、必要に応じて本文を直接編集して、コピーまたはTXT保存できます。

### 納品書や手書きの申請書を読む

[帳票の見本](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#form)では、架空の見積書を描画して写真と同じ処理で読み取ります。単価を変えて、金額の確認表示がどう変わるか試せます。

1. 用紙の外周と表全体が写った画像を読み込みます。自動判定が違ったときは「原稿」で「罫線付き帳票」または「横書き」を選び、「再認識」を押します。筆跡・文字幅・傾き補正の設定は横書き用です。帳票は罫線を使って自動補正します。
2. 表のセルを選ぶと、元画像の対応箇所が分かります。「要確認」で黄色の項目を順に移動し、セルを直接編集できます。黄色は見直しの目安です。氏名、コード、口座番号、金額などは表示色を問わず原稿で確認してください。
3. 「単価」「数量」「金額」の列がそろうと、単価×数量と各行の金額を照合します。対応する欄があれば明細の和と小計、小計＋消費税と合計も照合します。対象は整数の円と数量です。数字同士の計算が合っても、転記が正しいとは限りません。
4. 訂正結果をコピーまたはTXT保存するとタブ区切りになります。CSVはUTF-8のBOM付きです。表計算ソフトで先頭のゼロを保つには、番号列を文字列として取り込んでください。数式として解釈され得る値には先頭にアポストロフィを付けます。

**対応範囲**　画像1枚の横書き・1段組みの文章（上限2,500字）と、罫線で区切られた帳票（上限1,200項目）に対応します。通常の文章では漢字・ひらがな・カタカナを認識し、「、」「。」を形と位置から推定します。帳票では印刷見出し、手書きの日本語、数字・英大文字のコード、日付などを扱います。

**A4版が苦手な原稿**　A4版は縦書き・段組み・PDFには未対応です。つながった筆跡、細かいフリガナ、手書きの固有名詞、印影に重なる文字、複雑な結合セル、罫線が途切れた表、強い遠近歪みで誤りが出ます。印影の本人確認や真正性の判定は行いません。端末の日本語フォントによって印刷文字の結果が変わります。

</details>

## 入力画像とOCR結果

左が入力、右がブラウザから取り出した未修正の認識結果です。[YomiTokuのデモ](https://github.com/kotaro-kinoshita/yomitoku#readme)を参考に、同じ原稿を左右で見比べられるようにしました。[画像の生成コード](benchmarks/gallery.cjs)

### 見積書から明細と合計を読み取る

[![見積書の原画像とOCR結果。ノートなど3行の明細と合計5,280円を読み取り、金額を照合](docs/ocr-form.png)](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#form)

[**この見積書で試す ↗**](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#form)　単価や数量を書き換えると、金額が合わない行を確認できます。見積書はデモ用で、下の全文比較には含めていません。

### 手書き風の手紙を行ごとに読み取る

[![合成した手紙とOCR結果。「お元気でお過ごしですか」から始まる12行154文字が一致](docs/ocr-letter.png)](docs/ocr-letter.png)

開発用の手紙は12行・154文字すべて一致しました。手書き風のお知らせでは「机」を「帆」、「椅子」を「権子」と読み間違えました。[手書き入力を試す ↗](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#write)

<details>
<summary>旧版の実画像3枚での読み取り例（v0.2.0以降は未再評価）</summary>

| 画像ごとの採点項目 | Kana Power Context | YomiToku |
|---|---:|---:|
| 手書きの短文・行の完全一致 | **3 / 3行** | 0 / 3行 |
| 印刷の納品書・明細の値 | 15 / 15項目 | 15 / 15項目 |
| 手書きの申請書・明細の値 | 15 / 15項目 | 15 / 15項目 |
| 同じ申請書・コード、銘柄名、数量が同じ行にそろう | **5 / 5行** | 0 / 5行 |

目視で正解を決め、文字をNFKCで正規化し空白を除いて照合しました。値の一致は表内にあるかを、行の一致は同じ行の対応する列にあるかを調べました。申請書では両者とも値を読み取れましたが、YomiTokuでは行の対応がずれました。採点外の住所やフリガナなどには本方式でも誤りがあります。原画像と個別の読み取り内容は非公開で、再現用の比較には含めていません。

</details>

## 印刷原稿の認識結果

**印刷18枚・延べ2,395文字で文字誤り率0.00%**。v0.2.0で再評価した結果です。v0.5.0の通常モードでもA4用の重みと判定方法は同じです。

| ブラウザ版の評価 | 枚数 | 正解文字数 | 誤り |
|---|---:|---:|---:|
| 調整に使った原稿 | 6 | 723 | 0件 |
| 別の3文書をゴシック体・明朝体・太字で再評価 | 9 | 1,236 | 0件 |
| **追加の3文書** | **3** | **436** | **0件** |

横書きの12文書を画像にした試験です。**画像を作ったフォントが認識端末にもある条件**で、撮影した紙や未知のフォントの精度は未測定です。書体を変えた9枚は、[初回の2件](results/ocr-print-initial.json)を調べてから再評価しました。[入力文](benchmarks/print-pages.json) · [追加12枚の全出力](results/ocr-print.json) · [再現手順](benchmarks/README.md#印刷原稿をブラウザで検証する) · [デモの手書き0.11%の測定条件](#a4比率の合成原稿での検証)

## YomiTokuとの全文OCR比較

**調整に使った印刷6枚で、本方式は誤り0件、YomiTokuは1件でした。** [YomiToku 0.16.3](https://github.com/kotaro-kinoshita/yomitoku)との比較は、上の表の最初の6枚が対象です。切り出しを含めてページ全体を採点しました。

| 印刷原稿 | 正解文字数 | Kana Power Context | YomiToku |
|---|---:|---:|---:|
| 旅行記・お知らせ・食材リスト | 360 | **0.00%（0件）** | **0.00%（0件）** |
| 手紙・業務メモ・買い物リスト | 363 | **0.00%（0件）** | 0.28%（1件） |
| **印刷6枚の文字誤り率** | **723** | **0.00%（0件）** | 0.14%（1件） |

文字誤り率（CER）は小さいほど高精度です。[前回の評価](https://github.com/tsuyoshi-otake/kana-power-context/blob/252fdbf497ca4d65de5ccf2e25a7a5ed20c1c307/results/ocr-holdout.json)では、旅行記などの印刷3枚に4件の誤りがありました。現在はブラウザ版でも、端末のフォントを使わないNode.js版でも、この6枚で誤りはありません。

<details>
<summary>手書きも含めた全文比較と、集計方法による違い</summary>

| 評価対象 | 正解文字数 | Kana Power Context | YomiToku |
|---|---:|---:|---:|
| 旅行記など3文書の合成手書きと印刷 | 720 | **0.28%（2件）** | 1.94%（14件） |
| うち合成手書き3枚 | 360 | **0.56%（2件）** | 3.89%（14件） |
| うち印刷3枚 | 360 | **0.00%（0件）** | **0.00%（0件）** |
| 手紙など別の3文書の合成手書きと印刷 | 726 | **0.00%（0件）** | 0.14%（1件） |

**旅行記などの6枚では、段落化後の全文CERで本方式がYomiTokuを上回りました。** お知らせの最終行「ご協力ありがとうございます」がYomiTokuの段落出力に2回現れ、13文字分の挿入になったためです。段落化前の検出枠を上から並べると、YomiTokuは**0.14%（1件）**です。全文が完全一致した枚数は両方式とも5枚でした。

手書きは登録字形を並べた合成原稿です。前版と比べ、食材リストの誤りは3件から0件に、お知らせの誤りは1件から2件になりました。実際の筆者や撮影条件を変えた比較は今後の課題です。

</details>

[再現手順と原稿別の成績](benchmarks/README.md)　·　[旅行記など6枚の全出力](results/ocr-holdout.json)　·　[手紙など6枚の全出力](results/ocr-comparison.json)

### A4比率の合成原稿での検証

| 描画条件 | 検出行数 | 画像のみのCER | 文脈補正後のCER |
|---|---:|---:|---:|
| 水平・等間隔 | 20 / 20 | 0.99%（3件） | 0.00%（0件） |
| 約2.3度の傾き・位置と大きさにばらつき | 20 / 20 | 0.66%（2件） | 0.00%（0件） |
| 約−4.6度の傾き・字間を狭め、ばらつきを拡大 | 20 / 20 | 2.98%（9件） | 0.33%（1件） |
| **3条件の合計** | **60 / 60** | **1.55%（14件）** | **0.11%（1件）** |

「入ロ」のカタカナの「ロ」が、文脈補正で漢字の「口」に変わり「入口」と読めました。最も傾いた原稿で「港に向かう」を「港し向かう」と読む誤りが残りました。

[Tomoe](https://github.com/hiroyuki-komatsu/tomoe_data)の登録字形から同じ20行・302文字を3条件で描画しました。各画像は1,100 × 1,556ピクセルです。正解文字列と読み取り結果から改行を除き、文字の挿入・削除・置換の最小回数を正解文字数で割った文字誤り率（CER）を計算します。小さいほど正確です。文字の切り出しも含めて評価します。

同じ字形と文章を再利用した開発用の試験です。句読点のない漢字・ひらがなの文章を使い、検出ミスの修正にも使用しました。独立した実筆原稿での精度は未測定です。[全入力文と認識結果](results/page_eval.json) · [再現コード](src/page_eval.mjs)

[all.tdic](https://github.com/hiroyuki-komatsu/tomoe_data/blob/main/all.tdic) をダウンロードして次のコマンドを実行してください。スクリプトが入力のハッシュを検証します。

```sh
node src/page_eval.mjs /path/to/all.tdic
```

## 全文OCRの仕組み

<details>
<summary>行と文字の分割、濁点の処理、フォントの照合、罫線とセルの検出</summary>

[紙面の前処理](ocr/contrast.js) → [傾き補正と罫線の除去](ocr/paper.js) → [行・文字の切り出し](ocr/layout.js) → [1文字の認識](web/vision.js) → [行全体の文脈補正](ocr/sequence.js)

- 最大±8度の範囲で行の傾きを推定します。文字同士の隙間と字幅から行内の分割位置を決めます。漢字の偏と旁を別の文字にしないよう、複数の区切り方を比較します。
- A4用の軽量モデルとWebAssembly SIMDを使います。出力層では、ASCII 1文字を11〜20乗し、64ビット整数のオーバーフローを利用して10個ずつ重みを作ります。画像モデル3ファイルと文脈モデル2ファイルは合計 **1,888,618バイト**。実行コード・ラベル表・使用メモリは含みません。
- [濁点を分離](ocr/dakuten.js)して本体も同じモデルで読みます。例えば「バ」と「ド」で迷ったとき、本体が「ハ」に見えれば「バ」を優先します。[小書き文字・長音符](ocr/kana-shape.js)は周囲との大きさや位置を比べます。手書きで候補が拮抗したときは、[線を細くした画像](ocr/ink-views.js)も使います。これらの処理に追加のモデルは使いません。
- [印刷原稿](ocr/typeset.js)では文字の中心間隔と高さのそろい方を調べ、分かれた画を再結合します。文脈と字形が食い違うときは横線の本数や濁点を照合します。ブラウザでは[端末の日本語フォント](ocr/font-check.js)との一致が強い場合に候補を再判定します。照合用の字形は処理中に生成し、配布モデルには追加していません。
- 漢字とかなの混在を想定し、画像認識は `--balanced` 相当です。各字の上位10候補（手書きで上位の差が小さい場合は16候補）から行全体の経路をViterbi法で探索し、前後2字ずつを使って再採点します。低頻度の候補への過剰な補正を抑えるため、事前確率の補正項に下限を設けています。前後の正解文字は使いません。
- 行が密着する箇所では横方向の画素数が少ない境界を探し、上下の筆跡に合わせて区切りをずらします。短い原稿でかなの種類がそろう場合は、各字の候補に共通する文字種を文脈補正に使います。

### 帳票の仕組み

- [罫線から傾きと遠近歪みを推定](ocr/grid-fit.js)し、[交点から表とセルを検出](ocr/grid.js)します。表の外側にある文字も読み、[見出しと列の位置](ocr/forms.js)から項目ごとに読み方を選びます。
- [印刷文字](ocr/printed.js)は端末のフォントで作った字形と照合します。[手書きの欄](ocr/pen-cell.js)には日本語モデルを使い、濁点・小書き文字などを考慮します。会社名や銘柄名では画像の候補に含まれる一般的な業種名・法人種別を再採点します。
- [帳票用の英数字モデル](ocr/latin.js)は合成字形88,800枚で学習した37分類の小型ネットワークです。日本語モデルと同じく11〜20乗の下位64ビットから重みを復元します。追加のパラメータは10,466バイトで、日本語と合計 **1,899,084バイト**。JavaScript上のBase64表記、ラベルや実行コード、メモリ消費はモデルサイズに含めていません。1文字認識にはこの追加モデルを読み込みません。
- [金額照合と出力](ocr/amounts.js)は認識後に行い、計算結果で読み取った金額を上書きしません。

</details>

### 白黒反転や明るさの変化に対する不変性

[Philip Mocz氏のNoetherによるMNISTの例](https://github.com/pmocz/noether/blob/main/examples/mnist/tiny_mnist.py)を参考に、A4版では局所平均を引いた値を使います。数値計算の都合で平均の割り算は行いません。[Lean 4の証明](proof/Contrast.lean)はこの方式に合わせて直接記述しました。

画素の整数輝度を $Y_i$、その近傍を $W_i$ とし、各画素で $d_i = |W_i|Y_i - \sum_{j\in W_i} Y_j$ を計算します。絶対値が最大の $d_i$ を選び、その符号付きの値を $r$ とします。同じ絶対値が並ぶときは走査順で最初の画素を使います。しきい値 $t$ に対して $r(255d_i-tr)>0$ の画素が文字です。画像が一様なら全画素が背景です。

輝度が一律に $Y'=cY+b$（$c\ne0$）に変わると $d_i$ と $r$ がともに $c$ 倍され、判定式の左辺は $c^2$ 倍になります。白黒反転を含め、同じ文字マスクが得られます。JavaScript側では積の符号だけを比較し、大きな積の丸めを避けます。

- **証明の範囲**　同じ近傍としきい値のもとで、整数輝度間で厳密に表せる非ゼロの有理数倍率と一様な加算を対象にします。マスクが同一なら、同じ決定的な後段処理と固定した重みを使う限り出力も一致します。モデルを再学習した後も、その新しい重みを固定して同じ比較ができます。
- **実装のテスト**　128枚の疑似乱数RGB画像と5種類の変換、計640組でマスクの一致を検査します。高速な実装と、各近傍を直接足し合わせて任意精度整数で判定する参照実装も比較します。
- **限界**　撮影時の白飛び・黒つぶれ、JPEG圧縮、リサイズ時の丸め、部分的な影などは証明の対象外です。証明が保証するのは変換前後の一致です。認識の正しさやブラウザ実装全体を形式検証したものではありません。

```sh
lean proof/Contrast.lean
npm test
```

## Python版の使い方

[Pythonの実行・評価・再学習](docs/python.md)に、軽量版と標準版の比較、9枚の文字画像を使う `--center`、アセンブリ版の検査、学習手順をまとめました。Python版はNPZ形式の実験用モデルで、ブラウザ版のKPCとは重みやサイズが異なります。

- [軽量モデルと標準モデル](docs/python.md#python版の軽量モデルと標準モデル)
- [第1候補の正解率](docs/python.md#第1候補の正解率)・[他の文字への影響](docs/python.md#他の文字への影響)
- [整数オーバーフローと文脈の比較](docs/python.md#べき乗と文脈の使い方)・[検証と再学習](docs/python.md#検証と再学習)

## 検証と再学習

配布済みの重みとWasmを使ってローカルでデモを開けます。テストとSDKのビルドはNode.js 22以降で実行してください。

```sh
git clone https://github.com/tsuyoshi-otake/kana-power-context.git
cd kana-power-context
npm test
npm run build:sdk
python -m http.server 8000 --bind 127.0.0.1
```

[1文字認識](http://127.0.0.1:8000/)・[手書き原稿](http://127.0.0.1:8000/hand.html)・[A4全文OCR](http://127.0.0.1:8000/a4.html)・[開発ガイド](http://127.0.0.1:8000/developer.html)を開けます。SDKは `run/kana-single.zip`、`run/kana-power-hand.zip`、`run/kana-ocr.zip` に出力されます。

[ブラウザ版の再構築・評価](benchmarks/README.md#ブラウザ用モデルの再構築と比較) · [デモの動作テストと画面の再生成](benchmarks/README.md#readmeの画像を再生成する) · [A4とYomiTokuの比較手順](benchmarks/README.md#手元で再実行する) · [ファイルのSHA-256](SHA256SUMS)

## 商用利用と再配布

本プロジェクトが権利を持つコードと学習済み重みは、[Apache License 2.0](LICENSE.txt) の条件で商用利用・改変・再配布できます。個別の許可やライセンス料は不要です。

| 対象 | 条件と出典 |
|---|---|
| 本プロジェクトのコード、`web/conv.wasm`、かな補助・文脈モデルの自作重み（`models/`、`models/compact/`、`models/packed/`）、帳票用・手書き原稿用の英数字モデル（`ocr/latin-data.js`、`ocr/hand-latin-data.js`） | Apache License 2.0 |
| KanjiDNN v4改変版（標準版と軽量版の `power_ascii.npz`、ブラウザの `power_ascii.kpc`）、元のラベル表 | [原版](https://huggingface.co/gaiseras/kanjiDNN)と同じ Apache License 2.0。改変内容は [NOTICE.txt](NOTICE.txt) に記載 |
| 手書き原稿版だけに含む `models/packed/terms.bin` | [Mozcオープンソース辞書](https://github.com/google/mozc/tree/master/src/data/dictionary_oss)を加工。[ライセンス](data/MOZC-LICENSE.txt)と[辞書の著作権表示](data/MOZC-DICTIONARY-NOTICE.txt)を同梱 |
| 実筆見本・買い物メモの [Omniglot画像36枚](web/handwriting/README.md) | [MIT](web/handwriting/LICENSE.txt) © 2015 Brenden Lake |
| Tatoeba由来の文例断片（`data/long_test.npz` の文字列部分） | [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/)。[提供者一覧](data/TATOEBA-AUTHORS.txt) と [文ID](results/long_cv.csv) を参照 |

**再配布する場合**は、[LICENSE.txt](LICENSE.txt) の全文を添付し、[NOTICE.txt](NOTICE.txt) の該当する帰属表示を読める形で残してください。変更したファイルには変更した旨を明記し、ソースを配布する場合は関連する著作権表示などを保持してください。詳しくはライセンス第4条をご覧ください。手書き原稿版を配布する際は、同梱の辞書とOmniglotの権利表示も残してください。

**第三者の素材**には各提供元の条件が適用されます。デモ用に同梱したOmniglotの36枚を除き、学習・評価用の原画像、フォントファイル、元の文例集は同梱していません。SDKのZIPには見本画像も含みません。かな補助モデルの追加学習に使った [real-handwritten-kana](https://huggingface.co/datasets/JustANormalTinkerer/real-handwritten-kana) については、配布ページでライセンスを確認できませんでした。このプロジェクトの許諾は、第三者の素材を利用・再配布する権利まで保証するものではありません。

## 参考文献・ライセンス

- [KanjiDNN v4 / Andreas Gaiser](https://huggingface.co/gaiseras/kanjiDNN) の特徴抽出器を圧縮し、出力層をASCIIのべき乗による方式に置き換えた。
- [Liangほか、ICFHR 2016](https://web.tuat.ac.jp/~nakagawa/pub/2016/pdf/Liang_ICFHR2016.pdf) の候補列、3文字の言語モデル、経路探索を参考にした。今回は分割済み文字画像を扱い、同論文の数値とは直接比較できない。
- [Tatoeba](https://tatoeba.org/en/downloads) の日本語文を使用。出典およびデータ提供者は NOTICE.txt と data/TATOEBA-AUTHORS.txt を参照。
- [Google Mozc](https://github.com/google/mozc/tree/master/src/data/dictionary_oss) の辞書を使った従来の単文字向け実験では、カタカナの正解が879件から875件に減ったため不採用とした（src/mozc.py、results/combined.log）。手書き原稿版は[別の処理](src/hand_terms.py)で選んだカタカナ語と漢字の組み合わせを、複数文字に対して使う。
- [Omniglot](https://github.com/brendenlake/omniglot)、[Inoue](https://github.com/inoueMashuu/hiragana-dataset)、[real-handwritten-kana](https://huggingface.co/datasets/JustANormalTinkerer/real-handwritten-kana) などの利用元は NOTICE.txt にまとめた。
