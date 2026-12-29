# 手書きかなの見本

[1文字認識の実筆12字](https://tsuyoshi-otake.github.io/kana-power-context/#handwriting) と [買い物メモ](https://tsuyoshi-otake.github.io/kana-power-context/a4.html#memo) の原画像です。デモで表示した字は「原画像を保存」からも取得できます。

[Omniglot](https://github.com/brendenlake/omniglot) の [images_background.zip](https://github.com/brendenlake/omniglot/blob/master/python/images_background.zip) から、ひらがなとカタカナのPNGを元の名前・内容のまま取り出しました。各画像は105 × 105ピクセルです。© 2015 Brenden Lake · [MIT License](LICENSE.txt)

- [1文字認識](../handwriting.js) は原画像から写真と同じ手順で画素を取り出し、表示用の正解ラベルを認識器に渡しません。
- [買い物メモ](../../ocr/ink-memo.js) は26枚を並べた合成原稿です。1文字の見本と「タ」「キ」の2枚が共通です。1人が続けて書いたときの字間や筆のつながりは再現していません。
- 見本は字形や認識結果を見て選びました。筆記速度は不明です。Omniglotをモデルの学習や調整にも使っているため、これらの例から初見の走り書きの正解率を推定することはできません。

元ZIPのSHA-256は `ad41ab679c8b5d90b271ef46be6987cc81211774a695c29dcc5367b2b26ee640` です。文字とフォルダーの対応は [評価用の変換処理](../../src/check_tomoe.py) と同じです。

| 画像 | 文字 | ZIP内のフォルダー |
|---|---|---|
| [0488_12.png](0488_12.png) | あ | `images_background/Japanese_(hiragana)/character01` |
| [0489_19.png](0489_19.png) | い | `images_background/Japanese_(hiragana)/character02` |
| [0493_11.png](0493_11.png) | か | `images_background/Japanese_(hiragana)/character06` |
| [0493_13.png](0493_13.png) | か | `images_background/Japanese_(hiragana)/character06` |
| [0502_02.png](0502_02.png) | そ | `images_background/Japanese_(hiragana)/character15` |
| [0507_02.png](0507_02.png) | と | `images_background/Japanese_(hiragana)/character20` |
| [0507_09.png](0507_09.png) | と | `images_background/Japanese_(hiragana)/character20` |
| [0507_20.png](0507_20.png) | と | `images_background/Japanese_(hiragana)/character20` |
| [0510_07.png](0510_07.png) | ぬ | `images_background/Japanese_(hiragana)/character23` |
| [0512_01.png](0512_01.png) | の | `images_background/Japanese_(hiragana)/character25` |
| [0519_08.png](0519_08.png) | み | `images_background/Japanese_(hiragana)/character32` |
| [0520_19.png](0520_19.png) | む | `images_background/Japanese_(hiragana)/character33` |
| [0522_03.png](0522_03.png) | も | `images_background/Japanese_(hiragana)/character35` |
| [0524_02.png](0524_02.png) | ゆ | `images_background/Japanese_(hiragana)/character37` |
| [0531_20.png](0531_20.png) | わ | `images_background/Japanese_(hiragana)/character44` |
| [0535_08.png](0535_08.png) | ん | `images_background/Japanese_(hiragana)/character48` |
| [0602_03.png](0602_03.png) | キ | `images_background/Japanese_(katakana)/character07` |
| [0606_19.png](0606_19.png) | シ | `images_background/Japanese_(katakana)/character11` |
| [0607_14.png](0607_14.png) | ス | `images_background/Japanese_(katakana)/character12` |
| [0610_12.png](0610_12.png) | タ | `images_background/Japanese_(katakana)/character15` |
| [0611_07.png](0611_07.png) | チ | `images_background/Japanese_(katakana)/character16` |
| [0612_01.png](0612_01.png) | ツ | `images_background/Japanese_(katakana)/character17` |
| [0614_11.png](0614_11.png) | ト | `images_background/Japanese_(katakana)/character19` |
| [0614_14.png](0614_14.png) | ト | `images_background/Japanese_(katakana)/character19` |
| [0620_19.png](0620_19.png) | ハ | `images_background/Japanese_(katakana)/character25` |
| [0622_07.png](0622_07.png) | フ | `images_background/Japanese_(katakana)/character27` |
| [0625_16.png](0625_16.png) | マ | `images_background/Japanese_(katakana)/character30` |
| [0627_10.png](0627_10.png) | ム | `images_background/Japanese_(katakana)/character32` |
| [0628_05.png](0628_05.png) | メ | `images_background/Japanese_(katakana)/character33` |
| [0629_06.png](0629_06.png) | モ | `images_background/Japanese_(katakana)/character34` |
| [0629_08.png](0629_08.png) | モ | `images_background/Japanese_(katakana)/character34` |
| [0630_05.png](0630_05.png) | ヤ | `images_background/Japanese_(katakana)/character35` |
| [0636_17.png](0636_17.png) | レ | `images_background/Japanese_(katakana)/character41` |
| [0636_19.png](0636_19.png) | レ | `images_background/Japanese_(katakana)/character41` |
| [0642_05.png](0642_05.png) | ン | `images_background/Japanese_(katakana)/character47` |
| [0642_16.png](0642_16.png) | ン | `images_background/Japanese_(katakana)/character47` |

## 出典

Lake, B. M., Salakhutdinov, R., & Tenenbaum, J. B. (2015). Human-level concept learning through probabilistic program induction. *Science*, 350(6266), 1332–1338.
