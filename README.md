# 奥付

書影と奥付を撮ると、端末の中で読み取って Zotero に登録するウェブアプリ。ビルドなしの静的ファイルだけで動く。

## 流れ

1. 書影を撮るか選ぶ。なければ「ない」
2. 奥付を撮るか選ぶ。洋書は標題紙の裏（©やISBNのあるページ）。なければ「ない」
3. 影と傾き、横倒しや逆さを直し、縦書きか横書きかを見分け、文字とバーコードを読む（`js/image.js` `js/reader.js`）
4. 書名、著訳者、発行所、発行年、ISBNなどを決まりごとで拾う（`js/parse.js`）
5. 書名、著者、発行所、年のどれかが怪しいときだけ、ISBNを図書館目録に照らす（`js/catalog.js`）
6. 同じ本がなければ Zotero に登録し、書影を添付する（`js/zotero.js`）

怪しいところが残った本と、同じ本がすでにありそうな本は、登録せずに確認を待つ。

## すぐに登録できないとき

Zotero の本体が起動している必要はない。登録先は Zotero のサーバーで、本体には次に開いて同期したときに現れる。

- 圏外、Zotero の不調、鍵が未設定や無効のときは、本を覚えておき、次に開いたとき、電波が戻ったとき、つなぎ直したときに送り直す。返事だけが途切れた場合も二重には登録しない
- 「未登録の本を手で入れる」から、RIS 形式でコピーするかファイルにできる（`js/ris.js`）。パソコンの Zotero の［ファイル］→［クリップボードからインポート］で入る

## 外に送るもの

- 写真と読み取った文字は、読み取りのためにはどこにも送らない。文字認識は Tesseract、バーコードは ZXing で、どちらも `vendor/` に入っている
- 目録との照合（設定で切れる）では ISBN だけを送る。4 で始まる本は国立国会図書館サーチと openBD、2 で始まる本は BnF、ほかは Open Library
- 登録する書誌と添付する写真は Zotero に送る

Zotero の鍵は、ブラウザの localStorage（`okuzuke.prefs`）に入る。写真と読み取り結果は IndexedDB（`okuzuke`）。

通信できる相手は `index.html` の Content-Security-Policy で上の送り先に限ってある。送り先を足すときはここにも書く。
同じ `mshungo.github.io` に置いたほかのアプリからも localStorage は読める。鍵はこのアプリ専用に作り、端末をなくしたときは Zotero の設定で消す。

## 同梱の部品

tesseract.js / tesseract.js-core / tessdata（Apache-2.0）、zxing-wasm（MIT、中の zxing-cpp は Apache-2.0）、SparkMD5（WTFPL または MIT）。

## 手直しのとき

- 撮影の `accept` に付けた `android/allowCamera` は標準の書き方ではない。Android の Chrome は `image/*` だけだと選択画面にカメラを出さないことがあるため
- 写真の向きは、向きを変えて読み比べ、認識の確かさで決めている（`js/reader.js` の `readPage`）
- `node test/run.mjs` でパーサのテスト。`test/fixtures/` は文字認識の結果を保存したもの
- `vendor/` を差し替えたら `sw.js` の `CACHE` の番号を上げる
- カメラとオフライン動作には https が要る
