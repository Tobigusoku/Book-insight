# 書影補完APIの読み方と設定

## 今回変えたこと

本を探す処理はNDLのまま。Open Libraryの書影を読み込めなかった場合だけ、Google Booksに同じISBNの書影を問い合わせる。

```text
React: Open Libraryの画像でonErrorが発生
  -> 保存済みの画像URLからISBNを取り出す
  -> GET /api/book-covers/9784103549512
Express
  -> APIキーを環境変数から読む
  -> GET https://www.googleapis.com/books/v1/volumes
       ?q=isbn:9784103549512&maxResults=5&fields=...&key=...
Google Books
  -> JSONで候補を返す
Express
  -> 同じISBNで、書影URLのある候補を確認する
  -> { coverUrl, infoUrl } だけをReactへ返す
React
  -> 書影とGoogle Booksへの出典リンクを表示する
```

Googleへ送るのはISBNとAPIの設定だけ。メモ・評価・読書履歴は送らない。ブラウザにはAPIキーを送らない。

Google由来の書影には、各本の右端に公式の「Powered by Google」ロゴを表示する。ロゴ自体をその本のGoogle Books情報ページへのリンクにし、追加の文字表示は置かない。書影の近くで出典とリンクを維持し、ページの最下部へまとめて隠すことはしない。

ロゴの元画像は62×30px。拡大せず、そのサイズで表示する。

## 読む順番

1. [server/bookCover.js](../server/bookCover.js): まずここ。自分のAPIで要求を受け、Googleへ要求し、返答を小さなJSONにして返す一往復がある。
2. [src/bookCoverApi.js](../src/bookCoverApi.js): ブラウザから自分のAPIへ要求する側。URLからのISBN抽出と、同じISBNへの同時通信をまとめる処理もある。
3. [src/App.jsx](../src/App.jsx): `BookCover` の `onError` -> `resolveMissingCover` -> `googleCovers` の更新 -> 再表示。`CoverAttribution` は出典リンクを表示する。
4. [server/bookCover.test.js](../server/bookCover.test.js)、[src/bookCoverApi.test.js](../src/bookCoverApi.test.js)、[src/App.test.jsx](../src/App.test.jsx): Googleの応答をモックし、失敗・ISBN不一致・画面切替などを確認する。

`server/app.js` の `app.use('/api/book-covers', createBookCoverRouter())` で新しい処理をExpressに登録している。`Router` はURLごとの処理を別ファイルにまとめるためのExpressの仕組み。ルーター内の `/:isbn` と合わせて `/api/book-covers/:isbn` になる。

## Googleへの要求を読む

- `new URL(...)`: 通信先を作る。利用者から任意の通信先URLは受け取らない。
- `url.searchParams.set('q', 'isbn:...')`: Googleの仕様に沿ってISBN検索を指定する。NDLで使う `title` パラメータとは異なる。
- `maxResults=5`: Googleから受け取る候補の上限。検索画面のNDLの取得上限とは別。
- `fields`: 必要なID・ISBN・書影情報だけを返してもらう指定。
- `key`: Expressだけで付けるAPIキー。要求元のGoogleプロジェクトを識別する。
- `fetchImpl(url, ...)`: 実際には `fetch`。テストではGoogleへ本当の通信をしないよう、偽物の関数を渡せる名前にしている。
- `AbortSignal.timeout(5000)`: Googleとの通信を最大5秒で中断する。

## 返答を読む

Googleからの返答の例（説明用。実在の取得結果ではない）:

```json
{
  "items": [{
    "id": "example-volume-id",
    "volumeInfo": {
      "industryIdentifiers": [{ "type": "ISBN_13", "identifier": "9784103549512" }],
      "imageLinks": { "thumbnail": "https://books.google.com/books/content?id=example-volume-id" }
    }
  }]
}
```

先頭の候補だから採用するのではなく、`industryIdentifiers` のISBNが要求と一致するかを確認する。使う画像は `imageLinks.thumbnail`、なければ `smallThumbnail`。画像URLの通信方式とGoogleのホストも確認する。

画像本体をExpressがダウンロードするのではなく、URLをReactへ返し、ブラウザの `img` が画像を取得する。本の情報ページへのリンクは返答の `id` から組み立てる。Googleの返答全体やキーは画面へ返さない。

