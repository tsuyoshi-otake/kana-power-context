# 1文字認識の追加学習と評価

**単独の手書きかなの第1候補は1,770 / 1,820枚（97.25%）**。直前の字形補正版から1枚増えました。99.5%以上には1,811枚の正解が必要で、あと41枚です。評価用のブランチで、公開版のSDK・デモ・全文OCRは変更していません。

## 同じ画像での比較

数字は字種を指定せず、正解と第1候補が完全に一致した枚数です。前回は字形補正版、通常は今回の初期設定、原稿向けは `paper: true` です。すべて1文字ずつ判定し、前後の文字は与えません。

| 入力 | 枚数 | 前回 | 通常 | 原稿向け |
|---|---:|---:|---:|---:|
| Omniglot 合計 | 1,820 | 1,769 | **1,770** | 1,769 |
| うちひらがな | 920 | 913 | 913 | 912 |
| うちカタカナ | 900 | 856 | **857** | 857 |
| JaWildText 評価用 | 4,459 | 3,832 | 3,858 | **3,912** |
| うちひらがな | 2,918 | 2,541 | 2,560 | 2,604 |
| うちカタカナ | 1,541 | 1,291 | 1,298 | 1,308 |
| JaWildText 開発用 | 1,200 | 1,016 | 1,029 | 1,036 |
| LefebvreTom カタカナ | 48 | 45 | 45 | 45 |
| lnastaly カタカナ | 144 | 103 | 103 | 103 |
| Inoue ひらがな | 1,000 | 959 | 959 | 958 |
| Faruk B. ひらがな既存分 | 920 | 905 | 905 | 905 |
| Faruk B. ひらがな追加分 | 3,680 | 3,619 | 3,619 | 3,619 |
| Tomoe 筆跡 | 3,035 | 3,002 | 3,002 | 3,002 |
| うち漢字 | 2,982 | 2,951 | 2,951 | 2,951 |
| 印字かな4書体 | 584 | 552 | 553 | 553 |

