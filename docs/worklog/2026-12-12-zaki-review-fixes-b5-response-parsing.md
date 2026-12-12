# API の応答の確認を zod にそろえる（B の PR3：B5）

日付：2026-12-12　担当：ざき（Claude）　ブランチ：suzaki　PR：#69

## やったこと

画面が API の応答を確かめる所の、手書きの型ガードと `as` を、zod のスキーマ（`z.object` と `safeParse`）にそろえた。受け入れ方（どれを通し、どれを捨て、何を既定の値にするか）は変えていない。

- `src/lib/responseSchemas.ts`（新規。画面と管理画面の両方が読む）：
  - `validItemsIn(data, key, スキーマ)`：応答の `data[key]` が配列なら、形の合う要素だけを返す（合わない要素は1件ずつ捨てる）。配列でなければ `null`。呼ぶ側が `[]` にするか Error にするかを決める（今と同じ）。
  - `anyNumber`：型が number なら通す（下の「同じ確認のまま残した所」）。
  - `Accepts<T, From>`：Worker が返す型が、画面の受け取る型に代入できないと型エラーになる型。
- `src/lib/submissionApi.ts`：`parsePublic`・`parseListed`・`list`・`COSTS`・`STATUSES` を外し、`publicSchema`・`listedSchema`・`voteResultSchema` にした。`as SubmissionStatus`・`as SubmissionCost`・`as SpotCategory`・`data!` は無くなった。`costSchema`（`validation.ts`）と `isInSubmissionBounds`（`submissionRules.ts`）を使う。
- `src/lib/userApi.ts`：`parseReview` と `fetchOwnReviews` の手書きの確認を `reviewSchema`・`ownReviewSchema` にした。`Review`・`OwnReview` は手書きの interface をやめ、スキーマからの `z.infer` にした（export の名前は同じ）。`request()` と `stringArray()` は変えていない。
- `src/lib/authClient.ts`：`parseProviders`・セッション・`startSignIn` の応答の確認を `providersSchema`・`sessionSchema`・`signInSchema` にした。`AuthState` などの export、`hasSignInHint` など通信以外は変えていない。
- `src/admin/ReviewModeration.tsx`：`parseReviews` を `adminReviewSchema` にした。手書きの `AdminReview` を外し、`z.infer` にした。`status` は今と同じく確かめない（`'hidden'` 以外は公開中と表示）。
- `src/admin/SubmissionModeration.tsx`：`parseSubmissions` を `adminSubmissionSchema` にした。手書きの `AdminSubmission` を外し、`z.infer` にした。`category` は知らない文字列でも通し、`cost`・`publishedBy` は確かめない（今と同じ）。
- 型の二重定義：管理画面の2つの型は `Accepts<z.infer<…>, Worker の型>` にした。`worker/userContent.ts` の `AdminReview`、`worker/submissions.ts` の `AdminSubmission` が画面の型に代入できなくなると、`npm run typecheck` が失敗する（`import type` なので束には入らない）。
- `tests/api-parsing.test.ts`（新規、113件）：計画の「いまの手書きの確認が受け入れているもの」の各行について、通す例と、捨てる／既定の値にする例を固定した。完了条件 3-6（管理画面が、知らない `category` の投稿を捨てずに表示し、`cost` が無い投稿を「料金：未確認」で表示する）もここにある。

## 同じ確認のまま残した所（zod の普通の書き方にすると、判定が変わる）

どれもサーバーが返さない形だが、手書きの確認が通していたもの。受け入れ方を変えないために `z.custom` で同じ確認にしてある。

- 投稿の `category`（`submissionApi.ts`）：手書きは `in categories` で、`toString` などオブジェクトが元から持つ名前も通す。`categorySchema`（`z.enum`）にすると断るようになる。計画は `categorySchema` の再利用としていたが、使っていない。
- 管理画面の投稿の `status`：手書きは `in STATUS_LABELS` で、文字列にすると合う値（配列の `["hidden"]` など）も通す。
- 数値（`confirms`・`reports`・`wrongs`、管理画面の `lat`・`lon`）：手書きは `typeof` で、`1e999`（Infinity）も通す。`z.number()` は有限の値だけなので、`anyNumber` にした。公開側の `lat`・`lon` は、範囲の確認が有限でない値を断るので `z.number()` で同じ結果になる。
- 管理画面の `status`（口コミ）・`cost`・`publishedBy`：確かめないので `z.unknown().optional()`（`.optional()` が無いと、zod はキーが無い要素を捨てる。手書きは捨てない）。
- 管理画面の料金の表示：`cost` の型が unknown になったので、ラベルを `String(item.cost)` で引く（結果は同じ）。

`tests/api-parsing.test.ts` の最後の describe（「手書きの確認の細かい癖」）が、上の3つを固定している。直すなら別の PR で、その describe ごと書き換える。

## 挙動が変わった点

- 管理画面のページが読む JS が、zod の分だけ増える（計画の「挙動が変わる点 4」）。下の「束の大きさ」。
- 応答の受け入れ方・画面の文言・保存される値は変えていない。`worker/` に差分は無い。

## 束の大きさ（`npm run build` のあとの `dist/`。gzip は圧縮の強さ9）