| 自分のAPIの応答 | 意味 | 画面の動作 |
| --- | --- | --- |
| 200 + 書影URL | 同じISBNの書影候補あり | 書影と出典リンクを表示 |
| 200 + `null` | 同じISBNの書影候補なし | 書影なし |
| 400 | ISBNの形式が不正 | 書影なし |
| 503 | APIキーが未設定 | 書影なし。検索・登録は継続 |
| 502 | Google側の失敗・上限・通信切断・タイムアウトなど | 書影なし。検索・登録は継続 |

## APIキーの設定

キー未取得の場合、Google側での準備が必要。Codexはアカウントの作成・課金の有効化は行っていない。

1. Google Cloud Consoleで利用するプロジェクトを選ぶか、作成する。
2. APIライブラリでBooks APIを有効にし、「認証情報」でAPIキーを作る。APIの制限はBooks APIに限定する。今回はExpressから使うため、ブラウザのHTTPリファラー制限をそのまま設定すると通信が拒否される場合がある。
3. 既存の `.env.local` に次の1行を追加する。DBの設定行は残す。キーはチャット・ソースコード・`VITE_` 付きの変数に書かない。

```dotenv
GOOGLE_BOOKS_API_KEY=取得したAPIキー
```

4. Expressを再起動し、ブラウザも再読み込みする。`.env.local` の変更だけでは、起動済みのプロセスや画面内の補完結果は更新されない。

```bash
npm run dev:server
```

キーの値を含まない確認用URLの例:

```text
http://localhost:5173/api/book-covers/9784103549512
```

キー・API有効化・利用上限などに問題があれば502になる。Google Cloud Console側も確認する。請求・課金契約を求める画面が出た場合は、そのまま進めず確認する。

## 今回の範囲と制限

- DBの列や登録APIは変更しない。保存する書影URLは従来どおりOpen LibraryのURL。そこにあるISBNを補完に利用するため、既存記録も対象にできる。
- Googleの書影URLと本のページURLは画面内だけに保持する。DBへ勝手に書き戻さない。再読み込み後、元の画像が失敗すれば再度補完する。
- ISBNのない手入力や、ISBNを取り出せないURLは対象外。タイトルだけの推測検索で別版の画像を付けない。ISBN-10とISBN-13の相互変換も今回は行わない。
- 同じ画面内では補完結果（失敗を含む）を保持し、同じISBNへの同時要求はまとめる。失敗後の再試行はブラウザ再読み込みで行う。サーバー側の長期キャッシュ・自動再試行は未導入。
- タブを戻した場合も保持している補完結果を使い、Open Libraryから読み直さない。Googleの画像自体が失敗した場合は出典ロゴも消し、書影なしの状態を画面内で保持する。
- Googleにも書影がない、または画像URLの読み込み自体が失敗する場合は書影なし。全書籍の表示や実際の取得率改善は保証しない。
- キャッシュは未解決の改善点。2026-12-09の1冊での実測では、Googleの書影画像は `Cache-Control: private, max-age=86400` を返し、APIのJSONには `Cache-Control`・`Expires` がなかった。画像のブラウザキャッシュと、画像URLを探すAPIの再問い合わせは別。Google APIs利用規約はキャッシュヘッダーで許可された期間を超えるキャッシュや無許諾の恒久コピーを制限しており、ヘッダーがないことを無期限保存の許可とは扱わない。DB・localStorageへの永続保存やサーバー側キャッシュは、対象データの保存条件と期限を確認してから設計する。
- 2026-12-09に本人がキーを設定した。Vite経由の補完APIと画像URLへ実際にアクセスし、『成瀬は天下を取りにいく』（9784103549512）・『何者』（9784101269313）・『十角館の殺人』（9784062758574）のISBN照合と表紙画像の実取得を確認した。3冊の確認であり、蔵書全体の取得率やiPhoneでの補完・出典表示の確認完了を意味しない。

## 公式仕様

- [Google Books: APIの使い方・APIキー](https://developers.google.com/books/docs/v1/using)
- [volumes.list: q・maxResultsなど](https://developers.google.com/books/docs/v1/reference/volumes/list)
- [Volume: industryIdentifiers・imageLinks](https://developers.google.com/books/docs/v1/reference/volumes)
- [Google Booksの出典・リンクのガイドライン](https://developers.google.com/books/branding)
- [Google Books API利用規約](https://developers.google.com/books/terms)
- [Google APIs共通利用規約（Section 5.e: コンテンツの保存・キャッシュ）](https://developers.google.com/terms#section_5_content)
