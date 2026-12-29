# 横書きの文字の区切りを、行画像から選び直す

JaWildText の実筆1,065枚で、手書き原稿版の全文スコアが **0.6872 → 0.7007** に上がりました。SDKは展開後 **2,832,038バイト** です。英字と数字で改善が大きく、76枚では悪化しました。実験ブランチに限った結果です。[公開デモ](https://tsuyoshi-otake.github.io/kana-power-context/hand.html)と通常のSDKは引き続き v0.8.1 の認識器を使います。

## 手元で試す

Node.js 22以上で、このブランチのルートから実行します。出力先には新しいディレクトリを指定します。学習や評価データのダウンロードは不要です。

```sh
npm install --no-save --package-lock=false esbuild@0.28.2
node sdk/build-hand.mjs run/hand-refinement --line-refinement
python -m http.server 8000 --bind 127.0.0.1 --directory run/hand-refinement
```

[手元のデモ](http://127.0.0.1:8000/)で横書きのメモを貼り付けてください。「文字枠」をオンにすると、本文で選んだ字がどの位置から読まれたか分かります。数値や人名は原稿と照合してください。入力画像は端末内で処理します。組み込み方と型は[手書き原稿版のSDK](../../sdk/hand/README.md)と共通です。

## YomiTokuと論文から取り入れたこと

[YomiToku 0.16.2 の OCR](https://github.com/kotaro-kinoshita/yomitoku/blob/v0.16.2/src/yomitoku/ocr.py)は、検出した領域の座標を認識器に渡します。デフォルトの[検出器](https://github.com/kotaro-kinoshita/yomitoku/blob/v0.16.2/src/yomitoku/text_detector.py#L39)は `dbnetv2_1`、[認識器](https://github.com/kotaro-kinoshita/yomitoku/blob/v0.16.2/src/yomitoku/text_recognizer.py#L65)は `parseq-middle-dynw-v5` です。[領域の補正](https://github.com/kotaro-kinoshita/yomitoku/blob/v0.16.2/src/yomitoku/data/dataset.py#L118-L135)では四隅を使って切り出し、縦長の画像を回転します。標準のPyTorch経路では幅を可変にし、[設定](https://github.com/kotaro-kinoshita/yomitoku/blob/v0.16.2/src/yomitoku/configs/cfg_text_recognizer_parseq_middle_dynw_v5.py#L52-L53)では順に文字を読んだ後で[左右の文脈による再判定](https://github.com/kotaro-kinoshita/yomitoku/blob/v0.16.2/src/yomitoku/models/parseq.py#L280-L301)を1回行います。

本実験で採用したのは、幅の異なる文字を含む領域をまとめて読み、前後の情報で再判定する考え方です。既存の行抽出器と日本語の単文字モデルを再利用し、小さな畳み込みネットワークを追加しました。YomiTokuのコードや重みは取り込んでいません。DBNetやPARSeqの再実装、CTCによる学習も今回の範囲外です。

1. **最初の読み取りを残す。** [初回の判定](../../ocr/hand-page.js)で紙の処理方法、書字方向、どの行画像を使うかを決めます。縦書きと、画像が小さすぎる行、極端に長い行は従来の経路を使います。
2. **行の画像から文字と位置を同時に推定する。** [横書きの行](../../ocr/hand-strip.js)の局所的な上下のずれを追い、高さ24の可変幅画像にします。8層の一次元畳み込みで、前後を含む29列を見て、各列の英数字・記号、対象外、句読点、空白を区別し、文字中心の強さも予測します。日本語の字種は既存モデルが判定します。
3. **分割と結合を選び直す。** [複数の切り方](../../ocr/hand-script.js)に行画像の得点を加え、動的計画法で文字列を再計算します。例えば、最初に「ロ」1字とした区間を「20」の2字に変える選択肢を残します。この例は[境界を検証する単体テスト](../../tests/hand-strip.test.js)です。
4. **和文の誤置換を抑える。** [二つの読み取り](../../ocr/hand-refine.js)が同じ位置で終わる区間ごとに、左右の文字種と初回の確信度を見て選びます。例えば「ビル」の途中で「ル」が「IL」に分割されるのを抑えます。採用した文字枠を元画像の座標に戻し、辞書と文脈による補正を適用します。

設計の参考にしたのは、[DBNetの拡張と領域検出](https://arxiv.org/abs/2202.10304)、[PARSeq論文](https://arxiv.org/abs/2207.06966)と[原著者の実装](https://github.com/baudm/parseq)、[行上を移動しながら文字を判定する畳み込みモデル](https://arxiv.org/abs/1709.01727)です。

## 実筆での比較

| JaWildText handwriting_ocr | v0.8.1 | 今回の試作 | YomiToku 0.16.2 公表値 |
|---|---:|---:|---:|
| 全1,065枚 | 0.6872 | **0.7007** | 0.9069 |
| 横書き772枚 | 0.6526 | **0.6713** | 0.9181 |
| 縦書き293枚 | 0.7783 | 0.7783 | 0.8776 |
| 開発用32枚を除く1,033枚 | 0.6821 | 0.6959 | — |
| 開発用に登場しない書き手29人の515枚 | 0.6313 | 0.6453 | — |
| 無地以外の紙468枚 | 0.6222 | 0.6384 | — |

[評価手順](README.md)に従って、画像ごとに `max(0, 1 − 編集距離 / 正解の文字数)` を計算し、平均しました。空欄も含めて410枚で改善、579枚で同点、76枚で悪化しました。全文完全一致は両版とも1枚です。YomiTokuの値は[Stockmark-OCR 公開ベンチマーク](https://huggingface.co/stockmark/Stockmark-OCR)からの引用です。同一環境での再実行はしていません。

| 全ページの編集数 | v0.8.1 | 今回の試作 |
|---|---:|---:|
| 余計な文字の挿入 | 5,647 | 4,957 |
| 別の文字への置換 | 23,527 | 22,598 |
| 文字の脱落 | 7,486 | 7,297 |
| 合計 | 36,660 | 34,852 |
| 文字誤り率（合計 ÷ 正解116,075文字） | 31.58% | 30.03% |

正解文字種別の置換と脱落を合計すると、英字は4,113→3,484、数字は3,115→2,856、カタカナは6,721→6,656、漢字は8,383→8,346、ひらがなは4,797→4,791でした。英数字の改善に比べ、和文の改善は小さいままです。

### 行が見つかっていても字数が合わない

実験後に、v0.8.1の行の外接矩形と正解行の外接矩形がIoU 0.75以上で一対一に対応した横書きの行だけを抽出し、両版の同じ行番号で比べました。英数字はNFKC正規化後の `0–9`、`a–z`、`A–Z` です。下表では行間の改行を除きます。

| 固定した対象 | 正解の字数と一致した行 | 文字誤り率 |
|---|---:|---:|
| 英数字を含む1,590行 | 418 → 488 | 37.99% → **34.78%** |
| 英数字を含まない1,993行 | 933 → 934 | 24.30% → **23.74%** |

行検出のF1は、IoU 0.50で両版とも92.84%、IoU 0.75で84.36%→84.37%です。すべての行の字数が正解と一致した原稿は20→23枚でした。JaWildTextに1文字ごとの正解矩形はないため、字数の一致だけでは文字位置の正しさは判定できません。

**次に試すのは、日本語も含む行全体での学習です。** 今の文字枠と最大5候補を固定し、正解を参照して最善の組み合わせを選んだ場合の上限は0.7428です。候補の制約を外して各行の字数だけを固定しても上限は0.9140です。どちらも事後計算による理論上限です。[SVTRv2](https://arxiv.org/abs/2411.15858)などを参考に、文字ごとの正解位置を必要としないCTCで、行画像と正解文字列の対応を学習する案を優先します。未使用の書き手を別に確保し、字数のずれ、英数字と日本語の混同、認識時間を分けて評価する必要があります。

## 学習、サイズ、検証

- [単文字の生成手順](../../src/hand-latin.md)と同じ30書体、自作の筆画、Omniglotを使い、単文字96,000枚の先頭93,000枚から30,000行を合成しました。29,200行で学習し、残り800行で動作確認しました。元の単文字は両方で共有しています。JaWildTextは重みの学習に使っていません。全件の集計を比較してパラメータと和文保護条件を選んだため、未知データに対する保証はできません。
- 追加モデルにも[整数オーバーフローによる重みの復元](../../src/power.py)を使います。1バイトのコードを11〜20乗し、下位64ビットを符号付きとして解釈します。重み10個を14組のコードと係数、尺度で近似します。バイアスなどを含むバイナリは186,356バイト、[JavaScriptへの埋め込み](../../ocr/hand-strip-data.js)は248,503バイトです。
- SDK全21ファイルの合計で2,579,662→2,832,038バイトです。Wasm、辞書、デモ、文書を含む展開後の値です。メモリ消費量や通信量は別です。1文字版と帳票版には追加モデルを読み込みません。
- 全件評価では[従来と同じ方法](README.md)で、積和順を維持したCPU実装と、入力画素と切り出し位置が一致した初回の認識結果を再利用しました。行の抽出、候補の再判定、字数と文字枠の確認は全件で行いました。評価用の正解文字列、方向、座標、書き手は推論に渡していません。
- 別途、開発用32枚と残りから等間隔に選んだ32枚をビルドしたSDKのJavaScriptとWasmだけで再計算しました。本文、方向、文字数、候補の順序が全64枚で一致しました。Chromiumで実筆の横書き1枚、縦書き1枚について、画像選択と貼り付け、本文、文字枠、TXT保存も確認しました。1,065枚すべてをブラウザで測定した値ではありません。

## 評価の再現

上記の手順で実験用SDKを作った後、ルートで実行します。初回のみデータを準備します。全件の推論には時間がかかります。各モードは既存の出力を再利用するため、別の実装で試す際は以前の出力を退避してください。

```sh
python -m pip install -r benchmarks/jawildtext/requirements.txt
python benchmarks/jawildtext/download.py
python benchmarks/jawildtext/prepare.py
node benchmarks/jawildtext/bench.mjs refined64
node benchmarks/jawildtext/verify.mjs --refined
node benchmarks/jawildtext/bench.mjs hand
node benchmarks/jawildtext/bench.mjs refined
node benchmarks/jawildtext/bench.mjs boxes
node benchmarks/jawildtext/bench.mjs refined-boxes
python benchmarks/jawildtext/strip_report.py > benchmarks/jawildtext/actual-refinement.json
diff -u benchmarks/jawildtext/{refinement,actual-refinement}.json
```

[全件の集計](refinement.json)の `diagnostics.unseen_writers` では `baseline` が v0.8.1、`hand` が試作版です。正解文、画像、各原稿の推論結果はリポジトリに含めていません。通常の `npm run build:sdk` はリリース済みの推論器を同梱します。正式版のソースからの再ビルドとハッシュ照合にはタグ `v0.8.1` を使ってください。

### 追加モデルの再学習

[学習用入力](../../src/hand-latin.md)とONNX 1.24.0を用意し、リポジトリのルートで実行します。学習をやり直すときも配布中の重みを直接上書きしません。

```sh
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
python src/train_hand_latin.py --fonts cache/fonts --out cache/hand-strip --glyphs-only
for i in 0 1 2 3 4; do python src/hand_strip_data.py "$i"; done
python src/train_hand_strip.py
sha256sum cache/hand-strip/hand-strip-data.js ocr/hand-strip-data.js
```

この実験の重みファイルのSHA-256は `88072ffb4662079f49050bd43143d29e6f14b885093d1716097fac5eb6886ff7` です。CPUの演算順序やフォントの描画環境によって再学習時に差が出ることがあります。
