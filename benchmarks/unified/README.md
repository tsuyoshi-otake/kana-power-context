# 統合版の測定と再現手順

判定の対象を「原稿の読み方」「認識した本文」「別の読みの提案」に分けて測ります。いずれも開発時から参照している原稿での回帰試験です。未知の筆者や写真に対する精度を示す試験には使えません。

## 読み方の自動判定

[検証した91枚](../../results/unified/route.json)のうち、実筆の手紙等16枚と業務メモ57枚はすべて手書き、印刷18枚はすべてA4横書きと判定しました。入力画素に変更がないことも確認しています。業務メモ57枚は分類だけで、本文の採点には含めていません。別途、罫線付きの見積書見本で表の検出、合計5,280円の照合、CSV出力を確認しました。撮影した帳票の正解率は未測定です。

## 同じ書体を使える印刷文書

[18枚の出力](../../results/unified/print.json)はA4版の[6枚](../../results/ocr-print-comparison.json)と[12枚](../../results/ocr-print.json)の出力と改行まで一致しました。2,395文字の誤りは0件です。248字の再判定で26件の別候補があり、すべてを採用すると正しい本文が変わります。端末に同じフォントがある条件での合成原稿です。

PillowからNoto CJKの明朝・ゴシックを使って作成します。各入力を既存のRGBAのSHA-256と照合し、実際のブラウザーでWorkerを起動します。Node.js 22以上、PlaywrightとChromiumを用意し、リポジトリのルートで実行します。別の端末で同じルートを `python -m http.server 8250 --bind 127.0.0.1` で配信します。

```sh
mkdir -p run
python benchmarks/unified/print_inputs.py /usr/share/fonts/opentype/noto
node benchmarks/unified/print.cjs > run/print-auto.json
node tests/guide-hand.cjs
node tests/unified-demo.cjs
```

`KANA_MODULE` で同じサーバーに展開したSDKのURLパスを、`CHROMIUM_BIN` で実行ファイルを指定できます。掲載した結果はリポジトリのESモジュールでの計測です。展開した配布版でも縦書きと横書きの合成メモ、印刷文、表と文脈付きの1文字の動作を確認しました。

## 実筆の本文

[実筆16枚の結果](../../results/unified/hand.json)は、すべて手書き原稿に振り分けられ、旧Recheck 9と改行を含めて一致しました。2,767字中289字の誤りでCERは10.44%です。同じ16枚で測ったYomiToku 0.16.2の既存結果は1.77%です。

517字を再判定し、125件の別候補を提示しました。1件ずつ採用すると、誤りが減る候補が36件、同数が25件、増える候補が64件です。全部を採用すると誤りは317字（11.46%）になります。提案は確認用で、初期出力には反映しません。

[従来の評価](../../results/recheck9/README.md)と同じ16枚です。認識前に別のAIが転記した正解文には、人による校正が入っていません。NFKC正規化と空白除去後の編集距離を使います。測定はNode.jsから画素を直接渡す方法で行い、手書きのブラウザー版で長辺1,600pxを超えたときの縮小は含みません。該当するのは原稿5、16です。認識用の入力は画像のみで、原稿番号・正解文・旧版の結果は渡しません。

処理時間には大きなばらつきがありました。共有環境では一部の並行実行がメモリ不足で停止したため、対象を個別に再実行しています。特に原稿14（手書きメモ59字）は、Node.jsでメモリ使用量を抑え、進捗通知時に不要なメモリを回収した再実行で約4分9秒かかりました。起動・採点・終了確認を含む経過時間で、ブラウザーでの速度を示す値ではありません。

元画像、参照文、抽出された原文は再配布しません。再実行には次のローカルデータを用意します。

- `KANA_LETTERS` に[手紙等16枚](../../results/recheck9/letters16/summary.json)の保存先、`KANA_MEMOS` にIngCrowd/japanese-handwriting-office-memoの開発用57枚の保存先を指定します。各ディレクトリの `manifest.json` の `rows` に `id`、`shape`（幅、高さの順）、`input_sha256` を入れ、8ビットの無加工グレースケール画素を `input/番号.gray` に置きます。
- 実筆16枚の採点には `KANA_LETTERS` 下の `input/番号.shape`（JSON配列）、`private/reference.json`（番号順の正解文の配列）、`KANA_BASELINE` の `番号.json`（旧版の出力を `text` に収録）も必要です。[入力と旧版出力の検証値](../../results/recheck9/letters16/paired.csv)を照合します。
- `hand.mjs` は1行につき1原稿のJSONを出力します。引数で番号を指定すると個別に実行できます。各候補を1つだけ反映して測った改善・同数・悪化と、すべてを一斉に反映した場合の誤り数を分けて記録します。

```sh
node benchmarks/unified/route.mjs > run/route.json
node benchmarks/unified/hand.mjs > run/hand.jsonl
```

## SDKを検証する

```sh
npm run build:unified
node --test --test-concurrency=1 tests/*.test.js
```

配布ファイルは [SHA256SUMS](../../SHA256SUMS) と照合します。通常のビルドは同梱の `unified/engine.bin` を使います。推論処理を変更するときはesbuild 0.28.2とNode.js 24.24.0を使い、`node sdk/compile-unified.mjs` で再生成し、検証値も更新します。`node sdk/compile-unified.mjs --check` で一致を検証できます。