| ファイル        | 変更前    | gzip    | 変更後    | gzip    |
| --------------- | --------- | ------- | --------- | ------- |
| `main-*.js`     | 219,173   | 66,012  | 132,297   | 41,423  |
| `global-*.js`   | 221,803   | 69,183  | 308,401   | 93,191  |
| `admin-*.js`    | 24,024    | 7,515   | 23,842    | 7,545   |
| `MapView-*.js`  | 14,764    | 5,603   | 14,764    | 5,600   |
| `maplibre-*.js` | 1,069,001 | 287,139 | 1,069,001 | 287,139 |

| ページ       | 読む JS            | 変更前  | gzip    | 変更後  | gzip    | 増減                    |
| ------------ | ------------------ | ------- | ------- | ------- | ------- | ----------------------- |
| `index.html` | `main` + `global`  | 440,976 | 135,195 | 440,698 | 134,614 | −278（gzip −581）       |
| `admin.html` | `admin` + `global` | 245,827 | 76,698  | 332,243 | 100,736 | +86,416（gzip +24,038） |

- メインのページは増えていない（完了条件 3-8 の「5,000 バイト未満」を満たす）。`main` から両方のページが読む `global` へ移ったのは zod 本体だけで、`validation.ts` は `main` に残っている。変更前の数値は、レビュー役とテスト役がそれぞれ 23f199f をビルドし直して得た値に合わせた（最初に書いた main 219,132 は誤り）。
- 管理画面のページは 86,416 バイト（gzip 24,038）増えた。計画の見積もり（圧縮前で数十KB）より大きい。
- `main`・`global`・`admin` のファイル名（ハッシュ）が変わる。maplibre の束は変わらない。

## 検証結果

- 変更前のコードで通ることを確かめたテスト：`tests/api-parsing.test.ts` を先に書き、変更前のコード（`23f199f`）で 113件が成功。そのまま commit（`5cf15bc`）してから書き換えた。書き換えたあとも、テストの内容を変えずに 113件が成功。
- 旧・新の比較（一時的なテスト。commit していない）：変更前の `submissionApi.ts`・`userApi.ts`・`authClient.ts` を横に置き、同じ応答を旧・新の両方に通した。項目ごとに約45通りの値（無い・null・真偽値・数値・1e999・文字列・配列・オブジェクト）を入れた計 3,548通りで、結果・投げる Error・ログインの目印が全部一致した。管理画面の2つはこの比較に入れていない（`tests/api-parsing.test.ts` で確かめた）。
- `npm ci`：成功。
- `npm run check`（typecheck・lint・format:check・vitest・build）：成功。vitest は 51ファイル・2,630件が成功。既存のテストに変更は無い。
- E2E（`npx playwright test --reporter=line`、build のあと）：全1,917件のうち 895件が成功、1,022件が skipped、失敗0。
- `npx wrangler deploy --dry-run --outdir <リポジトリの外の一時フォルダ>`：成功（デプロイはしていない）。
- 完了条件の検索（`git grep`）：
  - 3-1 対象の5ファイルの `as Record<string, unknown>`：0件。
  - 3-2 `src/admin/` の `(item as `：0件。
  - 3-3 `src/lib/submissionApi.ts` の `as SubmissionStatus`・`as SubmissionCost`・`as SpotCategory`・`data!`：0件。
  - 3-4 `interface AdminSubmission`・`interface AdminReview`・`interface Review`（対象のファイル）：0件。
- `package.json`・`package-lock.json`・`worker/`・旧構成・`data/`・`eslint.config.js`：差分なし。
- ライセンス表記：zod 4.6.7 は `THIRD_PARTY_NOTICES.md` と `public/THIRD_PARTY_NOTICES.txt` に記載済み。変更なし。

## 計画から外れた点

- `src/lib/responseSchemas.ts` を足した（計画の表に無い）。一覧の読み方と数値の確認が、画面の2ファイルと管理画面の2ファイルで同じになるため、1か所に置いた。
- `categorySchema` を再利用していない（上の「同じ確認のまま残した所」）。
- `Review` の型は Worker の `PublicReview` の `import type` ではなく、スキーマからの `z.infer` にした（計画はどちらでもよいとしている）。Worker の型との食い違いを型検査で見つける仕組みは、管理画面の2つにだけ入れた。

## 残り作業

- ~~push と PR の作成~~：PR #69 として 2026-12-12 に main へマージ（E2E は1回目に無関係の `notices-extra.spec.ts:133` が1件落ち、手元で15回成功を確かめて再実行で成功）。
- ~~本番反映~~：2026-12-12、main（fb5f3e7）を `npx wrangler deploy`（Version ID 6b251d9d-a55e-49c6-84f9-69b42c22e475、マイグレーションの追加なし）。`npm run check:live` は OK 18件・WARN 0件・FAIL 0件。`/api/spots`・`/api/submissions`・`/api/reviews?spotId=noritake-garden` は 200、ログインなしの `/api/favorites`・`/api/admin/spots` は 401。
- 判断待ち：上の「同じ確認のまま残した所」の3つ（`toString` などの `category`、配列の `status`、有限でない数値）を、普通のスキーマ（`categorySchema`・`z.enum`・`z.number()`）にして断るようにするか。断るほうが安全だが、受け入れ方が変わるので今回は変えていない。
- 管理画面のページの増加（gzip で約24KB）を減らすか。減らすなら、管理画面の2ファイルを手書きに戻して型だけ `import type` にする（計画の「要確認 3」の代わりの案）。
