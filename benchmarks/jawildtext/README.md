# 手書き原稿版 v1.0.0 の評価

**デモとSDKに入っているモデルの全文スコアは 0.8331** です。[JaWildText](https://huggingface.co/datasets/llm-jp/jawildtext) の `handwriting_ocr` から、学習側にいない9人が書いた213枚を使いました。同じ213枚を [YomiToku 0.16.2](https://github.com/kotaro-kinoshita/yomitoku/tree/v0.16.2) で読み取ると **0.8762** でした。

[手書き原稿を読む](https://tsuyoshi-otake.github.io/kana-power-context/hand.html) · [SDKの使い方](../../sdk/hand/README.md) · [推論・学習・全件比較の再現手順](handwritten-lattice.md)

## 配布モデルの結果

| 同じ213枚・正解23,317文字 | 全文スコア ↑ | 文字誤り率 ↓ | 編集数 ↓ | ページ完全一致 ↑ |
|---|---:|---:|---:|---:|
| 本作・組0 | **0.8331** | 16.57% | 3,864 | 5 |
| YomiToku 0.16.2 | **0.8762** | 12.93% | 3,014 | 24 |

公開デモとZIPは同じ[組0の重み](../../models/pen/w0.bin)を読み込みます。学習側の42人・852枚をこの表の評価から除きました。画像を渡すだけで書字方向、行と文字の位置、読みを推定します。正解の座標・文字数・本文は推論に渡しません。

## 書き手別の5分割交差検証

全51人を[5組](folds.json)に分け、残り4組で学習したモデルで各組を読みました。1枚につき予測は1件です。上の213枚はこの1,065枚に含まれます。各組の平均を単純に足して5で割ると、組の大きさの差で結果が変わります。下表は原稿1枚ごとに同じ重みで集計しています。

| OCR | 全1,065枚 | 横書き772枚 | 縦書き293枚 | 文字誤り率 | 全編集数 |
|---|---:|---:|---:|---:|---:|
| 本作・5分割 | **0.8127** | 0.8063 | 0.8296 | 18.60% | 21,595 |
| YomiToku 0.16.2 | **0.9217** | 0.9307 | 0.8981 | 8.01% | 9,295 |

本作が上回った原稿は123枚、同点が39枚、下回った原稿は903枚でした。両者とも空の出力が1枚あり、0点で集計しました。本作は文字の挿入が1,090件少なく、漢字の置換・読み落としが4,867件多くなりました。行領域のF1はIoU 0.5で94.41%でしたが、全行で字数が合った原稿は64枚です。文字単位の正解枠は提供されていません。

### 入力と採点

- 両者で同じグレースケール画像（長辺最大1,600画素）を使用しました。YomiTokuでは標準設定のOCR APIをCPUで実行し、予測した領域の位置と縦横から読み順を決めました。[実行コード](yomi_run.py)でモデルのリビジョンとSHA-256を固定しています。
- [採点処理](score.py)はNFKC正規化後に改行を残してほかの空白を除きます。全文スコアは `max(0, 1 − 編集距離 / 正解文字数)` の画像平均です。文字誤り率は編集距離の総和を正解文字数の総和で割ります。全文スコアと文字誤り率は重み付けが異なります。
- 本作は同一コーパスの別の書き手で追加学習し、開発中に集計値と失敗例を確認しました。別コーパスへの汎化、YomiTokuの元の学習データとの重複は未確認です。初見の原稿で同じ値が得られる保証はありません。

[画像ごとの編集距離](paired.csv) · [両者の集計値と入出力のSHA-256](paired.json) · [行領域と文字数](pen.json) · [書き手の分け方と誤りの分析](handwritten-lattice.md)

## 数値を再現する

### 集計だけを検算する

Node.js 22以降でリポジトリのルートから実行します。公開したCSVの原稿番号、組、文字数、編集数から全体と各組の数値を再計算します。原稿や本文のダウンロードは不要です。

```sh
node --test tests/hand-pen-results.test.js
```

### デモと同じモデルで213枚を読む

Python 3.12、Node.js 24.24.0 で確認しています。配布元のデータ6ファイルと作業領域が必要です。画像と正解文はリポジトリや配布物に含めていません。

```sh
B=benchmarks/jawildtext
python -m pip install -r "$B/requirements.txt"
python "$B/test_metrics.py"
python "$B/download.py"
python "$B/prepare.py"
python "$B/prepare.py" --verify
node "$B/bench.mjs" sdk
node "$B/verify.mjs" --sdk
python "$B/score.py" sdk
```

`sdk` は組0の213枚だけを処理します。本文・書字方向・文字数・候補を含むJSONを画像番号順に並べてSHA-256を照合します。短い確認には `node "$B/bench.mjs" sdk64` と `node "$B/verify.mjs"` を使うと同じ組から等間隔で選んだ64枚を照合できます。中断後は既存の結果を再利用します。モデルを変更したら出力先の `sdk/`、`sdk64/` を退避してから再実行してください。

[5分割の全件とYomiTokuを実行する](handwritten-lattice.md#同じ比較を再実行する) · [実筆で追加学習する](handwritten-lattice.md#学習から再現する)

## 配布ファイルを検証する

[25ファイルのSHA-256](sdk-sha256.txt)を照合し、`npm run build:sdk` で `run/kana-power-hand.zip` を作ります。展開後の合計は **3,971,731バイト**、そのうちモデルと辞書は **3,673,511バイト** です。1 MBは1,000,000バイトです。実行時メモリや再学習用のファイルは含みません。

```sh
npm run build:sdk
unzip -q run/kana-power-hand.zip -d run/verify-hand
(cd run/verify-hand/kana-power-hand && sha256sum -c ../../../benchmarks/jawildtext/sdk-sha256.txt)
```

推論器を変更した場合、`esbuild@0.28.2` で `node sdk/build-hand.mjs --sync` を実行するとデモ用の `web/hand-sdk.mjs`、`data/classes.bin`、照合用の一覧を再生成できます。変更後に推論とサイズを再検証してください。通常の利用にはこの手順は不要です。

辞書は `python src/hand_terms.py --download --output cache/rebuilt-terms.bin` で再生成し、`cmp cache/rebuilt-terms.bin models/packed/terms.bin` で照合できます。[入力のハッシュ](../../results/mozc_sha256.json)も検証します。
