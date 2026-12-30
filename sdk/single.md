# Kana Power Context　1文字認識

漢字・かな1文字を端末内で読み、最大5候補を返します。画像モデルは886,795バイト。WebAssembly SIMD対応のブラウザを使ってください。

ZIPを展開し、親ディレクトリで `python -m http.server 8000 --bind 127.0.0.1` を実行して[見本](http://127.0.0.1:8000/kana-single/example.html)を開きます。

```js
import { recognize } from './kana-single/kana.js';
const { text, candidates } = await recognize(file, { rough: true });
```

`file` は画像のFile、Blob、Canvas、ImageDataなど。走り書きには `rough: true`、白文字には `invert: true` を指定します。再配布時は LICENSE.txt と NOTICE.txt を同梱してください。

[開発ガイド](https://tsuyoshi-otake.github.io/kana-power-context/developer.html)
