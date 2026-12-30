# 1文字専用SDKの手書きかな評価

**字種指定なしの第1候補は1,820枚中1,769枚正解（97.20%）。目標の99.5%には42枚不足しました。** 前回の試作（ab0fd85）と比較しました。正解の純増9枚は調整用の改善に依存しており、初見の筆者にも改善するかは確認できていません。通常のリリース、公開デモ、Recheck 9の全文認識は変更していません。

## 手書きかなの誤読

[Omniglot](https://github.com/brendenlake/omniglot) の91字種各20枚を使い、漢字も含む通常の一括判定で正解と完全一致した枚数を数えました。前後の文字、字種、ファイル名は判定に使いません。

| 対象 | 前回 | 今回 | 誤答→正答 | 正答→誤答 |
|---|---:|---:|---:|---:|
| 全1,820枚 | 1,760（96.70%） | **1,769（97.20%）** | 10 | 1 |
| 調整用728枚 | 695 | 705 | 10 | 0 |
| 調整から外した1,092枚 | 1,065 | 1,064 | 0 | 1 |
| ひらがな920枚 | 912 | 913 | 1 | 0 |
| カタカナ900枚 | 848 | 856 | 9 | 1 |

配布用のかな補助モデルはこの1,820枚を学習済みです。そのため各字種を4枚ずつ5組に分け、当該の組を学習から外した既存の補助モデル2個を組ごとに圧縮・較正し、両方式で共有しました。採点対象の組は較正にも使っていません。共通の漢字モデルと判定処理は配布版と同じです。各字種の先頭8枚を判定規則の調整に使い、残り12枚を別集計にしました。過去の試行にも用いたコーパスで、筆者単位の独立性は未確認です。

誤読51枚のうち、第2候補に正解があるのは34枚。ここには「ヘ→へ」9枚と「へ→ヘ」3枚が含まれます。残りは第3〜5候補が8枚、候補外が9枚です。上位5候補に正解を含む割合は1,810枚から1,811枚（99.51%）になりました。第1候補の目標達成には、現状の上位5候補にある正解をすべて拾うか、候補外の誤りも減らす必要があります。

## 入力欄が字種を指定できる場合

フォーム側で事前に指定した場合だけ、全クラスのスコアを字種で絞ってから順位を決めます。長音符「ー」は共通です。各設定を全画像に適用し、下表は指定と合う入力だけを集計しました。これらの数値を自動判定の正解率には含めません。

| SDKの設定 | 対象 | 第1候補 |
|---|---|---:|
| `script: 'all'`（初期値） | 全かな | 1,769 / 1,820（97.20%） |
| `script: 'kana'` | 全かな | 1,772 / 1,820（97.36%） |
| `script: 'hiragana'` | ひらがな限定 | 916 / 920（99.57%） |
| `script: 'katakana'` | カタカナ限定 | 870 / 900（96.67%） |

## サイズと実装

| バイト単位 | 前回 | 今回 | 差 |
|---|---:|---:|---:|
| 画像モデル3点 | 886,795 | 884,197 | −2,598 |
| SDK展開後の全ファイル | 941,991 | 940,975 | −1,016 |
| SDKのZIP | 916,615 | 914,517 | −2,098 |

1バイトの種を11〜20乗し、下位64ビットを符号付き整数として使う重み生成処理は従来どおりです。保存時の確率表の精度とDCT係数のまとめ方を変え、圧縮を改善しました。ビルド時に全モデルを再展開し、各配列が元の重みとバイト単位で一致することを検査します。いずれかのサイズが前回を超えるとビルドは失敗します。測定環境はNode 24.24.0、esbuild 0.28.2です。

通常モードでは候補の点差が小さいときに「シ／ツ」「ソ／ン」の点の並び、「き／を」の横棒、「ア／フ」「ノ／メ」の線の分かれ方などを調べます。Omniglotでは「シ」の誤読を3件減らす一方、「ツ」を「シ」と読む誤りが1件増えました。前回の濁点・半濁点判定を引き継ぎ、推論は最大2回です。走り書き補正の計算は変更していません。画像をずらす方法や線幅の変更、補助モデルの追加学習も予備実験を行いましたが、調整用の改善が安定せず採用しませんでした。

## 別データでの確認

各行は字種指定なしの第1候補。正規化済み画像はPillowで二値化・正方形化した64pxと32pxを使います。JPEG行と正規化済みのInoue行は同じ原画像で、合算できません。

| データ | 枚数 | 前回 | 今回 | うち調整から外した分の前回→今回 |
|---|---:|---:|---:|---:|
| Inoue 元JPEG・Chromium | 1,000 | 949 | 952 | 561→561 / 600 |
| Inoue ひらがな・正規化済み | 1,000 | 955 | 959 | 567→568 / 600 |
| Tomoe 筆跡 | 3,035 | 3,002 | 3,002 | 1,799→1,799 / 1,821 |
| Faruk B. 既存の抽出分 | 920 | 905 | 905 | 905→905 / 920 |
| Faruk B. 追加分 | 3,680 | 3,618 | 3,619 | 3,618→3,619 / 3,680 |
| 追加分のうち画素重複を除外 | 3,676 | 3,614 | 3,615 | 3,614→3,615 / 3,676 |
| 印字かな4書体 | 584 | 552 | 552 | 552→552 / 584 |

- [Inoue](https://github.com/inoueMashuu/hiragana-dataset) は各字種先頭8枚で調整。両方のZIPを展開し、Chromiumで黒地の白文字用の `invert: true`、切り出し、Workerによる読み取りを実行しました。JPEGでは4件改善、1件悪化。変化した5枚は見本の操作でも確認しました。
- [Tomoe](https://github.com/hiroyuki-komatsu/tomoe_data) はオンライン筆跡を線幅10で描画し、0始まりの通番を5で割った余りが0・1の例で調整しました。漢字は両方2,951 / 2,982枚正解です。
- [Faruk B. v2](https://www.kaggle.com/datasets/farukece/handwritten-japanese-hiragana-characters) はひらがな46字種の001・006・…・096番を既存分、残る各80枚を追加分としました。追加分を評価する前に判定処理を固定しました。正規化後の64pxで既存分と同じ3枚、追加分内で重なる1枚を除外しても差は1枚です。筆者や元の事前学習データとの重複は未確認です。
- Omniglot、正規化済みのInoue、Tomoe、Faruk B.既存分のうち調整から外した計4,433枚は、前回も今回も4,336枚正解（2件改善、2件悪化）。追加分は別集計です。
- 印字はNoto Sans / Serif CJKのRegularとBoldで各146字を描いた回帰試験です。実物の紙面の精度は示していません。

## 再現手順

評価ZIPを展開したディレクトリで、[v1.1.0](https://github.com/tsuyoshi-otake/kana-power-context/releases/tag/v1.1.0) のソースに同梱の差分を順に適用します。通常の配布用ビルドと独立した実験です。SDKを試すだけならこの手順は不要です。

```sh
git clone https://github.com/tsuyoshi-otake/kana-power-context.git
cd kana-power-context
git switch -c research/kana-target995 08cea81a0620dbfbbef45a4731874b269fad2400
git apply --index ../01-refined.patch
npm install --no-save --package-lock=false esbuild@0.28.2
node sdk/build-refined.mjs
python -m zipfile -e run/kana-single-refined.zip cache/refined/baseline
git apply --index ../02-strokes.patch
node sdk/build-refined.mjs
python -m zipfile -e run/kana-single-strokes.zip cache/refined/strokes
node --test --test-concurrency=1 tests/*.test.js
```

評価用にはPython 3.12、GCC・G++、OpenMP、Noto CJKフォントが必要です。Kaggle原本の取得にログインが必要な場合はv2のZIPを `cache/refined/farukece.zip` に置きます。

```sh
python -m pip install -r requirements.txt playwright
python -m playwright install chromium
make cache/beam.so fit.so
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
python src/dataset.py test
PYTHONPATH=src python benchmarks/refined/prepare.py
for name in omni outside tomoe fresh extra printed
do
  node benchmarks/refined/compare.mjs "$name"
done
python benchmarks/refined/report.py
python benchmarks/refined/browser.py
python benchmarks/refined/smoke.py
```

出力先は `cache/refined/strokes/`。評価ZIPには集計の `scores.json`、正規化済み11,039枚の上位5候補を含む `predictions.csv`、JPEG全件のファイル名・正解・前回・今回を並べた `browser.json`、ビルド情報の `build.json` を同梱しています。CSVのIDは `data/KanjiDNN_v4_classes.json` の0始まりの番号です。原画像や学習データは同梱していません。
