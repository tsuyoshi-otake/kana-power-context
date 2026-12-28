# 全文OCRの比較を再現する

[トップに戻る](../README.md)　·　[未調整6枚の全出力](../results/ocr-holdout.json)　·　[開発用6枚の全出力](../results/ocr-comparison.json)　·　[改善前の出力](../results/ocr-baseline.json)

比較の単位はページです。各ページを丸ごと入力し、行や文字の領域、正解文、文字数を認識器に与えません。以下の数値は各ページで正解文に合わせるのに必要な**挿入・削除・置換の最小回数**です。小さいほど高精度です。

## 認識コードを固定してから採点した6枚

[旅行記・図書室のお知らせ・食材リスト](holdout.json)を各2通りで描画しました。開発用と文章を分け、採点結果を見てからの再調整は行っていません。字形・描画条件は共通です。新しい筆者を集めた試験ではありません。

| 原稿 | 文字数 | 本方式 | YomiToku 段落順 | YomiToku 検出枠順 |
|---|---:|---:|---:|---:|
| 旅行記・合成手書き | 157 | 0 | 0 | 0 |
| お知らせ・合成手書き | 159 | 1 | 14 | 1 |
| 食材・合成手書き | 44 | 3 | 0 | 0 |
| 旅行記・印刷 | 157 | 1 | 0 | 0 |
| お知らせ・印刷 | 159 | 1 | 0 | 0 |
| 食材・印刷 | 44 | 2 | 0 | 0 |
| **合計** | **720** | **8** | **14** | **1** |
| **文字誤り率** | | **1.11%** | **1.94%** | **0.14%** |
| **全文が一致した枚数** | **6枚中** | **1枚** | **5枚** | **5枚** |

**何を評価すると順位が変わるか。** 段落順は文書解析後に人が受け取る本文を想定した主評価です。お知らせの最後の「ご協力ありがとうございます」がYomiTokuでは第1段落の末尾と第2段落の両方に現れました。Markdown出力でも確認できます。この13文字の重複を含むため、全文のCERは本方式のほうが低くなりました。

原因を切り分けるため、採点後の追加検証として、同じYomiTokuの検出枠を中心の高さ、次に左端の座標で並べた結果も掲載しています。この1段組みでは、段落化前の枠に重複はありませんでした。誤りは「ください」を「くださし」とした1件に減ります。本方式では「机」を「帆」、「二人」を「一人」とするなど、より多くのページで文字を誤りました。この6枚だけで、実際の手書き原稿や多段組み、帳票などへの優劣は判断できません。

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

印刷の「たまねぎ」をYomiTokuが「たまねき」と読んだ1文字の差です。開発用の結果と未調整の結果は合算していません。

## 評価条件

- 全入力は800 × 1,132ピクセル、横書き、1段組み、12行です。各セットには3種類の文章があり、同じ文章を合成手書きと印刷に使います。見積書や非公開の実画像は含みません。
- [合成手書き](generate.mjs)にはTomoeの登録字形と自作の筆画を使い、不足する濁点・半濁点や小書き文字を合成します。傾き、太さ、位置のばらつきは各JSONに記録しています。印刷はNoto Sans CJK JP Regularの39ピクセル、行送り78ピクセルです。
- [本方式](run.mjs)はNode.jsとWebAssemblyで、ブラウザ版と同じ表判定、傾き補正、文字分割、画像認識と文脈補正を行います。正解文は集計用です。文字候補の手動選択や原稿ごとの設定変更はありません。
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

## READMEの画像を再生成する

上の開発用原稿を生成後、1つ目の端末で `python -m http.server 8250 --bind 127.0.0.1` を起動します。日本語フォントのある環境で、別の端末から実行します。

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
node benchmarks/gallery.cjs
```

[見積書](../docs/ocr-form.png)はデモの見本を、[手紙](../docs/ocr-letter.png)は開発用の入力をブラウザで認識します。左に原稿、右に出力欄の全文を配置します。見積書のタブ区切りは表に整形しています。手紙は公開した認識結果と一致することを検証してから画像を書き出します。
