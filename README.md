# Book Insight

書籍を検索して「積読」「読了」を記録する、個人開発の読書記録アプリです。Webアプリの基礎を学びながら、バックエンド・データベース・データ活用まで段階的に作ることを目指しています。

> 開発中です。画面はExpress APIを通じて本を記録し、ローカルのPostgreSQLに保存します。以前のサーバーメモリと `localStorage` の記録は移行・読み込みしません。

## 現在できること

- 登録ウィンドウ内の手入力は検索とは別画面に切り替わり、「検索に戻る」で戻れます。手入力中は検索欄・検索結果・検索中表示を出しません。
- 本の詳細にはメモ入力欄を常設し、読了した本は1〜5の評価スライダーも直接操作できます。メモ・評価・読了時期は入力が0.5秒止まると自動保存し、保存状態を表示します。保存中も続けて入力でき、変更は順番に送信します。未保存の間はタブ・詳細・情報編集・追加の切替を抑止し、失敗したら入力を保持して「再試行」できます。ブラウザの離脱警告は補助であり、特にモバイルではタブ終了時に必ず表示されるとは限りません。「保存済み」を確認してから終了してください。
- 読了時期は「読了日：2026年12月8日」「読了年：2026年」「読了時期：不明」の形で表示し、変更欄は必要なときに開けます。年月日の入力部品を押すと端末の日時選択を使えます。本の情報編集と削除は三点の操作メニューにまとめています。情報編集と新規登録は明示的に保存し、削除、積読から読了への変更、読了としての新規追加は確認ダイアログで承認してから実行します。

- 最初に本の一覧を表示します。右上の「＋ 追加」から登録用ウィンドウを開き、検索または手入力で追加できます。開き直すと検索タイトル・著者・検索結果をリセットし、手入力の内容は保持され、登録成功後はウィンドウを閉じて一覧を表示します。保存待ちの間は入力・状態切替・閉じる操作を抑止し、登録失敗時にはそのウィンドウ内にエラーを表示して入力を保持します。
- 国立国会図書館サーチの OpenSearch APIで本を検索できます。検索時の著者は任意で、入力した場合は著者名も検索条件に使います。候補には書影・著者・出版社を表示し、積読なら候補から直接追加、読了なら評価・読了時期を入力して追加できます。見つからない本は手入力できます。検索中はスピナーと状態を表示し、NDL由来の著者名は末尾の生没年と姓・名のコンマを整えます。
- 検索候補にISBNがあれば、Open Libraryの書影を表示します。画像が読めなければ、画像URLのISBNでExpress経由のGoogle Books補完を試します（APIキー設定が必要）。同じISBNの書影とGoogle Booksへの出典リンクを表示し、補完も失敗した場合は「書影なし」にします。保存済みのOpen LibraryのURLも対象で、DBへの自動書き戻しは行いません。候補の出版社は版の選び分け用に表示し、記録には保存しません。
- 本を積読または読了として登録し、一覧表示、タイトル・著者の編集、削除ができます。一覧は左の「読了」を初期表示とし、右の「積読」に切り替えられます。積読は登録が新しい順、読了は読了時期が新しい順（時期不明は最後）に並びます。登録・読了変更後は該当する一覧に切り替わり、本を押すと評価・読了時期・メモと操作ボタンが開きます。
- 積読・読了のどちらにも任意のメモを記録・編集でき、読了への変更時にも引き継ぎます。読了した本には1〜5の評価と読了時期（年月日・年のみ・不明）を記録・編集できます。
- 画面からExpress APIを呼び、`POST /api/books` で登録、`GET /api/books` で一覧取得、`PATCH /api/books/:id` で更新、`DELETE /api/books/:id` で削除できます。登録後は一覧を再取得してサーバーの記録と同期します。通信失敗時はエラーを表示し、登録後の一覧取得だけが失敗した場合は再読み込みを案内します。
- 本の記録はPostgreSQLに保存し、APIサーバーを再起動しても残ります。

## 技術構成

| 領域 | 現在使用している技術 |
| --- | --- |
| 画面 | React、JavaScript/JSX、Vite、CSS |
| 書籍検索・書影 | 国立国会図書館サーチ OpenSearch API、Open Library Covers、Google Books API（補完・要キー） |
| API | Node.js、Express、pg |
| テスト | Vitest、React Testing Library、jsdom、PostgreSQLを使うHTTP APIテスト |
| 保存 | PostgreSQL（ローカルではDockerで起動） |

現状のデータの流れは次のとおりです。

```text
ブラウザ（React） ──検索──> 国立国会図書館サーチ
       │                         └─ ISBNからOpen Libraryの書影URLを生成
       ├──画像の失敗時──> Express（GET /api/book-covers/:isbn） ──> Google Books
       └──記録の操作──> Express API（POST・GET・PATCH・DELETE /api/books） <──> PostgreSQL
```

