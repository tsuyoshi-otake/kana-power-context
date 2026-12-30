# Recheck 9 の手書き原稿評価

[手書き原稿デモ](https://tsuyoshi-otake.github.io/kana-power-context/hand.html) · [SDKと実行例](../../sdk/hand/README.md) · [開発データの集計](recheck9/README.md)

| 評価対象 | 文字数 | Recheck 9 文字誤り率 | YomiToku 0.16.2 文字誤り率 |
|---|---:|---:|---:|
| 配布モデル、横書き実筆16枚 | 2,767 | 10.44% | 1.77% |
| JaWildText、筆者別5分割1,065枚 | 116,075 | 8.62% | 8.01% |

[16枚の試験](../../results/recheck9/README.md)は事前にAIが転記した未校正の文と、同じ画素から得た認識結果を比較した。空白と改行は除外した。

[JaWildText](https://huggingface.co/datasets/llm-jp/jawildtext) は開発にも使用した。筆者51人を[5組](folds.json)に分け、組ごとに評価対象の筆者を除いて学習したモデルで測定した。配布SDKには組0を除外して学習したモデルを収録している。採点は改行を含む。開発過程で注目した組0や他の組の集計から、未知原稿の精度を保証することはできない。

## 集計と配布ファイルの検証

リポジトリのルートで実行する。原稿や本文をダウンロードせずに検算できる。

```sh
python3 results/recheck9/verify.py
python3 benchmarks/jawildtext/recheck9/verify.py
npm run build:sdk
unzip -q run/kana-power-hand.zip -d run/verify-hand
(cd run/verify-hand/kana-power-hand && sha256sum -c ../../../benchmarks/jawildtext/sdk-sha256.txt)
```

配布ファイルは[全37件](sdk-sha256.txt)、展開後 **8,903,757 バイト**。モデルの再学習は不要。組0の重み・辞書からデモ用出力を作り直す開発者は Node.js 24 と esbuild 0.28.2 で `node sdk/build-hand.mjs --sync` を実行し、チェックサムと推論の一致を確認する。

## 検証用データ

- [Recheck 9の原稿別集計](recheck9/paired.csv)は開発用の5モデルに対応する。[独立した対照記録](paired.csv)の `yomi_edits` を同じ原稿IDで照合する。対照記録の `pen_edits` と `ctc_edits` は過去の方式を調べるための列で、Recheck 9の値には使わない。
- [入力画像の準備](prepare.py)と[YomiTokuの推論](yomi_run.py)ではグレースケール画素を共有し、長辺は最大1,600ピクセルにする。推論時に正解の方向や文字列を渡さない。[位置推定と行認識](../../docs/recognition.md#手書き原稿の位置推定)
- Mozcの用語辞書は `python src/hand_terms.py --download --output cache/rebuilt-terms.bin` で生成し、`cmp cache/rebuilt-terms.bin models/packed/terms.bin` で照合できる。[辞書の検証値](../../results/mozc_sha256.json)
