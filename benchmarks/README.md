# 日本語OCRの評価を再現する

[統合版の測定と再現手順](unified/README.md)では、原稿の自動判定、文字誤り率、別候補の影響を分けて確認できます。

[実筆の全文OCR・書き手別評価とYomiToku比較](jawildtext/README.md) · [1文字認識の小型化と再評価](#ブラウザ用モデルの再構築と比較) · [デモの動作テストと画面の再生成](#readmeの画像を再生成する) · [印刷原稿の評価](#印刷原稿をブラウザで検証する) · [Python版の実験](../docs/python.md)

## 実筆の手書き原稿

[配布モデルの実測と5分割評価](jawildtext/README.md)では、同じJaWildTextの画像を本作とYomiToku 0.16.2のOCR APIに入力しました。このページのA4評価には別の合成原稿と文書解析APIを使っています。原稿と採点方法が異なるので、各表の中で比較してください。

## 走り書き補正

[1文字の集計](../results/rough.json) · [横書きの入出力](../results/rough-page.json) · [比較表](../docs/recognition.md#走り書き補正)

リポジトリ直下で、Node.js 24と[Pythonの依存関係](../requirements.txt)を用意します。単文字用の準備は初回に元データを取得し、ハッシュ値を確認します。ページの生成には[Tomoeのall.tdic](https://github.com/hiroyuki-komatsu/tomoe_data/blob/main/all.tdic)を使います。フォントや再学習は不要です。

```sh
PYTHONPATH=src python benchmarks/glyphs.py --rough
node benchmarks/rough.mjs 4 > cache/rough.json
node benchmarks/rough-page.mjs /path/to/all.tdic > cache/rough-page.json
diff -u results/rough.json cache/rough.json
diff -u results/rough-page.json cache/rough-page.json
```

### 1文字の比較

[rough.mjs](rough.mjs) は同じ画像で通常判定と補正ありの第1候補を比較します。引数は並列数（1～16、既定は4）です。文脈や文字種は指定しません。結果の `gained` は正解に変わった枚数、`lost` は誤答に変わった枚数、`retried` は追加推論を行った枚数です。

- Inoueの手書きひらがなは50字種それぞれの先頭4枚を補正方法の選択に使い、残る16枚ずつ、計800枚で比較しました。Tomoeは登録順の0始まりで30の倍数を開発に使い、10で割った余りが1の304枚で比較しました。いずれも旧版の評価に使ったデータを含みます。
- 64×64の原画像に、画像番号で固定した擬似乱数を使って傾き、横幅の変化、局所的な波打ちを加え、二値化して再正規化しました。原画像の結果は別集計です。筆順の省略や実際の筆記速度の分布は再現していません。
- 通常の上位2候補の点差が4未満の場合、回転に近い変換2通りと左右へのせん断2通りを追加します。各画像の第2候補の点数で重みを調整し、原画像を2倍に重み付けして全クラスの点数を合成します。既存の文脈補正はこの処理の後です。

### 横書きの比較

[rough-page.mjs](rough-page.mjs) はTomoeの字形に字ごとの傾き、位置ずれと筆画の乱れを加えます。字の線幅は3.1ピクセルです。隣接する字の境界を一つおきに選び、前の字の終点と次の字の始点を結びます。`linkWidth` はつなぐ線の太さで、0は線なし、1.45は細い線、3.1は文字と同じ太さです。

両条件とも画像全体を横書きモードで処理し、文字分割と文脈補正を含む最終結果を[既存の採点方法](score.mjs)で比較します。正解文、文字位置、筆順は認識器に渡しません。1原稿35文字（`development: true`）を開発用に使いました。表には残り2原稿、計84文字について、編集距離の合計を84で割った文字誤り率を条件別に載せています。この小規模な合成テストから実際の走り書きの精度は推定できません。

## 全文OCRの比較を再現する

[トップに戻る](../README.md)　·　[旅行記など6枚の全出力](../results/ocr-holdout.json)　·　[開発用6枚の全出力](../results/ocr-comparison.json)　·　[改善前の出力](../results/ocr-baseline.json)

比較の単位はページです。各ページを丸ごと入力し、行や文字の領域、正解文、文字数を認識器に与えません。以下の数値は各ページで正解文に合わせるのに必要な**挿入・削除・置換の最小回数**です。小さいほど高精度です。

## 旅行記・お知らせ・食材リストの6枚

[旅行記・図書室のお知らせ・食材リスト](holdout.json)を各2通りで描画しました。[初回の未調整評価](https://github.com/tsuyoshi-otake/kana-power-context/blob/252fdbf497ca4d65de5ccf2e25a7a5ed20c1c307/results/ocr-holdout.json)では印刷3枚の誤りが4件、合成手書きとの合計が8件でした。その後、印刷文字の改善に利用したため、以下は同じ原稿の再評価です。v0.2.0は手書きも再評価しました。YomiTokuは同じ画像の保存済み出力を再集計しました。

| 原稿 | 文字数 | 本方式 | YomiToku 段落順 | YomiToku 検出枠順 |
|---|---:|---:|---:|---:|
| 旅行記・合成手書き | 157 | 0 | 0 | 0 |
| お知らせ・合成手書き | 159 | 2 | 14 | 1 |
| 食材・合成手書き | 44 | 0 | 0 | 0 |
| 旅行記・印刷 | 157 | 0 | 0 | 0 |
| お知らせ・印刷 | 159 | 0 | 0 | 0 |
| 食材・印刷 | 44 | 0 | 0 | 0 |
| **合計** | **720** | **2** | **14** | **1** |
| **文字誤り率** | | **0.28%** | **1.94%** | **0.14%** |
| **全文が一致した枚数** | **6枚中** | **5枚** | **5枚** | **5枚** |

**何を評価すると順位が変わるか。** 段落順は文書解析後に人が受け取る本文を想定した主評価です。お知らせの最後の「ご協力ありがとうございます」がYomiTokuでは第1段落の末尾と第2段落の両方に現れました。Markdown出力でも確認できます。この13文字の重複を含むため、全文のCERは本方式のほうが低くなりました。

原因を切り分けるため、採点後の追加検証として、同じYomiTokuの検出枠を中心の高さ、次に左端の座標で並べた結果も掲載しています。この1段組みでは、段落化前の枠に重複はありませんでした。誤りは「ください」を「くださし」とした1件に減ります。本方式では同じお知らせの「机」を「帆」、「椅子」を「権子」と読みました。この6枚だけで、実際の手書き原稿や多段組み、帳票などへの優劣は判断できません。

## 調整に使った6枚

[手紙・業務メモ・買い物リスト](pages.json)は、濁点と本体を分ける処理、小書き文字と長音符の判定、字間の推定、線の太さを変えた再判定の開発に使いました。認識コードに正解文や品名のリストは渡していません。

| 原稿 | 文字数 | [変更前](https://github.com/tsuyoshi-otake/kana-power-context/tree/f73cd65448991674d724e7b71f17328c68aa0f0c) | 本方式 | YomiToku 段落順 |
|---|---:|---:|---:|---:|
| 手紙・合成手書き | 154 | 2 | 0 | 0 |
| メモ・合成手書き | 162 | 3 | 0 | 0 |
| 買い物・合成手書き | 47 | 9 | 0 | 0 |
| 手紙・印刷 | 154 | 0 | 0 | 0 |
| メモ・印刷 | 162 | 0 | 0 | 0 |
| 買い物・印刷 | 47 | 11 | 0 | 1 |
| **合計** | **726** | **25** | **0** | **1** |
| **文字誤り率** | | **3.44%** | **0.00%** | **0.14%** |

印刷の「たまねぎ」をYomiTokuが「たまねき」と読んだ1文字の差です。異なるセットの全文CERは合算していません。

## YomiTokuと比較した原稿の評価条件

- 比較した12枚は800 × 1,132ピクセル、横書き、1段組み、12行です。各セットには3種類の文章があり、同じ文章を合成手書きと印刷に使います。見積書や非公開の実画像は含みません。
- [合成手書き](generate.mjs)にはTomoeの登録字形と自作の筆画を使い、不足する濁点・半濁点や小書き文字を合成します。傾き、太さ、位置のばらつきは各JSONに記録しています。印刷はNoto Sans CJK JP Regularの39ピクセル、行送り78ピクセルです。
- [本方式](run.mjs)はNode.jsとWebAssemblyで、表判定、傾き補正、文字分割、画像認識と文脈補正を行います。端末のフォント照合は使いません。印刷した6枚は別途ブラウザ版でも原画像から読み取り、行ごとに出力の一致を検証しました。正解文は集計用です。文字候補の手動選択や原稿ごとの設定変更はありません。
- [YomiToku](https://github.com/kotaro-kinoshita/yomitoku) は0.16.3の `DocumentAnalyzer` をCPUで実行します。標準の文書解析で、追加の歪み補正は無効です。4モデルのリビジョンを[実行コード](yomi.py)で固定しました。主評価は `paragraphs` と表を `order` 順に結合し、表は行・列順に読みます。追加検証は `words` を使い、どちらも重複行を取り除きません。
- [採点](score.mjs)では1ページずつ改行を除いて連結し、Unicode NFKC正規化と空白除去を行います。記号は残し、Unicodeコードポイント単位でLevenshtein距離を求めます。CERはページごとの距離の合計を正解文字数の合計で割った値です。ページ完全一致も同じ正規化後に測ります。段落の区切りや改行位置自体は採点しません。
- 両方式に渡す直前のRGBAバイト列のSHA-256が違うと集計を中止します。記録中の `kana` が本方式、`yomitoku` が段落順、`yomitokuBoxes` が検出枠順です。各ページの `reference` が正解文です。

## 手元で再実行する

リポジトリのルートから実行します。推論にはNode.js 24.24.0、Python 3.12.16、PyTorch 2.8.0+cpu、torchvision 0.23.0+cpuを使用しました。YomiTokuは比較にのみ使用し、デモには読み込みません。初回はモデルのダウンロードが必要です。

1. [Tomoeのall.tdic](https://github.com/hiroyuki-komatsu/tomoe_data/blob/main/all.tdic) と [NotoSansCJK-Regular.ttc](https://github.com/notofonts/noto-cjk) を入手します。Notoは `fonts-noto-cjk` の日本語フェイス（index 0）を使います。入力のハッシュは [page_fixture.mjs](../src/page_fixture.mjs) と [yomi.py](yomi.py) で検証します。
2. Python環境を準備します。以下はLinuxのCPU用です。

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install torch==2.8.0 torchvision==0.23.0 --index-url https://download.pytorch.org/whl/cpu
python -m pip install yomitoku==0.16.3 pillow==13.0.0 numpy==2.5.5 opencv-python==5.1.0.95 huggingface_hub==2.8.0 timm==1.0.32
```

3. 以下の2つのパスを環境に合わせて設定し、原稿生成、両方式の推論、集計を順に実行します。結果は `cache/` に保存されます。

```sh
TOMOE=/path/to/all.tdic
NOTO=/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc
node benchmarks/generate.mjs "$TOMOE"
python benchmarks/yomi.py "$NOTO"
node benchmarks/run.mjs > cache/dev.json
node benchmarks/generate.mjs "$TOMOE" --holdout
python benchmarks/yomi.py "$NOTO" --holdout
node benchmarks/run.mjs --holdout > cache/holdout.json
diff -u results/ocr-comparison.json cache/dev.json
diff -u results/ocr-holdout.json cache/holdout.json
```

モデルの実行環境やフォント描画の違いで結果が変わることがあります。差があればまず各ページの `sha256` を比べてください。推論済みの同じ入力を再集計する場合は `--score-only`、本方式の出力だけを `cache/comparison/` に作る場合は `--kana-only` を使えます。`npm test` では公開した正解文と両方式の出力から件数を再計算します。

## 印刷原稿をブラウザで検証する

[入力文](print-pages.json)から[Pillowで画像を作り](print_inputs.py)、[PlaywrightでA4版にPNGを読み込ませます](print.cjs)。原稿名はすべて `input.png` とし、正解文はブラウザに渡しません。処理後に入力キャンバスの画素を取り出して、元画像と同じSHA-256であることを確認します。行順を保ったテキストを保存し、上と同じCERで採点します。

| 原稿 | 書体とサイズ | 正解文字数 | 初回の誤り | 現行版の誤り |
|---|---|---:|---:|---:|
| 図書館・日記・料理教室 | Noto Sans CJK JP 39 px | 412 | 1 | 0 |
| 同じ3文書 | Noto Serif CJK JP 35 px | 412 | 1 | 0 |
| 同じ3文書 | Noto Sans CJK JP Bold 32 px | 412 | 0 | 0 |
| **初回評価時に調整から外した美術館の案内** | Noto Sans CJK JP 39 px | 149 | 0 | 0 |
| **同じく庭の観察記** | Noto Serif CJK JP 35 px | 139 | 0 | 0 |
| **同じく会議の案内** | Noto Sans CJK JP Bold 32 px | 148 | 0 | 0 |

[初回9枚の出力](../results/ocr-print-initial.json)では、「センターです」の長音が「上」に、「週末」の「末」が「未」になりました。カタカナ語に続くひらがなの扱いを変え、端末の字形照合が僅差のときにモデルの有力な候補を残しました。[修正後の出力](../results/ocr-print.json)では9枚とも一致しました。最後の3枚は修正後に追加したもので、初回と現行版は同一の測定です。実物の紙を撮った試験や書体を未知にした試験は含んでいません。

YomiTokuとの比較対象の印刷6枚（723文字）、再評価9枚（延べ1,236文字）、初回の調整に使っていない3枚（436文字）を合わせると18枚、延べ2,395文字です。異なる文章は12本です。追加12枚ではYomiTokuとの比較は行っていません。

使用環境はChromium 140.0.7339.0、Pillow 13.0.0、Noto CJKの日本語フェイスです。等間隔の横書きと推定した原稿では、端末のゴシック体・明朝体の通常と太字を試し、かなの一致度から照合用の書体を選びます。**入力を描いたフォントが認識側にもある条件**です。認識用の書体名や文字サイズを原稿ごとに設定していません。照合は一時的にメモリを使います。フォントがない環境や実際のスキャン、影のある写真、異なるレイアウトでは結果が変わります。

リポジトリのルートから実行します。印刷だけを試す場合、YomiTokuやTomoeは不要です。下の例はLinuxで `fonts-noto-cjk` を導入した環境を想定しています。

```sh
python -m pip install pillow==13.0.0
python benchmarks/print_inputs.py /usr/share/fonts/opentype/noto
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
python -m http.server 8250 --bind 127.0.0.1
```

別の端末で次を実行します。別途インストールしたChromiumを使う場合は `CHROMIUM_BIN` に実行ファイルを指定できます。

```sh
node benchmarks/print.cjs > cache/print-result.json
diff -u results/ocr-print.json cache/print-result.json
```

上のYomiToku比較で使った印刷6枚も生成済みなら、`node benchmarks/print.cjs --previous` でブラウザとNode.jsの各行を照合できます。比較用ファイルの名前にある `holdout` は初回評価の区分です。現在は調整に使用した原稿として扱います。

## READMEの画像を再生成する

リポジトリのルートで `python -m http.server 8250 --bind 127.0.0.1` を起動します。日本語フォントのある環境で、別の端末から次を実行します。1文字版のテストと画面の再生成には評価用の外部データは不要です。

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
node tests/demo.cjs
node benchmarks/single-gallery.cjs
KANA_GALLERY=1 node tests/guide-hand.cjs
```

[1文字認識の画面](../docs/ocr-single.png)は、見本から「あ」「の」「山」を順に認識して「文章に追加」を押し、句点を付けた後のスクリーンショットです。表示されるミリ秒数は実行環境によって変わります。テストはPC幅とスマホ幅で手書き、同一写真からの連続入力、候補の選択、文章の編集、コピー、同じタブでの復元、文脈補正を確認します。

[手書き原稿版の画面](../docs/ocr-hand-page.png)は縦書きの合成メモを認識して「ハ」と枠を照合したものです。開発ガイドからダウンロードしたZIPとコピー用HTMLの動作確認には unzip を使います。

次の2枚は、上の手順で開発用原稿を生成した後に `node benchmarks/gallery.cjs` で再生成できます。

[見積書](../docs/ocr-form.png)はデモの見本を、[手紙](../docs/ocr-letter.png)は開発用の入力をブラウザで認識します。左に原稿、右に出力欄の全文を配置します。見積書のタブ区切りは表に整形しています。手紙は公開した認識結果と一致することを検証してから画像を書き出します。

## ブラウザ用モデルの再構築と比較

配布済みのKPCをアプリに組み込む場合は `npm run build:sdk` だけで済みます。以下はモデルそのものを作り直す場合と、旧版との比較を再実行する場合の手順です。リポジトリのルートで実行してください。

- Linux x64、Node.js 22以降、Pythonと `requirements.txt` の依存関係を使用します。再構築にはGNU Make、Cコンパイラ、OpenMP対応のg++と `fonts-noto-cjk` が必要です。
- [変換処理](../src/slim.py)は元のKanjiDNN v4、Noto Serif CJK Bold、Hina Mincho、Zen Kurenaido、Zen Maru GothicのファイルをSHA-256で検証します。初回は未取得のONNXと3書体をダウンロードします。書体ごとに字種順で先頭5,000枚から48枚おきに105枚を取り、出力チャネルの補正に使います。
- Klee OneとBIZ UDゴシックの画像は重みの学習には使いません。両書体の集計値を設定の選択に使いました。別の環境ではフォント、描画、浮動小数点演算の差で数値が変わる場合があります。
- [単文字用の変換](../src/single.py)はNoto Serif CJK Regular、Hina Mincho、Zen Kurenaido、Zen Maru Gothicの4書体で出力層の先頭635組を調整します。末尾20組は前版と同じ最初の3書体で調整します。かな補助モデルは分割ごとにOmniglotの学習側256枚と合成画像256枚で補正します。配布用の分割5はOmniglotの精度測定に使いません。初回はOmniglotの画像も取得します。
- `make single` は単文字用のKPC、`web/single.json` と分割別の評価用NPZを生成します。`npm run pack:models` はA4用も含めた `models/packed/`、`web/packed.json` と `web/single.json` を再生成します。作業用コピーで実行してください。学習済みのNPZは変更しません。

```sh
python -m pip install -r requirements.txt
npm run pack:models
npm test

# 比較対象のv0.3.0のタグが手元にない場合のみ git fetch origin tag v0.3.0
mkdir -p cache/v3
git show v0.3.0:web/single.json > cache/v3/single.json
git show v0.3.0:models/packed/single/power_ascii.kpc > cache/v3/power_ascii.kpc

# WebAssemblyによる旧版と新版の比較
PYTHONPATH=src python benchmarks/packed_inputs.py
PYTHONPATH=src python benchmarks/glyphs.py
node benchmarks/packed.mjs --single
node benchmarks/glyphs.mjs --single
node benchmarks/latency.mjs

# v0.1.1とv0.2.0の比較を再現する場合
node benchmarks/packed.mjs
node benchmarks/glyphs.mjs

# v0.1.1とv0.2.0の通信を除いた初期化時間。新しいWorkerごとに7回ずつ測定
node benchmarks/load.mjs
```

[`--single` のかな5分割](../results/v4.json)はv0.3.0とv0.4.0を比較します。変更した主モデルと索引は版ごとに読み、同じかな補助モデルと文脈モデルを両版で使用します。各分割の評価画像をその分割の学習と補助モデルの補正から除き、前後の文字を与える条件では中央を除く最大8文字だけを渡します。補正に渡す画像候補はv0.3.0で48件、v0.4.0で64件です。48、64、96、128、256件を比較し、最多の正解数を得た最小の候補数を採用しました。

[追加9組](../results/v4-glyphs.json)には配布用のかな補助モデルを使います。`node benchmarks/glyphs.mjs --single notoBold` のように対象を絞れます。全文OCRの処理や前後の文字は使いません。Omniglotと既存6組の集計値を設定選択にも使いました。線幅補正を入れた後で2書体を追加し、その結果を受けて字種ごとの点数を補正しました。補正値の学習に使ったのは出力層と同じ4書体です。画像のみの設定を固定した後にBIZ UD明朝を追加しました。

- `zenBold` はZen Kaku Gothic New Boldに字形のある6,534文字です。対象のうち6文字は未収録で、両版とも評価対象外です。
- `shippori` はしっぽり明朝 Regularの6,540文字です。
- `bizMincho` はBIZ UD明朝 Regularの6,540文字です。3書体とも120 pxで1文字ずつ描画し、同じ手順で正規化します。

[`latency.mjs`](latency.mjs) はInoue、Tomoe、Noto Sans CJKの標準と太字から等間隔に各8枚、計32枚を選びます。1回のウォームアップ後、実行する順番を毎回入れ替えながら新旧を各8回測ります。1回ごとの所要時間を32で割り、中央値を比較します。線幅補正と候補の順位付けを含み、画像の切り出し、通信、モデルの初期化、画面描画は除きます。

今回の測定結果（Node.js 24.24.0、x64、単位はms/文字）を示します。

| 版 | 中央値 | 8回の測定値 |
|---|---:|---|
| v0.3.0 | 37.11 | 42.15, 34.55, 46.55, 38.58, 35.33, 42.25, 35.49, 35.63 |
| v0.4.0 | 39.41 | 45.86, 40.49, 35.53, 43.05, 43.38, 33.25, 38.34, 35.44 |

JSONの `baseline` と `slim` はそれぞれ旧版と新版の正解数です。`changed` には誤答から別の誤答に変化したケースも含めます。`--single` を省くと、v0.1.1と同じ重みのNPZを比較元とする[従来の5分割](../results/packed.json)と[外部5組](../results/glyphs.json)を実行します。

[印刷の6枚](../results/ocr-print-comparison.json)と[追加12枚](../results/ocr-print.json)はv0.2.0でも再評価しました。YomiTokuは既存の出力を使い、入力画像のハッシュが同じことを確認して集計しています。
