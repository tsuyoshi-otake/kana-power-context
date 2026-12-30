# 1文字認識SDK　印字照合の評価

通常モードで字種を指定せず、正解と第1候補を完全一致で比較しました。従来のNoto CJK JPの印字かなは **553 / 584枚（94.69%）から584 / 584枚（100%）** になりました。今回はこの584枚を確認しながら設計しています。印刷文字一般の認識率や紙面全体の精度を示す値ではありません。

## 何を変えたか

画像モデルの重みは、1バイトの種の11〜20乗を下位64ビットに切り詰め、符号付き整数として扱う方式のままです。重みを収める3つのKPCファイルは前回と全バイトが一致します。モデルの追加学習は行っていません。

- 6,541クラスの上位6候補と、かな内の上位6候補を重複なしで合わせます。画像の字種は事前に与えません。太字で漢字が上位を占める場合にもかなを検討できます。
- 各候補を端末内のゴシック体・明朝体で、標準・太字の両方で描画します。96pxの字形と入力を32×32に正規化し、コサイン類似度が0.93以上なら最も合う書体で28〜128pxを4px刻みで比較します。
- 最高類似度が0.985以上で、別の文字との差が0.003以上のときだけ先頭に移動します。次点以下の並びは保ちます。照合環境がない場合や曖昧な場合は元の判定を維持します。走り書き補正と手書き原稿向けの設定には照合を加えていません。
- 端末のフォントを使うため、フォントファイルの配布や外部通信を追加していません。描画と照合に処理時間と作業メモリを使います。端末・フォント・ブラウザによって結果は変わります。

## サイズ

| 対象 | 前回 | 今回 | 増減 |
|---|---:|---:|---:|
| モデル3点 | 879,857 B | 879,857 B | 0 B |
| SDK展開後 | 940,077 B | 935,304 B | −4,773 B |
| SDKのZIP | 911,973 B | 909,157 B | −2,816 B |

ブラウザ内蔵のJIS X 0208の対応表と、分類順を復元するビット列・例外文字を使って文字一覧を小さくしました。EUC-JPが使えない場合はShift_JISを使用します。復元した全文字の順序を起動時にハッシュで検証し、異なる場合は判定を停止します。ビルド時にも6,541クラスの対応とモデル再展開後の配列を検査し、3つのサイズ上限のいずれかを超えると失敗します。

## 印字かな

ひらがな72字種、カタカナ74字種の計146字種を白地に黒で描画し、従来の手順で正規化しました。下表は同じ字の画像を入力して数えた正解数です。明朝体・ゴシック体ともにNoto CJK JPが入っている環境で、ブラウザ側でもそのフォントを使えます。

| 84pxの内訳 | 枚数 | 前回 | 今回 |
|---|---:|---:|---:|
| ゴシック体・標準 | 146 | 141 | 146 |
| ゴシック体・太字 | 146 | 134 | 146 |
| 明朝体・標準 | 146 | 142 | 146 |
| 明朝体・太字 | 146 | 136 | 146 |

**PNGをブラウザで直接読み取った場合**は、同じ4条件の584枚で556枚（95.21%）から583枚（99.83%）に改善しました。27件が直り、正解から誤答になった例は0件です。残る1件はゴシック体・太字の「へ→ヘ」です。PNGを読み込み、ブラウザ側の局所二値化、正規化、Workerでの推論まで実行しました。50枚おきの12枚では、公開APIの `recognize` でも上位5候補が一致しました。原画像は同じで前処理が異なるため、上の評価と件数を合算しません。撮影やスキャンは含みません。

同一文字のサイズ違いを使った追加評価を、従来の84pxとは分けました。すべて4条件の合計です。

| サイズ | 前回 | 今回 | 今回の正解率 |
|---|---:|---:|---:|
| 48px | 546 / 584 | 581 / 584 | 99.49% |
| 67px | 551 / 584 | 582 / 584 | 99.66% |
| 112px | 557 / 584 | 584 / 584 | 100% |
| **追加3サイズ** | **1,654 / 1,752** | **1,747 / 1,752** | **99.71%** |

48pxの誤りは「ニ→二」2件と「カ→力」1件です。67pxでは「ペ→ぺ」「わ→ゎ」が1件ずつ残りました。追加分は従来の評価と同じ4条件・字種で、新しい書体への汎化は測れません。

## 別の書体と、かなに似た漢字

| 別評価の入力 | 枚数 | 前回 | 今回 |
|---|---:|---:|---:|
| M PLUS 1p Medium | 146 | 133 | 133 |
| しっぽり明朝 B1 Bold | 146 | 138 | 138 |
| Noto 小書きかな | 96 | 8 | 94 |
| Noto かなに似た漢字など | 80 | 48 | 79 |
| Noto 一般の漢字 | 144 | 125 | 136 |

別書体の2組は評価画像の作成にだけ使用し、ブラウザにはインストールしていません。両方とも改善はありません。2書体はYomiToku 0.16.2の配布物内のフォントファイルから取得しました。YomiTokuのモデルやプログラムは使っていません。漢字などの追加320枚は従来の評価と字種が重ならないよう選んだ小規模な確認用データです。

