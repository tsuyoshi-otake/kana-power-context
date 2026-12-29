# 英数字を含む横書き行の比較用モデル

行画像から英数字の区切りを推定する比較用モデルの仕組みと学習手順です。ソースから `node sdk/build-hand.mjs run/hand-refinement --line-refinement` で作成できます。配布版の手書き原稿OCRには[日本語の行認識器](japanese-ctc.md)と[実筆で学習した分割・結合の処理](handwritten-lattice.md)を使います。[配布版の評価](README.md)

## YomiTokuと論文から取り入れたこと

[YomiToku 0.16.2 の OCR](https://github.com/kotaro-kinoshita/yomitoku/blob/v0.16.2/src/yomitoku/ocr.py)は、検出した領域の座標を認識器に渡します。デフォルトの[検出器](https://github.com/kotaro-kinoshita/yomitoku/blob/v0.16.2/src/yomitoku/text_detector.py#L39)は `dbnetv2_1`、[認識器](https://github.com/kotaro-kinoshita/yomitoku/blob/v0.16.2/src/yomitoku/text_recognizer.py#L65)は `parseq-middle-dynw-v5` です。[領域の補正](https://github.com/kotaro-kinoshita/yomitoku/blob/v0.16.2/src/yomitoku/data/dataset.py#L118-L135)では四隅を使って切り出し、縦長の画像を回転します。標準のPyTorch経路では幅を可変にし、[設定](https://github.com/kotaro-kinoshita/yomitoku/blob/v0.16.2/src/yomitoku/configs/cfg_text_recognizer_parseq_middle_dynw_v5.py#L52-L53)では順に文字を読んだ後で[左右の文脈による再判定](https://github.com/kotaro-kinoshita/yomitoku/blob/v0.16.2/src/yomitoku/models/parseq.py#L280-L301)を1回行います。

英数字の比較用モデルで採用したのは、幅の異なる文字を含む領域をまとめて読み、前後の情報で再判定する考え方です。既存の行抽出器と日本語の単文字モデルを再利用し、小さな畳み込みネットワークを追加しました。YomiTokuのコードや重みは取り込んでいません。

1. **最初の読み取りを残す。** [初回の判定](../../ocr/hand-page.js)で紙の処理方法、書字方向、どの行画像を使うかを決めます。縦書きと、画像が小さすぎる行、極端に長い行は従来の経路を使います。
2. **行の画像から文字と位置を同時に推定する。** [横書きの行](../../ocr/hand-strip.js)の局所的な上下のずれを追い、高さ24の可変幅画像にします。8層の一次元畳み込みで、前後を含む29列を見て、各列の英数字・記号、対象外、句読点、空白を区別し、文字中心の強さも予測します。日本語の字種は既存モデルが判定します。
3. **分割と結合を選び直す。** [複数の切り方](../../ocr/hand-script.js)に行画像の得点を加え、動的計画法で文字列を再計算します。例えば、最初に「ロ」1字とした区間を「20」の2字に変える選択肢を残します。この例は[境界を検証する単体テスト](../../tests/hand-strip.test.js)です。
4. **和文の誤置換を抑える。** [二つの読み取り](../../ocr/hand-refine.js)が同じ位置で終わる区間ごとに、左右の文字種と初回の確信度を見て選びます。例えば「ビル」の途中で「ル」が「IL」に分割されるのを抑えます。採用した文字枠を元画像の座標に戻し、辞書と文脈による補正を適用します。

設計の参考にしたのは、[DBNetの拡張と領域検出](https://arxiv.org/abs/2202.10304)、[PARSeq論文](https://arxiv.org/abs/2207.06966)と[原著者の実装](https://github.com/baudm/parseq)、[行上を移動しながら文字を判定する畳み込みモデル](https://arxiv.org/abs/1709.01727)です。

## 比較用モデルの再学習

[学習用入力](../../src/hand-latin.md)とONNX 1.24.0を用意し、リポジトリのルートで実行します。学習をやり直すときも配布中の重みを直接上書きしません。

```sh
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
python src/train_hand_latin.py --fonts cache/fonts --out cache/hand-strip --glyphs-only
for i in 0 1 2 3 4; do python src/hand_strip_data.py "$i"; done
python src/train_hand_strip.py
sha256sum cache/hand-strip/hand-strip-data.js ocr/hand-strip-data.js
```

比較用の重みファイルのSHA-256は `88072ffb4662079f49050bd43143d29e6f14b885093d1716097fac5eb6886ff7` です。CPUの演算順序やフォントの描画環境によって再学習時に差が出ることがあります。
