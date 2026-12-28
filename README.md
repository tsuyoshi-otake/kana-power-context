# Kana Power Context

**ASCII 1文字を11〜20乗し、整数オーバーフローで10個の重みを作る。** [Miles CranmerのMNISTの実験](https://x.com/MilesCranmer/status/2137236204248764563)を、日本語の手書き文字認識と文脈補正に応用した研究用の実装です。

1文字の画像から漢字・ひらがな・カタカナなど6,540文字と `REJECT` の計6,541候補を一括で採点します。前後の文字や画像があれば、上位候補を言語モデルで並べ替えます。画像認識用モデルは約3.36 MBです。

> [!IMPORTANT]
> **99.18%（1,805 / 1,820）は、基本かな91字種の単文字画像に前後の文脈を合成した5分割交差検証の成績です。** 同じ画像を単独で認識した場合は96.15%（1,750 / 1,820）です。6,540文字すべての実筆や自然な手書き文章での正解率は未測定です。

## 使い方

Python 3.12とCPUで確認済み。リポジトリ直下から実行する。推論はオフラインで動く。画像は白地に濃い線で1文字ずつ、左から読ませたい順に渡す。透過PNGも使える。

```sh
git clone https://github.com/tsuyoshi-otake/kana-power-context.git
cd kana-power-context
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python src/check.py
python src/show_weights.py
python src/show_weights.py --char '+'
python src/show_weights.py --char ' '
python src/show_weights.py --char '@'
```

`show_weights.py` は、実際のモデルの先頭の1バイト（`O`、ASCII 79）や指定した文字を使い、符号付き下位64ビットと桁数制限なしの結果を並べて表示する。スペースは13乗から、`@` は11乗から下位64ビットがすべて0になる。

画像を認識するには、次のファイル名を手元の画像に置き換える。

```sh
python src/read.py sample.png
python src/read.py --left トマ --right を買う sample.png
python src/read.py 1.png 2.png 3.png
python src/read.py --center 1.png 2.png 3.png 4.png 5.png 6.png 7.png 8.png 9.png
python src/read.py --balanced sample.png
```

- 1枚だけ渡すと画像だけで上位5候補を表示する。前後の正しい文字が分かる場合は --left と --right で指定できる。入力の直前・直後を各4字まで使う。
- 画像を複数指定すると行全体を推定する。--center は9枚中の中央1文字に集中し、中央48候補・周囲各10候補の組み合わせを調べる。報告した9文字試験はこの方式。行画像からの自動切り出しや筆順の取得は行わない。
- 漢字が多いときは --balanced で、かなに加算する最大値を7.6から3.5に抑えられる。語彙とモデル容量は変わらない。
- --big-context は文脈モデルの桁数制限を外す比較実験用。Linux x86-64でAVXに対応する場合、make test 後に --asm を付けると元の特徴抽出器の復元と6,541候補の内積にアセンブリを利用する。追加CNNと言語モデルにはPyTorchとNumPyを使う。

## 第1候補の正解率

| 評価条件 | ひらがな46字種・920枚 | カタカナ45字種・900枚 |
|---|---:|---:|
| 基礎モデル（ASCII出力層） | 732（79.57%） | 494（54.89%） |
| Omniglotで追加学習せず、画像のみ | 874（95.00%） | 772（85.78%） |
| 同上、前後も画像から判定 | 917（99.67%） | 865（96.11%） |
| 5分割交差検証、画像のみ | 912（99.13%） | 838（93.11%） |
| 5分割、3文字の遷移で経路を探索 | 919（99.89%） | 882（98.00%） |
| 5分割、前後も画像から判定 | **919（99.89%）** | **886（98.44%）** |
| 5分割、前後の正解文字を指定 | 919（99.89%） | 888（98.67%） |
| 5分割、前後も画像から判定し文脈側の桁数制限を解除 | 911（99.02%） | 836（92.89%） |

前後も画像で読む条件は合計1,805 / 1,820（99.18%）。カタカナ単独で99%に達するにはあと5枚の正解が必要。文脈によってカタカナ49枚の誤りが直り、正しかった「モ」1枚が「セ」に変わった。上位5候補にはひらがな920枚、カタカナ897枚の正解が入った。前後を指定したときの成績は補助入力のある条件であり、全自動の値には含めない。

### 分割と結果の読み方

1. Omniglotの1,820枚を使用。各字20枚を画像番号順に4枚ずつ5組に分け、1組を評価、残り16枚を学習に使用。全画像は評価に1回ずつ登場する。画像単位の分割で筆者の独立性は保証できない。「ケ」の実筆見本は含まれず、活字で評価枚数を補っていない。
2. 別のかな画像43,674枚、追加フォント4,425枚、混同しやすい漢字・小書き文字なども使用。追加画像は透明度から筆跡を抽出したマンガ等の文字を含み、単独の手書き見本と分布が異なる。32画素で評価画像との完全一致を除いた。Omniglot未使用の条件にもこれらは使用した。配布用の fold5 と hi_5 は全20枚で別に学習した。交差検証で配布用重みは使っていない。
3. Tatoebaの日本語文を正規化・重複除去してハッシュで199,394文の学習、12,207文の調整、37,417文の試験に分割。各評価画像に対応する文字を含む文の位置を、スコアを見る前に抽出した。稀な文字では位置を再利用し、1,820例で1,791の異なる位置を使用。条件調整時と試験時で文は別だが中央の画像は同じである。試行を重ねた探索評価であり、完全な盲検試験ではない。
4. 前後各4文字、計14,560枠の内訳は手書き7,496枠、Noto Sans CJK JPの活字4,692枠、句読点・範囲外・文端などの記号2,372枠。手書きは中央と同じ評価分割から別画像を採用し、モデルが未学習の画像だけで構成。漢字、濁音などは活字で補った。全自動条件では文字の正解IDをスコア計算に渡さない。src/retest.py は画像部分の正解IDを隠した場合に候補が変わらないことも検査する。
5. 活字を補わない追加試験では、評価文から対象の基本かなだけが3文字以上連続する異なる19,328区間を抽出。手書き1,756枚を再利用し、文字列全体で推定した。ひらがな89,252 / 89,427（99.80%）、カタカナ11,788 / 12,106（97.37%）。字種の頻度が偏り、カタカナは44字種。10万枚の独立した手書きサンプルを集めた試験ではない。

### 他の文字への影響

| 画像のみで比較 | 基礎モデル | かな優先 | --balanced |
|---|---:|---:|---:|
| Inoueの手書きひらがな1,000枚 | 780 | 939 | 936 |
| Tomoeの登録字形3,035例 | 3,011 | 2,978 | 3,012 |
| Noto Sans CJK JP 6,540字 | 6,483 | 6,450 | 6,483 |
| よもぎフォント6,538字 | 6,477 | 6,445 | 6,478 |
| Klee One 6,540字 | 6,506 | 6,474 | 6,502 |
| BIZ UDゴシック6,540字 | 6,481 | 6,451 | 6,479 |

Inoueは紙に書いた50字種の別データで、学習には使用していない。ほかは手本またはフォント。--balanced を9文字試験に適用すると交差検証でひらがな918/920、カタカナ878/900になる。REJECTは候補に含まれるが、合成した線画と空白20件でREJECTが第1候補になったのは改善版で0件。無効入力の排除には別の判定が必要。

## べき乗と文脈の使い方

種を s、組の中の位置を j = 0…9 とすると、重みは次の式で作る。整数の累乗を先に完了し、符号付きの下位64ビットを取り出してから浮動小数点に変換する。

```python
x = pow(int(s), 11 + j, 2**64)
w = (x if x < 2**63 else x - 2**64) / 2**63
```

- 元の画像モデルは1バイトから10重みを生成するASCII出力層を維持した。2つの補助CNNを全画像で動かし、基本かな92字と比較用1出力の差を元のスコアに加える。学習時に固定した出力の種に合わせて前段を最適化した。文字種や正解に基づく振り分けはない。CNN内部は複数の種の加重和とチャンネル別倍率で近似し、バイアス・倍率は別に保存する。
- 3文字モデルでは直前の2文字から、次に来る文字10個ずつの対数頻度を、8個の種と共通の係数・大きさで復元。出現の少ない並びは短い履歴に戻す。候補のつながりをViterbi法で探索し、中央の各候補について最良の経路を比較する。
- さらに、前後2文字ずつを使う小型モデルが中央の候補を再採点する。前後を手で指定する場合には各4文字を使うモデルも併用する。文字埋め込みと中間層を各10個の種で復元し、出力層は1個の種で10候補を生成する。桁数制限解除の対照実験は、3文字モデルの種と文脈予測器の出力層の種だけを多倍長整数で累乗した。同じ画像スコア、文脈入力、候補、係数、クリップ規則を使った。
- 画像モデル3,360,119バイト、3文字モデル1,095,846バイト、短い文脈モデル370,118バイト。全自動で使うモデルは4,826,083バイト。前後を指定する長い文脈モデル442,310バイトも含めると5,268,393バイト。コード、ラベル表、実行環境、評価専用重みを除く。復元後のメモリ消費はファイルサイズより大きい。

## 検証と再学習

Linux x86-64（AVX対応）なら `make test` でアセンブリ版をビルドし、NumPy版との一致も検査できる。アセンブリは [src/seed.s](src/seed.s)、重みの復元は [src/power.py](src/power.py)、文字列の探索は [src/sequence.py](src/sequence.py) を参照。

### 評価の再現

主要な評価用モデルはすべて同梱している。[results/long_cv.csv](results/long_cv.csv) と [results/long_base.csv](results/long_base.csv) が試験例ごとの記録。前者が5分割、後者がOmniglotでの追加学習なし。image、joint、given の順に画像だけの予測、周囲の画像も認識した予測、前後の正解文字を指定した予測を示す。5文字の試験は results/cv.json と results/base.json に記録した。

再計測は、OmniglotのダウンロードとNotoSansCJK-Regular.ttcが必要。使用したフォントのSHA-256は b76b0433203017ca80401b2ee0dd69350349871c4b19d504c34dbdd80541690a。日本語はTTCの0番を使用。配布モデルからの再測定では、元画像とNotoの再描画から評価し、保存済みの予測との相違が0件であることを確認した。

```sh
python src/retest.py --font /usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc
python src/retest.py --font /usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc --group base
```

### 基礎モデルの再構築

KanjiDNN v4 から [models/power_ascii.npz](models/power_ascii.npz) を作る工程だけを試せる。次のコマンドは元モデルとフォントを取得し、`cache/base/models/power_ascii.npz` に出力する。再構築に使うのは元モデルと校正用フォントだけで、評価用の手書き画像は使わない。Linux、Cコンパイラ、Noto Serif CJK の Regular と Bold が必要。CPUやライブラリにより結果が変わる場合がある。

```sh
make fit.so
OPENBLAS_NUM_THREADS=1 python src/rebuild_base.py /usr/share/fonts/opentype/noto
```

### かなと文脈の学習

再学習は書き込み用の別コピーで実行する。models と results を更新する。Noto Sansに加えNotoSerifCJK-Regular.ttcとNotoSerifCJK-Bold.ttcを使う。元の power_ascii.npz は固定。外部配布ファイルの版や画像の描画環境、CPUの数値計算の違いで学習結果は変化する。Tatoebaの公開ダンプは定期的に更新される。今回の版はSHA-256 0311de1f82865fc26616bc440c66e2a186f012491eb5eafc6e70ee004b5f5986。更新で再取得できない場合にも、同梱したモデル・試験位置による上の再計測は可能。

```sh
python -m pip install -r requirements-train.txt
bash rebuild.sh /usr/share/fonts/opentype/noto
```

## 参考文献・ライセンス

| 対象 | 条件と出典 |
|---|---|
| ソースコード、KanjiDNN v4改変版 `models/power_ascii.npz`、元のラベル表 | [Apache License 2.0](LICENSE.txt)。改変内容と原典は [NOTICE.txt](NOTICE.txt) に記載 |
| Tatoeba由来の文例断片（`data/long_test.npz` の文字列部分） | [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/)。[提供者一覧](data/TATOEBA-AUTHORS.txt) と [文ID](results/long_cv.csv) を参照 |
| かな補助モデル、文脈モデル | それぞれ下記のデータで学習。元データの権利は各提供者に帰属。第三者の権利について包括的な利用許諾は行わない |

学習・評価に用いた原画像、フォント、元の文例集は含めていない。追加学習に使った real-handwritten-kana の配布ページではライセンスの明示を確認できなかった。元データの再配布や商用利用を検討する場合は各配布元の条件を確認すること。

- [KanjiDNN v4 / Andreas Gaiser](https://huggingface.co/gaiseras/kanjiDNN) の特徴抽出器を圧縮し、出力層をASCIIのべき乗による方式に置き換えた。
- [Liangほか、ICFHR 2016](https://web.tuat.ac.jp/~nakagawa/pub/2016/pdf/Liang_ICFHR2016.pdf) の候補列、3文字の言語モデル、経路探索を参考にした。今回は分割済み文字画像を扱い、同論文の数値とは直接比較できない。
- [Tatoeba](https://tatoeba.org/en/downloads) の日本語文を使用。出典およびデータ提供者は NOTICE.txt と data/TATOEBA-AUTHORS.txt を参照。
- [Google Mozc](https://github.com/google/mozc/tree/master/src/data/dictionary_oss) の辞書から205,181語を使った比較も実施。開発時の一条件でカタカナの正解が879件から875件に減ったため採用しなかった。検証用の src/mozc.py と results/combined.log に記録。オプションの辞書モデルは実行に不要。
- [Omniglot](https://github.com/brendenlake/omniglot)、[Inoue](https://github.com/inoueMashuu/hiragana-dataset)、[real-handwritten-kana](https://huggingface.co/datasets/JustANormalTinkerer/real-handwritten-kana) などの利用元は NOTICE.txt にまとめた。