[Omniglot](https://github.com/brendenlake/omniglot) の評価には91字種各20枚を使いました。配布用のかな認識器はこの1,820枚も学習しているため、採点には各字種を4枚ずつ5組に分け、対象の組を学習・圧縮時の較正・追加学習から外したモデルを使っています。漢字モデルと処理は共通です。このコーパスは以前から開発に使用しています。今回も原稿向けの結果を確認してから通常設定を決めたため、5分割の値を未知の筆者に対する推定精度とはみなせません。

- 通常設定で「ア」を「了」と読む誤りが1件直り、正解から誤りに変わった例は0件です。原稿向けでは「ア」「キ」が直り、「ほ」「ヒ」が誤りになりました。
- 通常設定の誤り50枚のうち、正解が第2候補にあるのは33枚、第3〜5候補は8枚、候補外は9枚です。「ヘ→へ」が9枚、「へ→ヘ」が3枚あります。上位5候補への正解の含有率は前回と同じ1,811 / 1,820枚（99.51%）です。
- 入力欄であらかじめ字種を指定すると、かな限定1,772 / 1,820、ひらがな限定916 / 920、カタカナ限定870 / 900です。この値は自動判定の正解率には含めません。
- カタカナの外部2組は今回の追加学習に使っていません。[出典と重複の除外方法](katakana/README.md)を参照してください。標本が小さく、筆者数を確認できない組もあります。

他の入力は配布用モデルで評価しました。各組は正規化済みの画像で個別集計しています。[Inoue](https://github.com/inoueMashuu/hiragana-dataset) はJPEGをブラウザで直接読む条件とは異なります。[Faruk B. v2](https://www.kaggle.com/datasets/farukece/handwritten-japanese-hiragana-characters) は2組の間に画素重複3枚、追加分内に1枚を含みます。[Tomoe](https://github.com/hiroyuki-komatsu/tomoe_data) は筆跡の描画、印字はNoto Sans / Serif CJKのRegularとBoldを使用しました。データ間の合算はしていません。

## 実筆原稿でどの程度変わったか

[JaWildText](https://huggingface.co/datasets/llm-jp/jawildtext)（Koki Maeda、Naoaki Okazaki、Apache License 2.0）の評価用9人・186ページから抽出したかな4,459字で、前回85.94%、通常86.52%、原稿向け87.73%でした。通常では26字改善し新たな誤りは0字、原稿向けでは84字改善し4字が新たな誤りになりました。原稿向けの正解数は9人全員で増えました。筆者別の純増は28、3、8、7、15、5、9、2、3字です。

**これは文字の位置を与えた選別済みの1文字認識です。** 読めなかった行、文字分割に失敗した部分などを含む全文OCRの評価やYomiTokuとの比較には使えません。筆者は今回の追加学習と開発用から分けていますが、コーパス自体は以前の全文認識の開発でも使いました。

- 51人を既存の筆者別5分割で分けました。第2〜4組の32人10,660字（うちカタカナ3,739字）を学習、第1組の10人4,409字から乱数種541で選んだ1,200字を開発、第0組の9人4,459字を評価に使いました。切り出し同士と従来の評価6組との間で正規化後の32×32画素が一致しないことを検査します。
- Recheck 9の筆者別の出力と正解で縦横・行数が一致するページを使い、NFKC正規化と空白除去後に5文字以上で文字数が合う行を選びました。対象位置を除く文字の75%以上が一致する場合に、基本のかな92字種のうち、矩形と明暗差などの条件を満たすものを抽出しました。対象位置そのものが正解かどうかでは除外しません。枠とラベルに誤りが残る可能性があります。
- `crops.npz` は画像番号、行番号、文字番号、矩形座標を収めた抽出記録です。原本を入手して同じ範囲を再現できます。評価用ZIPには原画像や原稿全文を含めていません。

## サイズと推論の仕組み

| バイト単位 | 前回 | 今回 | 差 |
|---|---:|---:|---:|
| 画像モデル3点 | 884,197 | 879,857 | −4,340 |
| SDK展開後 | 940,975 | 940,077 | −898 |
| SDKのZIP | 914,517 | 911,973 | −2,544 |

1バイトの種を11〜20乗し、下位64ビットを符号付き整数として用いる重み生成を維持しています。画像モデルの浮動小数点配列を可逆圧縮し、追加学習分もモデル内に収めました。ビルドで元の配列と調整値の完全一致を検査し、いずれかのサイズが前回を超えると失敗します。

2つのかな認識器の畳み込みと全結合の出力に対して、活性化の前の倍率とオフセットを学習しました。1,208チャンネルの各2値を1/448刻みの符号付き8ビットにし、計2,416バイトです。各ステップでOmniglotの学習対象16枚と実筆原稿48字を混ぜ、元のスコアから離れすぎないように180ステップ調整しました。重みの種を16、64、192個更新する試行は開発用の単独かなで誤りが増えたため採用していません。

元の上位2候補の点差が3未満で、首位と3点未満のかながあるときだけ再判定します。新しい首位がかなで2位に1点以上の差をつけ、元の首位がかななら以前より差が広がった場合に変更します。通常設定はさらに濁点処理後の元の首位がかななら維持します。原稿向けはこの最後の制限を外します。走り書き補正とは併用できません。モデルの読み込み後はWebAssemblyの作業領域を2組使い、濁点判定を含め最大4回推論するため、実行メモリや処理時間が増える場合があります。

```js
import { recognize } from './kana-single/kana.js';
const single = await recognize(file);
const paper = await recognize(croppedGlyph, { paper: true });
```

## 再現手順

SDKだけを試す場合はSDK内の説明を参照してください。ソースから再現する場合は評価ZIPを展開した場所で実行します。3つのパッチは公開版v1.1.0から順に適用します。今回の変更は3本目です。

```sh
git clone https://github.com/tsuyoshi-otake/kana-power-context.git
cd kana-power-context
git switch -c research/kana-retrain 08cea81a0620dbfbbef45a4731874b269fad2400
for p in ../01-refined.patch ../02-strokes.patch ../03-retrained.patch
do
  git apply --index "$p" || exit 1
done
npm install --no-save --package-lock=false esbuild@0.28.2
node sdk/build-refined.mjs
python -m zipfile -e run/kana-single-retrained.zip cache/final
node --test --test-concurrency=1 tests/*.test.js
```

測定環境はNode 24.24.0、Python 3.12、CPU版PyTorchです。再学習と採点にはGCC・G++、OpenMP、Noto CJKフォント、各データのダウンロードと原稿画像の展開領域が必要です。Kaggleの取得にログインが必要な場合はv2のZIPを `cache/refined/farukece.zip` に置きます。

```sh
python -m pip install -r requirements.txt pyarrow playwright
python -m playwright install chromium
make cache/beam.so fit.so
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
export PYTHONPATH=src
python src/dataset.py test
python benchmarks/refined/prepare.py
python benchmarks/jawildtext/download.py
python benchmarks/jawildtext/prepare.py
python benchmarks/adapt/katakana/prepare.py
python benchmarks/adapt/prepare.py
node benchmarks/adapt/weights.mjs
python benchmarks/adapt/train.py
cmp cache/adapt/fold5.bin sdk/channels.bin
for tag in omni outside tomoe fresh extra printed dev test lef kat144
do
  node benchmarks/adapt/compare.mjs "$tag" || exit 1
done
python benchmarks/adapt/report.py
python benchmarks/adapt/smoke.py
```

実験時は既存の6組で前回の予測を再利用し、今回の原稿向けの出力と通常設定の選択規則で全組を集計しました。Omniglotは全件、他の組は第1候補が変わった全例と等間隔の標本で、3設定の上位5候補を最終SDKのコードと再照合しました。上の手順ではキャッシュ済みの予測を使わず3設定を推論します。学習時の浮動小数点演算は環境により変わり得ます。同じ実行環境で配布用の調整値を再生成し、全バイトの一致を確認しました。

集計は `scores.json`、全16,890件の正解と上位5候補は `predictions.csv` です。再実行時は `cache/adapt/` に生成されます。評価用ZIPには第1候補の変化を抜き出した `changes.csv`、サイズ・ハッシュ・実行記録の `build.json` も収録しています。
