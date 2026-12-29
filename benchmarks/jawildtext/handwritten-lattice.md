# 漢字交じりの実筆で、文字の境界と読みを一緒に選ぶ

[手書き原稿版 v1.0.0](https://tsuyoshi-otake.github.io/kana-power-context/hand.html)は、紙面から行を検出した後に、各行の文字の位置と読みを一緒に推定します。デモとSDKは組0のモデルを使い、学習側の42人とは別の9人・213枚で全文スコア **0.8331** でした。同じ213枚をYomiToku 0.16.2で測った結果は0.8762です。

[評価の概要と配布版の検算方法](README.md) · [画像ごとの編集距離](paired.csv) · [集計値と入出力のSHA-256](paired.json)

## 同じ画像で検証した条件

1. 公開データの `handwriting_ocr` から[準備スクリプト](prepare.py)でグレースケール画像を一度生成し、長辺を最大1,600画素としました。両者が同じファイルを読みます。本作はRGBA、YomiTokuはBGRに同じ濃度値を複製します。以降は両者の内部処理に任せます。
2. [YomiToku](https://github.com/kotaro-kinoshita/yomitoku/tree/v0.16.2) の `OCR(device="cpu", visualize=False)` を標準設定のまま実行しました。検出器は DBNet v2.1、認識器は PARSeq middle dynw v5 です。[計測コード](yomi_run.py)で両モデルのリビジョンとファイルのSHA-256を照合します。YomiTokuのコードと重みをこのSDKに組み込んでいません。
3. YomiTokuのOCR APIが返すのは文字列と四角形の一覧です。正解データの作成規則に合わせ、予測した四角形の過半数が縦長なら右から左、その他は上から下に中心座標で整列し、改行で連結しました。正解の縦横区分、行数、座標、本文は渡しません。段落解析器やLLMによる修正は使っていません。本作では読み取り処理が出力した改行付きの本文を使います。
4. [共通の採点関数](score.py)で NFKC 正規化と空白処理を行い、改行を残して採点しました。方向別の集計だけは正解の方向で区分します。ランダムに処理順を決めた後、最終集計には全件を含めました。推論できた画像だけを選ぶ処理はありません。

## 何を学習したか

**51人の書き手を[5組](folds.json)に分けました。** 同一人物の全原稿を同じ組に置き、改行を除いた正規化済みの文が似ている原稿も、書き手ごと同じ組へまとめました。[分割コード](writer_folds.py)の基準は正規化Levenshtein類似度0.65以上です。各モデルは4組で学習し、残り1組のみを評価します。学習用の文字頻度も分け、学習中の各原稿については本人の頻度を除いて特徴を作りました。

| 評価する組 | 学習人数 | 評価人数 | 評価枚数 | 本作 | YomiToku |
|---|---:|---:|---:|---:|---:|
| **0（配布版）** | 42 | 9 | 213 | 0.8331 | 0.8762 |
| 1 | 41 | 10 | 212 | 0.8472 | 0.9597 |
| 2 | 39 | 12 | 211 | 0.7985 | 0.9193 |
| 3 | 41 | 10 | 215 | 0.7585 | 0.9283 |
| 4 | 41 | 10 | 214 | 0.8269 | 0.9252 |

5組を合わせた1,065枚の全文スコアは本作 **0.8127**、YomiToku **0.9217** です。各原稿の書き手を学習から外したモデルの予測を1件ずつ採用し、全原稿で平均しました。認識時に原稿から書き手を特定したり、5モデルで多数決したりする処理はありません。

これは **同一コーパス内での書き手分離評価** です。本作が他の書き手のJaWildTextで追加学習しています。開発中に集計値や失敗例を見て設計を変更しており、未知のコーパスでの性能は未確認です。YomiTokuのもともとの学習データと評価原稿の重複も検証していません。

### 分割・結合の仕組み

- 画像から行を取り出し、検出した行と正解の行領域の重なり（IoU）が0.52以上の組を、重複しないように対応付けます。全体で実筆5,583行、106,896文字が対応し、うち5,470行に漢字（「一」から「龠」まで）が入っています。各組の学習ではここから評価する書き手を除きます。
- [行認識器の学習](../../src/train_pen_lines.py)には、さらに重なりや長さなどで選んだ横書き3,045～3,131行を使用しました。正解は行の文字列です。文字ごとの位置を指定せずに学習できるCTCを使い、位置が既知の合成行も混ぜて文字の中心と幅の予測を維持しました。
- [文字の境界候補](../../ocr/pen-graph.js)を、筆跡のある列の境目を節点とするグラフにします。たとえば「木」「木」と「林」のように、同じ筆跡を2文字に分けて読む経路と1文字にまとめる経路が競合します。縦書きは字を立てたまま読み順に横へ並べ、推定した位置を元の縦軸に戻します。
- [経路の学習](../../src/pen_paths.cpp)では、行の正解文に対して編集距離が最も小さい経路を教師にします。文字領域の正解がないため、境界は推定値です。全経路のスコアを使って学習し、推論時は[動的計画法](../../ocr/pen-decode.js)で行全体の合計スコアが最大になる文字と境界を同時に選びます。グラフを組めない行は元の読みを残します。
- 行認識器の更新分と経路の採点器の重みは、[1バイトの値を11～20乗し、下位64ビットを符号付きで読む方式](../../web/models.js)で復元します。スケール、バイアス、文字と文字対の頻度は別に保存しています。推論中のネットワークの積和演算は浮動小数点です。

### 誤りの内訳

| OCR | 別の文字に置換 | 読み落とし | 余分な挿入 | 漢字の置換・読み落とし |
|---|---:|---:|---:|---:|
| 本作・5分割 | 12,739 | 6,389 | 2,467 | 6,648 |
| YomiToku 0.16.2（実測） | 3,862 | 1,876 | 3,557 | 1,781 |

漢字の列は「別の文字に置換」と「読み落とし」の内数です。正解文字の種別で集計し、1件の誤りに複数の最短編集があるときは RapidFuzz の返した1経路を使います。

編集誤りはYomiTokuより12,300件多く、そのうち4,867件が漢字の置換・読み落としの差でした。余分な挿入はこちらが1,090件少ないため、次は一つの枠に入った複数の字や、候補に出なかった漢字を正しく拾うことを優先します。

最終的な文字枠を固定し、各枠の上位5候補から正解に最も近いものを選んでも **0.8617** でした。分割と結合を含む全経路から選ぶ診断では **0.8923**（12,413件の誤り）です。これは正解を使った事後分析で、実際の認識スコアではありません。行の順序と改行は固定し、グラフを作れなかった39行は出力を固定しました。前後関係による最終補正を含まず、文字単位で正規化するため、OCR全体の理論上限とは異なります。

行領域のF1はIoU 0.50で94.41%、IoU 0.75で85.53%です。正解6,002行中、IoU 0.50以上で一致したのは5,594行でした。全行で文字数まで合うのは1,065枚中64枚です。元の正解データに文字ごとの枠はないため、文字位置の正解率は出していません。[行領域と文字数の集計](pen.json)

## オフラインで試す

[手書き原稿版のZIP](https://github.com/tsuyoshi-otake/kana-power-context/releases/download/v1.0.0/kana-power-hand.zip)を展開し、[同梱のREADME](../../sdk/hand/README.md)の手順で起動できます。

ソースから構築する場合はNode.js 24.24.0 と esbuild 0.28.2 で確認しています。リポジトリのルートで実行してください。ビルド先は新しいディレクトリを指定します。

```sh
npm install --no-save --package-lock=false esbuild@0.28.2
node sdk/build-hand.mjs run/hand-pen0 --pen-paths 0
python -m http.server 8000 --bind 127.0.0.1 --directory run/hand-pen0
```

[ローカルのデモを開く](http://127.0.0.1:8000/)。配布物のREADMEにJavaScriptからの呼び出し方があります。モデルと辞書の容量は 3,673,511 バイトです。展開後の合計 3,971,731 バイトにはWasm、JSに埋め込んだモデルのBase64表現、クラス表、デモ、ライセンス類も入ります。上限は十進の4,000,000バイトです。実行中のメモリ、学習環境、5組分を収めたリポジトリのサイズとは異なります。

## 同じ比較を再実行する

[データセットの配布元](https://huggingface.co/datasets/llm-jp/jawildtext) と [YomiTokuの利用条件](https://github.com/kotaro-kinoshita/yomitoku/tree/v0.16.2) を確認してください。YomiTokuは比較にのみ使う別の依存関係です。Python 3.12 とCPU版PyTorch 2.7.1、torchvision 0.22.1、OpenCV 4.11.0.86、timm 1.0.22 を使いました。上のソースからのビルド手順で組0のSDKを作成しておきます。入力データと認識結果のある既存ディレクトリを再利用するときは、異なるモデルの古い出力が混ざらないようにしてください。

```sh
B=benchmarks/jawildtext
python -m pip install -r "$B/requirements.txt"
python "$B/download.py"
python "$B/prepare.py"
python "$B/prepare.py" --verify
node "$B/bench.mjs" pen64 0
node "$B/verify.mjs" --pen
# 集計スクリプトが照合する、追加学習前のCTC出力も生成
node sdk/build-hand.mjs run/hand-ctc --japanese-ctc
node "$B/bench.mjs" ctc
for f in 0 1 2 3 4; do
  if [ "$f" != 0 ]; then node sdk/build-hand.mjs "run/hand-pen$f" --pen-paths "$f"; fi
  node "$B/bench.mjs" pen "$f"
  node "$B/bench.mjs" pen-boxes "$f"
done
python "$B/pen_report.py" > "$B/actual-pen.json"
diff -u "$B/pen.json" "$B/actual-pen.json"
```

YomiTokuは専用のPython環境で実行しても構いません。対象の重みはHugging Faceから取得します。比較コードは標準モデルの更新で結果が変わるのを避けるため、保存されたリビジョンとハッシュが一致しなければ停止します。

```sh
python -m pip install torch==2.7.1 torchvision==0.22.1 yomitoku==0.16.2 huggingface-hub==0.35.3 timm==1.0.22 opencv-python==4.11.0.86
python "$B/yomi_run.py" --threads 2
python "$B/yomi_report.py" --csv "$B/actual-paired.csv" > "$B/actual-paired.json"
diff -u "$B/paired.json" "$B/actual-paired.json"
diff -u "$B/paired.csv" "$B/actual-paired.csv"
```

`yomi_run.py` は `--workers 3 --worker 0` のように処理を分けられます。3分割では0、1、2のすべてを実行します。中断後は同じコマンドで未処理分を再開できます。環境による浮動小数点の差で一部の予測が変わる可能性があります。

配布元の6ファイルから画像を再生成し、全1,065枚の画素・寸法と正解データが一致することを確認しました。実験時の全件計測では、共通の行画像、切り出し候補、行認識結果を再利用し、一部の文字分類の積和をCPU向け実装で計算しました。[配布版の照合](README.md#デモと同じモデルで213枚を読む)では、デモ用のJavaScriptとWasmだけで組0の原稿を再認識し、本文、方向、文字数、候補のJSONを検証します。加えて各組から1枚ずつ、本文・候補と文字枠の座標を照合しました。

## 学習から再現する

[合成行によるCTCの事前学習](japanese-ctc.md)を先に実行し、`cache/hand-ctc/epoch12.pt` と `ctc0.npz` を用意します。上の画像準備も必要です。推論コードと同じ前処理を使って学習用ファイルを作ります。実験中は共通の処理結果をキャッシュし、再計算を減らしました。チェックインした重みは再学習コマンドで上書きしません。

```sh
D=cache/jw/joint11
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
node src/pen_prepare.mjs raster
python src/pen_labels.py
python src/train_pen_lines.py 0 1 2 3 4
python src/pen_delta.py 0 1 2 3 4
python src/pen_words.py
g++ -O3 -std=c++17 -shared -fPIC src/pen_paths.cpp -o "$D/pen_paths.so"
for f in 0 1 2 3 4; do node src/pen_prepare.mjs samples "$f"; done
python src/train_pen_paths.py 0 1 2 3 4
python src/export_pen.py
diff -u models/pen/manifest.json "$D/bundle/manifest.json"
```

候補だけから得られる診断値は、評価対象の画像を別途処理してから計算します。`oracle` は評価対象のグラフだけを書き出します。`train_pen_paths.py` は各組の評価対象を除外します。

```sh
for f in 0 1 2 3 4; do node src/pen_prepare.mjs oracle "$f"; done
python src/pen_oracle.py
python benchmarks/jawildtext/test_pen.py
```
