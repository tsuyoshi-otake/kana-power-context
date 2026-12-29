# Kana Power Context 1文字専用 SDK

1文字の画像から漢字・ひらがな・カタカナの候補を最大5件返します。画像モデルは合計886,795バイトです。JavaScriptで64ビット整数のオーバーフローを使って重みを生成し、WebAssembly SIMDで畳み込みを実行します。画像は外部に送信しません。

## 使い方

1. `kana-single/` をそのままHTTPSかlocalhostで配信します。手元で試す場合は展開先で `python -m http.server 8000 --bind 127.0.0.1` を実行します。
2. [実行例](http://127.0.0.1:8000/kana-single/example.html) を開きます。漢字やかな1文字だけを少し余白を残して切り抜いてください。

```js
import { recognize } from './kana-single/kana.js';
const result = await recognize(file, { mode: 'single' });
console.log(result.text, result.candidates);
```

`file` には画像のFile、Blob、Canvas、ImageData等を渡せます。走り書きには `rough: true` を指定すると、候補が競る字を最大4回追加で判定します。白文字には `invert: true`、中止には `signal` を指定できます。静的配信で `.kpc` や `.wasm` がブロックされていないか確認してください。

前後の文字を使った補正とA4・帳票には[フル版SDK](https://tsuyoshi-otake.github.io/kana-power-context/developer.html)を使います。精度の測定条件は[README](https://github.com/tsuyoshi-otake/kana-power-context)に掲載しています。再配布時は LICENSE.txt と NOTICE.txt を同梱してください。
