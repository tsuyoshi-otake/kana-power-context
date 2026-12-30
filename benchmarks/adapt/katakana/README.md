# カタカナの外部評価用画像

`requirements.txt` の環境でリポジトリのルートから実行します。

```sh
PYTHONPATH=src python benchmarks/adapt/katakana/prepare.py
```

`cache/adapt/` に各組の `.x`（64×64）、`.small`（32×32）、`.json`（正解クラスIDの配列）を作成します。出力先は `--out ディレクトリ` で変更できます。画像は背景を0とする符号なし8ビット整数で、行優先、ヘッダーなしです。既存の単字評価と同じ `preprocess` と `sample32` を使い、取得した原本と出力のハッシュを照合します。認識器は実行しません。

| 組 | 出典・選定方法 | 範囲 |
|---|---|---|
| `lef` | [LefebvreTom の自作描画テスト](https://github.com/LefebvreTom/CNN_Katagana_Recognition/tree/f30d16d431af6756164220c94ae77e98f21e80b6) の `testDetection*.png` を白地に反転 | 48字各1枚、ヰ・ヱを含む |
| `kat144` | [lnastaly の画像分類用データ](https://github.com/lnastaly/katakana-recognition/tree/bb87cf63a703ce4d6959b2eda3727057ba5ace71/datasets/dataset_mnv2) の train と validation から重複を除去 | ア・ン・ノ・ヌ・シ・ソ・ス・タ・ツ・ヤの10字、計144枚 |

`kat144` は元のラベルを保ち、各字15枚をファイル名の連番順に調べます。すでに採用した同じ字と64×64画素のコサイン類似度が0.995以上のときだけ後続を除きます。原本が同じ4枚と、酷似した2枚が対象です。筆記者数や作成方法は記載されていません。2組は別々に集計し、紙の原稿や多人数の筆跡を代表する指標とは扱いません。

どちらも画像の再配布条件を確認できていないため、画像は同梱せず、実行時に各出典の指定リビジョンから取得します。
