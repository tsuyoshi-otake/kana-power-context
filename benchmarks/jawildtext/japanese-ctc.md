# 日本語の行認識器と筆跡抽出器

手書き原稿版で使う2つのモデルを合成画像から学習する手順です。行認識器はこの後に[漢字交じりの実筆で追加学習](handwritten-lattice.md#学習から再現する)します。2つのモデル単独の比較用ビルドは `node sdk/build-hand.mjs run/hand-ctc --japanese-ctc` で作れます。[配布版の評価とSDK](README.md)も参照してください。

## 仕組み

[YomiTokuのOCR処理](https://github.com/kotaro-kinoshita/yomitoku/blob/v0.16.2/src/yomitoku/ocr.py)から、検出した位置を行認識に渡し、前後の情報で結果を見直す構成を参考にしました。[設計の参考資料](line-refinement.md)に参照箇所をまとめています。YomiTokuのコードや重みは使っていません。

1. [筆跡抽出](../../ocr/hand-restore.js)では紙の局所平均と濃淡を使って正規化し、小型の畳み込みモデルで筆跡と背景を分けます。初回の読みやすさの指標が低い原稿で再抽出し、文字数と信頼度を比較して採否を決めます。紙の一部だけ残った画像を誤採用しないよう、残った字数が元の42%以下なら棄却します。
2. [日本語の行認識](../../ocr/hand-ctc.js)では、横書き行の上下の揺れに沿って3つの倍率で高さ32ピクセルに変換します。畳み込みモデルが各列の文字、中心のずれと幅を推定します。学習には[CTC](https://www.cs.toronto.edu/~graves/icml_2006.pdf)の損失に加え、合成時に記録した文字位置を使いました。CTCの出力はかな、漢字143字、英数字、記号、空白と対象外を含む382種です。ほかの漢字は既存の単文字モデルが担当します。
3. [両側の文字と位置の照合](../../ocr/hand-consensus.js)では、複数の倍率で位置がそろうときだけ、文字の置き換えや枠の分割を検討します。例えば数字に挟まれた「の」は「0」が有力でも、文章中の「の」は保護します。分割後の矩形は画像中の筆跡から引き直します。縦書きでの境界候補は[実筆用の認識処理](../../ocr/pen-adapt.js)が扱います。
4. [行の選択](../../ocr/hand-japanese.js)では文字候補の強さ、行モデルとの一致、線の密度を同じページの他の行と比較します。縦書きにも筆跡の再抽出と行の選択は適用します。1行しかないページではその行を残します。

追加モデルも[整数オーバーフローによる復元](../../web/models.js)を使います。1バイトの値を11〜20乗し、下位64ビットを符号付き整数として解釈します。追加の重みは10個ごとに16組のコードと係数を重ね、出力ごとの尺度を掛けます。行認識は671,664バイト、筆跡抽出は115,008バイトです。

## 合成行による事前学習

[単文字学習と同じ入力](../../src/hand-latin.md)を用意します。Omniglotを `data/images_background.zip` に、[30書体](../../src/hand-latin-fonts.json)を同じファイル名で `cache/fonts` 以下に配置します。行の合成には同リストの先頭4書体、Omniglotのかな、英数字認識用の単文字を使いました。53,040行で学習し、960行で検査しました。両方で元の単文字を共有しています。筆跡抽出用には罫線や模様、濃淡の変化を合成しました。

```sh
python -m pip install torch==2.7.1 onnx==1.24.0
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
python src/train_hand_latin.py --fonts cache/fonts --out cache/hand-strip --glyphs-only
for i in 0 1 2 3 4 5; do python src/hand_ctc_data.py "$i" 9000; done
python src/train_hand_ctc.py
python src/train_hand_mask.py
python src/export_hand_ctc.py
sha256sum cache/hand-ctc/hand-*.bin models/packed/hand-*.bin
```

出力は `cache/hand-ctc/` に書きます。既存の配布用ファイルは変更しません。配布する2つの重みのSHA-256は[設定ファイル](../../ocr/hand-ctc-config.js)にあります。CPU、ライブラリ、フォント描画の違いで再学習結果が変わる可能性があります。再学習版を組み込む場合は2つのbinと対応する設定ファイルを一緒に更新してください。