PostgreSQL用のテーブル定義は `db/schema.sql` に、制約の確認用SQLは `db/schema.test.sql` にあります。APIはDBへ接続済みです。分析・推薦、他メディアへの拡張は未実装です。

Google Booksの設定とコードを読む順番は [書影補完APIの読み方](docs/COVER_API.md) を参照してください。`GOOGLE_BOOKS_API_KEY` は `.env.local` に追加し、Expressを再起動します。ブラウザへ公開する `VITE_` 付きの変数にはしません。未設定でも従来の機能は使えます。2026-12-09にキー設定後の実通信を行い、3冊でISBNの一致と書影画像の実取得を確認しました。蔵書全体の取得率とiPhoneでの補完表示は未確認です。

## ローカルで動かす

Node.js、npm、Docker Desktopが必要です。リポジトリのルートで依存関係をインストールします。

```bash
npm ci
```

初回はPostgreSQLコンテナとテスト用DBを作り、両方にテーブルを作成します。`YOUR_LOCAL_PASSWORD`は自分のローカル用パスワードに置き換えてください。以下はWindowsの`cmd`で、リポジトリのルートから実行する例です。

```cmd
docker run --name book-insight-postgres -e POSTGRES_PASSWORD=YOUR_LOCAL_PASSWORD -e POSTGRES_DB=book_insight -p 127.0.0.1:5432:5432 -v book-insight-pgdata:/var/lib/postgresql/data -d postgres:17
docker exec book-insight-postgres createdb -U postgres book_insight_test
docker exec -i book-insight-postgres psql -U postgres -d book_insight -v ON_ERROR_STOP=1 < db\schema.sql
docker exec -i book-insight-postgres psql -U postgres -d book_insight_test -v ON_ERROR_STOP=1 < db\schema.sql
```

2回目以降、コンテナが停止していれば `docker start book-insight-postgres` で再開します。`.env.example` を `.env.local` にコピーして `YOUR_PASSWORD` を同じパスワードに変更してください。`.env.local` はGitの管理対象外です。DBの構造を変える場合、このSQLをそのまま再実行せず、変更用のSQLを別途用意します。

2つのターミナルで、それぞれAPIサーバーとViteを起動します。

```bash
npm run dev:server
```

```bash
npm run dev
```

Viteが表示するURL（通常は `http://localhost:5173/`）で画面を開きます。開発中の `/api` リクエストはViteから通常 `http://localhost:3001` のAPIサーバーへ転送されます。`POST /api/books` はJSONの `title` と `author` が必須で、`status` は省略すると積読です。任意の `coverUrl` はHTTP(S)のURLまたは `null` を受け付けます。`memo` は積読・読了のどちらにも指定でき、省略時は空文字列です。読了の場合は `rating`（1〜5、省略時3）と `readDate`（年月日・年のみ・`null`）も指定できます。成功時は `201` と作成した本、入力不正や壊れたJSONには `400` を返します。`GET /api/books` は登録順の一覧を `200` で返し、未登録なら空の配列を返します。

`PATCH /api/books/:id` は変更したい項目だけをJSONで指定します。タイトル・著者・書影URL・メモの修正、積読から読了への変更、読了時の評価・読了時期の修正に対応します。成功時は更新後の本を `200` で返し、不正な値は `400`、対象がなければ `404` です。読了から積読へは戻せません。`DELETE /api/books/:id` は指定した本を削除し、成功時は本文なしの `204`、IDが不正なら `400`、対象がなければ `404` を返します。

読了として登録するJSONの例です。年のみは `{ "precision": "year", "value": "2020" }`、年月日は `precision` を `day`、`value` を `YYYY-MM-DD` にします。不明なら `readDate` は `null` です。積読には `rating` と `readDate` を指定しませんが、`memo` は指定できます。

```json
{
  "title": "雪国",
  "author": "川端康成",
  "status": "read",
  "rating": 5,
  "readDate": { "precision": "year", "value": "2020" },
  "memo": "また読みたい",
  "coverUrl": null
}
```

## テストと確認

```bash
npm test -- --run
npm run lint
npm run build
```

画面のテストは外部検索APIと書籍APIの応答をモックします。APIのテストは `book_insight_test` の本を各テストの前に消してから、実際のHTTPリクエストでCRUD、入力エラー、サーバー再起動後の保存を確認します。テスト用DBには残したい記録を入れないでください。

## PRでの開発と確認

GitHub Actionsの `CI / Checks` で、全ブランチへのpushとmain向けのPRの作成・更新時に、Node.js 24と使い捨てのPostgreSQL 17を使ってチェックします。依存関係を `npm ci` でインストールし、Lint、テスト用スキーマ作成、SQL制約テスト、画面・APIテスト、ビルドを実行します。PRのChecksタブやActionsタブで結果を確認できます。

