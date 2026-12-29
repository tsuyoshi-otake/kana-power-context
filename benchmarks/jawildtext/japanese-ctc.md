# 手書きの日本語を行全体で読む実験

**JaWildTextの実筆1,065枚で全文スコアは0.7240、SDKは展開後3,631,559バイトです。** 前の実験版から誤りが3,012件減りました。文字以外を読み取る誤りが減った一方、読み落としは242件増えました。重要な数値や名前、短い行は原稿と照合してください。

## 手元で試す

Node.js 22以上とPython 3があれば、学習済みの重みを使って動かせます。次のコマンドは新しいディレクトリを作ります。既にこのブランチを取得している場合は、リポジトリのルートで3行目から実行してください。

```sh
git clone -b experiment/japanese-ctc --single-branch https://github.com/tsuyoshi-otake/kana-power-context.git kana-ctc
cd kana-ctc
npm install --no-save --package-lock=false esbuild@0.28.2
node sdk/build-hand.mjs run/hand-ctc --japanese-ctc
python -m http.server 8000 --bind 127.0.0.1 --directory run/hand-ctc
```

[手元のデモを開き](http://127.0.0.1:8000/)、写真を選ぶか貼り付けます。「文字枠」をオンにして本文から文字を選ぶと、対応する場所を確認できます。画像と認識結果は端末内で処理します。[組み込み方法](../../sdk/hand/README.md)とAPIは共通です。[公開デモ](https://tsuyoshi-otake.github.io/kana-power-context/hand.html)と通常の配布物は v0.8.1 のままです。

## 同じ原稿での比較

| JaWildText handwriting_ocr | v0.8.1 | [前の実験版](line-refinement.md) | 今回 | YomiToku 0.16.2 公表値 |
|---|---:|---:|---:|---:|
| 全1,065枚 | 0.6872 | 0.7007 | **0.7240** | 0.9069 |
| 横書き772枚 | 0.6526 | 0.6713 | **0.6989** | 0.9181 |
| 縦書き293枚 | 0.7783 | 0.7783 | **0.7899** | 0.8776 |
| 無地以外の紙468枚 | 0.6222 | 0.6384 | **0.6755** | — |
| 開発用32枚を除く1,033枚 | 0.6821 | 0.6959 | **0.7197** | — |
| 開発用と書き手が異なる515枚 | 0.6313 | 0.6453 | **0.6765** | — |

全文スコアは、正規化後の各画像の `max(0, 1 − 編集距離 / 正解文字数)` を平均した値です。空欄も分母に含めます。YomiTokuは[Stockmark-OCRの公表値](https://huggingface.co/stockmark/Stockmark-OCR/blob/main/README.md)を掲載しています。同一環境での再実行はしていません。0.80の中間目標、YomiTokuの公表値にはまだ届きません。

- 前の実験版に比べ、451枚で改善し、462枚で同点、152枚で悪化しました。全文が完全に一致した原稿は両版とも1枚です。
- 51人のうち49人で平均スコアが上がり、2人で下がりました。各人を等しい重みで集計すると0.6943から0.7186になりました。
- JaWildTextは重みの学習に使っていません。開発用32枚に加え、全件の集計や一部の失敗例も参照して採用条件を調整しました。書き手を分けた結果を含め、未知の原稿に対する独立評価にはなりません。

### どの処理が効いたか

前の実験版を共通の出発点として処理を切り替えた結果です。同じ原稿で複数の処理が働くため、各行の差は単純には足せません。

| 追加した処理 | 全文スコア | 編集数 | 文字誤り率 | 行数一致 |
|---|---:|---:|---:|---:|
| 追加前 | 0.7007 | 34,852 | 30.03% | 836枚 |
| 日本語の行認識のみ | 0.7066 | 34,177 | 29.44% | 836枚 |
| 筆跡の再抽出のみ | 0.7079 | 33,757 | 29.08% | 834枚 |
| 行認識と再抽出 | 0.7139 | 33,081 | 28.50% | 834枚 |
| さらに背景とみられる行を除外 | **0.7240** | **31,840** | **27.43%** | **899枚** |

文字誤り率は、編集数の合計を正解116,075文字で割った値です。余分な文字の挿入は4,957→3,308件、置換は22,598→20,993件、削除は7,297→7,539件でした。行領域の矩形を正解と1対1で照合したとき、IoU 0.5以上のF1は0.9284→0.9441、適合率は0.9221→0.9564、再現率は0.9349→0.9320でした。行を取りすぎる問題には効きましたが、薄い筆跡や短い行を落とすことがあります。

### 次に改善すべき点

上位5候補までの中から正解を見て最善の文字を選んでも、区切りと候補を固定した場合の全文スコアは **0.7685** が上限です。正解の文字を自由に選べると仮定して、行ごとの字数だけを固定すると上限は0.9249になります。いずれも事後的な計算です。実際に全行の字数が合ったのは27枚でした。

置換と削除が多いのは漢字8,140件、カタカナ6,303件、ひらがな4,690件です。次の優先課題は、漢字を含む実筆行での学習、分割と結合を同時に扱う候補生成、除外予定の行の救済です。評価用には今回の調整から独立した書き手を確保する必要があります。

## 仕組みとサイズ

[YomiTokuのOCR処理](https://github.com/kotaro-kinoshita/yomitoku/blob/v0.16.2/src/yomitoku/ocr.py)から、検出した位置を行認識に渡し、前後の情報で結果を見直す構成を参考にしました。[前回の調査](line-refinement.md)に参照箇所をまとめています。YomiTokuのコードや重みは使っていません。

1. [筆跡抽出](../../ocr/hand-restore.js)では紙の局所平均と濃淡を使って正規化し、小型の畳み込みモデルで筆跡と背景を分けます。初回の読みやすさの指標が低い366枚で再抽出を試し、文字数と信頼度を比較して60枚で採用しました。紙の一部だけ残った画像を誤採用しないよう、残った字数が元の42%以下なら棄却します。
2. [日本語の行認識](../../ocr/hand-ctc.js)では、横書き行の上下の揺れに沿って3つの倍率で高さ32ピクセルに変換します。畳み込みモデルが各列の文字、中心のずれと幅を推定します。学習には[CTC](https://www.cs.toronto.edu/~graves/icml_2006.pdf)の損失に加え、合成時に記録した文字位置を使いました。CTCの出力はかな、漢字143字、英数字、記号、空白と対象外を含む382種です。ほかの漢字は既存の単文字モデルが担当します。
3. [両側の文字と位置の照合](../../ocr/hand-consensus.js)では、複数の倍率で位置がそろうときだけ、文字の置き換えや枠の分割を検討します。例えば数字に挟まれた「の」は「0」が有力でも、文章中の「の」は保護します。分割後の矩形は画像中の筆跡から引き直します。縦書きは既存の文字認識を使います。
4. [行の選択](../../ocr/hand-japanese.js)では文字候補の強さ、行モデルとの一致、線の密度を同じページの他の行と比較します。縦書きにも筆跡の再抽出と行の選択は適用します。1行しかないページではその行を残します。

追加モデルも[整数オーバーフローによる復元](../../web/models.js)を使います。1バイトの値を11〜20乗し、下位64ビットを符号付き整数として解釈します。追加の重みは10個ごとに16組のコードと係数を重ね、出力ごとの尺度を掛けます。行認識は671,664バイト、筆跡抽出は115,008バイトです。既存モデルと辞書を含む合計は3,346,557バイトです。SDKの合計はJavaScript、Wasm、デモ、ライセンス等を含む23ファイルの展開後のサイズです。実行時のメモリ使用量とは異なります。

## 評価の再現

[評価条件と入力の準備](README.md)は従来と共通です。全件計算では、積和順を保ったCPU処理と、画素と切り出し位置が一致する初回の認識結果を再利用し、追加モデルの出力と候補を再計算しました。原稿の正解文、座標、向き、書き手IDを認識器に渡していません。データや原稿ごとの結果は配布しません。

開発用32枚と残りから等間隔で選んだ32枚を、配布用SDKのJavaScriptとWasmで写真から読み直しました。本文、方向、字数、候補とその順序は全64枚で一致しました。Chromiumで選択・貼り付け、文字枠、本文、TXT保存を横書きと縦書きの各1枚で確認しました。1200×1600ピクセルの同じ原稿を順に単独で試すと、画面に表示された時間は横書きで22.3→26.1秒、縦書きで30.1→37.7秒でした。検証環境で各1回の参考値です。

上記のSDKをビルド後、ルートで実行します。既に入力データがあるときはダウンロードと準備を省けます。以前の結果が残っていると再計算を省略するので、別の実装を検証する前に各モードの出力先を退避してください。前回のSDKも比較用にビルドします。

```sh
python -m pip install -r benchmarks/jawildtext/requirements.txt
python benchmarks/jawildtext/download.py
python benchmarks/jawildtext/prepare.py
node benchmarks/jawildtext/bench.mjs ctc64
node benchmarks/jawildtext/verify.mjs --ctc
node sdk/build-hand.mjs run/hand-refinement --line-refinement
node benchmarks/jawildtext/bench.mjs refined
node benchmarks/jawildtext/bench.mjs ctc
node benchmarks/jawildtext/bench.mjs ctc-boxes
python benchmarks/jawildtext/ctc_report.py > benchmarks/jawildtext/actual-ctc.json
diff -u benchmarks/jawildtext/ctc.json benchmarks/jawildtext/actual-ctc.json
```

[集計結果](ctc.json)の `diagnostics.unseen_writers` では `baseline` が前の実験版、`hand` が今回の結果です。途中の処理別の数値は開発時の比較で、上の手順は最終構成の全件評価を再現します。

### 追加モデルの再学習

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

出力は `cache/hand-ctc/` に書きます。既存の配布用ファイルは変更しません。実験時の2つの重みのSHA-256は[設定ファイル](../../ocr/hand-ctc-config.js)にあります。CPU、ライブラリ、フォント描画の違いで再学習結果が変わる可能性があります。再学習版を組み込む場合は2つのbinと対応する設定ファイルを一緒に更新してください。