## 手書きの回帰確認

従来の印字以外の9組・16,306件で、**全件の上位5候補が前回と同じ順序**でした。初期設定の第1候補が正解した件数を示します。原稿向け設定と走り書き補正では従来の処理をそのまま呼び出します。

| 入力 | 前回 | 今回 |
|---|---:|---:|
| Omniglot 単独かな | 1,770 / 1,820 | 1,770 / 1,820 |
| Inoue ひらがな | 959 / 1,000 | 959 / 1,000 |
| Faruk B. 既存分 | 905 / 920 | 905 / 920 |
| Faruk B. 追加分 | 3,619 / 3,680 | 3,619 / 3,680 |
| Tomoe 筆跡 | 3,002 / 3,035 | 3,002 / 3,035 |
| うち漢字 | 2,951 / 2,982 | 2,951 / 2,982 |
| JaWildText 切り出し・開発用 | 1,029 / 1,200 | 1,029 / 1,200 |
| JaWildText 切り出し・評価用 | 3,858 / 4,459 | 3,858 / 4,459 |
| LefebvreTom カタカナ | 45 / 48 | 45 / 48 |
| lnastaly カタカナ | 103 / 144 | 103 / 144 |

Omniglotでは従来通り5分割し、採点対象をかなモデルの学習・較正から外しています。JaWildTextはあらかじめ選んだ文字枠から切り出した画像です。Faruk B.は一部の画素重複を含みます。筆者数や由来を確認できない組も含むため、合算した精度は算出しません。使用データの詳細は前回の評価記録を参照してください。

## 再現手順

実際のSDKを試すには、SDKのZIPを展開し、同梱のREADMEに従って見本を開いてください。印字用の切り替えは不要です。

現在のSDKと[印字照合を加える直前のSDK](https://github.com/tsuyoshi-otake/kana-power-context/commit/b0a99d54c555aca73d45b06d779f5cab294c52e2)を同じ環境でビルドします。旧版は一時ディレクトリで作成するため、作業中のブランチを切り替える必要はありません。

```sh
set -e
git clone https://github.com/tsuyoshi-otake/kana-power-context.git
cd kana-power-context
npm install --no-save --package-lock=false esbuild@0.28.2
mkdir -p cache/print
old=$(mktemp -d "$PWD/cache/print/previous.XXXXXX")
git archive b0a99d54c555aca73d45b06d779f5cab294c52e2 | tar -x -C "$old"
(cd "$old" && node sdk/build-refined.mjs)
python -m zipfile -e "$old/run/kana-single-retrained.zip" cache/final
node sdk/build-refined.mjs
cmp run/kana-single-print.zip downloads/kana-single-print.zip
python -m zipfile -e run/kana-single-print.zip cache/print/sdk
node --test --test-concurrency=1 tests/*.test.js
```

測定にはLinux、Node 24.24.0、Python 3.12、Chromium 158.0.8127.0を使いました。データの準備にはGCC・G++、OpenMPと原稿の展開領域が必要です。Noto CJK JPの標準・太字4ファイルを `/usr/share/fonts/opentype/noto/` に置き、ブラウザからも使えるようにします。Kaggleからの取得にログインが必要な場合はFaruk B. v2のZIPを `cache/refined/farukece.zip` に置きます。別書体の生成用に取得するパッケージはフォントだけを利用し、SDKに含めません。

```sh
python -m pip install -r requirements.txt pyarrow playwright
python -m playwright install chromium
python -m pip install --no-deps --target cache/printfonts yomitoku==0.16.2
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
python benchmarks/adapt/train.py 0 1 2 3 4
python benchmarks/print/fonts.py
node benchmarks/print/predict.mjs
python benchmarks/print/rerank.py
python benchmarks/print/browser.py --previous
python benchmarks/print/browser.py
python benchmarks/print/report.py
```

前回の評価用データを生成済みの場合は、SDKのビルド後に `python benchmarks/print/fonts.py` から再開できます。既存のChromiumを指定する場合は環境変数 `CHROMIUM` に実行ファイルのパスを設定します。手書きの5分割評価用の再学習は環境によって浮動小数点の差が出る場合があります。通常の配布モデルは同梱ファイルを使用します。

正規化済み画像では、展開したSDKの推論処理をNodeで実行し、上位5件を従来の判定として記録します。候補と入力画素だけをブラウザのWorkerに送り、SDKの印字照合を実行します。既存10組の従来判定は前回の評価時の上位5件と全件一致しました。PNGの比較は旧・新SDKをそれぞれブラウザで動かして行いました。

出力先は `cache/print/` です。[集計結果のJSON](../../results/print/scores.json) で評価ごとの正解数と候補の変化を確認できます。小書きかな等の追加組は `near`、同じ印字かなの正規化済み画像とPNGはそれぞれ `printed` と `png` です。原画像・原稿・フォントファイルは同梱していません。
