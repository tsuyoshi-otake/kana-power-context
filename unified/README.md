# Kana Power Context　統合版

日本語の手書き原稿、印刷文書、罫線付き帳票を端末内で読み取ります。行の読みと文字の候補を照合し、本文のほか文字枠や表のセルも返します。整数を11〜20乗し、64ビットの整数オーバーフローを利用して重みの一部を復元します。

## 試す

ZIPを展開した親ディレクトリで `python -m http.server 8000 --bind 127.0.0.1` を実行し、[全文OCR](http://127.0.0.1:8000/kana-unified/example.html) を開きます。展開したフォルダーの構成を維持します。見本の買い物メモはOmniglotの実筆の単文字を並べた合成原稿です。

## JavaScript

```js
import { recognize } from './kana-unified/kana.js';

const result = await recognize(file);
console.log(result.engine, result.text);
if (result.kind === 'form') console.log(result.csv, result.checks);
if (result.kind === 'text') console.log(result.lines[0]?.characters[0]);
```

画像のFile・Blob・Canvas・ImageDataを渡せます。写真は長辺2,800px・640万画素まで縮小します。出力のwidthとheightおよび文字枠は縮小後の画像が基準です。手書きは内部で長辺1,600pxまで縮小し、枠の座標を戻します。進捗は `onProgress(done, total)`、中断は AbortController の `signal` で指定します。

| mode | 使い方 |
|---|---|
| auto（既定） | 罫線付きの表、字間の規則性、行の配置から原稿ごとに経路を選びます |
| hand | 手紙やメモをRecheck 9で縦書き・横書き自動判定 |
| text | 横書きの印刷文書や、字間のある手書き。rough、deskew、spacing、threshold で調整 |
| form | 罫線付き帳票。金額の検算とCSV出力。金額やコードは原稿と照合してください |
| single | 切り抜いた1文字。left と right に正しい前後の文字を与えると各4文字まで参照 |

```js
const one = await recognize(crop, { mode: 'single', left: '富士', right: 'に登る' });
console.log(one.text, one.plain, one.candidates);
```

自動判定は1文字を選びません。複数種類が混在する用紙や、短文、整った筆跡では読み方を手動で選んでください。1文字の画像判定には文書用の共通モデルを使います。軽量版の測定値は適用できません。

手書きと横書きの本文では、候補が競った日本語の文字を最大48字まで再判定します。別の読みを提案する場合は文字の `suggestion` と第2候補に入れ、本文は保持します。表には実行しません。再判定を完了できない場合も本文を返し、`reviewFailed: true` を付けます。`review: false` で省略できます。`context: false` は横書きの出力に画像の第1候補を使い、再判定も省きます。Recheck 9の行認識内部では文脈を引き続き使います。

## 配信要件

HTTPSまたはlocalhostで配信してください。Web Worker、WebAssembly SIMD、Web Crypto、DecompressionStreamが必要です。統合版はモデルを共有し、推論コードをgzip圧縮してengine.binに収録しています。起動時にSHA-256を照合して復元します。拡張子bin、kpcのファイルは自動解凍せずそのまま配信します。コンテンツセキュリティポリシーを設定する場合、Worker内でのblob:モジュール読み込みとWebAssembly実行が必要です。実行時のメモリ使用量は配布サイズを上回ります。

再配布時はLICENSE.txt、NOTICE.txtと同梱の辞書、モデル、筆跡の出典・ライセンス表示を保持してください。詳しくはmodels/pen/NOTICE.txtとdata/内の表示を参照してください。