ローカルのCodexに実装を任せる場合は、AGENTS.mdの手順として、変更をコミットした後に次のコマンドを実行します。

```bash
npm run verify:pr
```

このコマンドはorigin/mainを取得し、現在のブランチをoriginへpushします。その後、GitHub Actionsの対象コミットのCIと、手元の `npm run review:agy` を並行して待ちます。同じコードを検証するため、開始前の変更はコミットしておきます。確認中にHEADや作業ファイルが変わった場合は、再確認が必要な状態として終了します。現在の公開リポジトリのCI情報をGitHub APIから取得し、15秒ごとに最大15分待ちます。

結果を受け取った実装担当のCodexが指摘を検証し、依頼範囲内の不具合を修正・テスト・コミットして、再び `npm run verify:pr` を実行します。CLIの終了コードはCIとレビューの実行成否を表します。レビュー本文の指摘も読み、妥当な指摘が解消したことを確認します。mainへの取り込みはユーザーが判断します。

開発は作業ブランチで実装し、PRでCI結果と差分を確認してからmainに取り込む流れを基本にします。Antigravity CLIの `agy` が使えるPCでは、リポジトリのルートで次を実行すると、AGENTS.mdに記載した手順でレビューを依頼できます。

```bash
git fetch origin
npm run review:agy
```

`--print` で1回のレビュー結果をターミナルに表示し、`--mode plan --sandbox` を指定して依頼します。レビュー用のnpmコマンドには、ユーザーの合意に基づいて `--dangerously-skip-permissions` を組み込んでいます。この指定は、その実行中のファイル閲覧・編集・コマンド実行を含む全ツールの許可確認を自動承認します。対象は `origin/main` からのコミット済みの差分、コミット前の変更、Gitの無視対象を除く未追跡ファイルです。関連する要件とテストも読み、重要度・根拠の行・発生条件・影響・修正案を報告するよう指定しています。

結果について同じ会話で続けて質問する場合は、`npm run review:agy:interactive` で対話的にレビューを開始できます。

起動役は、手元のCLIを使えるローカルのCodex等の実装担当です。単独のレビューにも同じnpmコマンドを使えます。初回は手元のCLIで実行できることを確認してください。PRへの自動投稿は今後の検討事項です。

## 見た目を手動で調整する

`src/index.css` の先頭に色・フォント・角丸・幅をCSS変数でまとめています。`--radius-button` はボタンの丸み、`--radius-input` は入力欄の丸み、`--font-body` と `--font-size-base` は基本の文字、`--color-accent` は強調色、`--content-width` は内容の最大幅です。`--control-padding` で入力欄の内側、`--section-gap` でセクション間の余白を調整できます。

`npm run dev` の起動中は、CSSを保存するとブラウザに変更が反映されます。個別の配置は `src/App.css` の `.app-header`（上部の見出しと追加ボタン）、`.registration-dialog`（追加ウィンドウ）、`.book-form`（検索）、`.manual-entry`（手入力）、`.book-list`（一覧）を調整します。

## 今後の方向

直近は既存Webアプリを同じWi-FiのiPhoneのSafariから使える状態にし、操作を妨げる問題の修正、登録処理の理解、保存とバックアップ・復元の確認、文書整理の順で書籍版v1を一区切りにします。利用中はPCと必要なサーバーの起動が必要です。検索はNDLを継続し、見つからなければ著者を追加、それでも見つからなければ手入力を使います。検索APIの切替・速度調査、Expo、他メディア、分析・推薦、ログイン、クラウド公開は今回は保留します。画面とExpressの役割分担は維持し、具体的な順序と完了条件は [ROADMAP.md](ROADMAP.md) の「直近の実行計画」を参照します。iPhoneで画面を開けたことは本人が確認済みですが、登録・保存を含む一通りの実機動作は未確認です。

### 友人からのフィードバックと公開方針

書籍版の基本機能とDB保存が安定した後、ローカルで動く一人用アプリを友人に見たり触ったりしてもらい、使い勝手や欲しい画面・機能について意見を聞きます。友人自身の記録を保存できるようにすることや、インターネット公開は前提としません。

ホスティング候補は、Reactのビルド成果物とExpressをRenderで配信し、PostgreSQLをNeonで運用する構成です。これは確定構成ではなく、導入時に無料枠・休止と復帰・ストレージ上限・データ保持・バックアップ・費用を公式情報で再確認します。フロントエンドとバックエンドはコード上の責務を分離したまま、同一ホストで配信する案も検討します。GitHub PagesやAWSの採用は必須ではありません。

将来、友人の個別の読書記録をクラウドへ保存する場合は、先に認証・利用者ごとのデータ分離・アクセス制御を設計します。現時点で公開や認証を実装する予定はありません。

詳しい要件は [REQUIREMENTS.md](REQUIREMENTS.md)、開発順序と学習方針は [ROADMAP.md](ROADMAP.md) にまとめています。
