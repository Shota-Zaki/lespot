# 画面と Worker で共通の決まりを1か所にまとめる（B の PR1：B1・B2・B4）

日付：2026-12-12　担当：ざき（Claude）　ブランチ：suzaki　PR：#67

## やったこと

- 共有ファイル `src/lib/userContentRules.ts`（新規）：お気に入りの上限 `MAX_FAVORITES`（200）、口コミの文字数 `MAX_REVIEW_LENGTH`（400）、投稿者名の文字数 `MAX_AUTHOR_NAME_LENGTH`（40）、名前が空のときの名前 `FALLBACK_AUTHOR_NAME`（「利用者」）、名前を整える `trimAuthorName()`（前後の空白を除き40文字で切る。空なら空文字）と `storedAuthorName()`（空なら「利用者」）。定数と純粋な関数だけで、zod・React・`window` を読まない。
- B1 スポットの ID：
  - `worker/userContent.ts` の `SPOT_ID` を `z.string().regex(SPOT_ID_PATTERN)` にした（`SPOT_ID_PATTERN` は `src/lib/validation.ts`）。名前と export はそのまま（`worker/userApi.ts` は変えていない）。
  - `src/hooks/useFavorites.ts` の自前の `SPOT_ID` を外し、`SPOT_ID_PATTERN` を使う。
  - `src/admin/Admin.tsx` の `pattern` 属性は変えず、`SPOT_ID_PATTERN` と同じ規則であることをテストで固定した。
- B2 上限と投稿者名：
  - `worker/userContent.ts` の `MAX_FAVORITES`・`MAX_REVIEW_LENGTH` の定義と、`src/lib/userApi.ts` の `MAX_REVIEW_LENGTH` の定義、`useFavorites.ts` の `MAX_LOCAL` を外し、共有ファイルから読む（再 export はしていない）。
  - `worker/userContent.ts`・`worker/submissions.ts` の `user.name.trim().slice(0, 40) || '利用者'` を `storedAuthorName(user.name)` にした。
  - `ReviewSection.tsx`・`SubmitSheet.tsx` の名前の表示を `trimAuthorName()` にした。
- B4 料金ラベル：`src/lib/config.ts` に `submissionCostLabels`（unknown=未確認、free=無料、paid=有料。この順）を足し、`SubmitSheet.tsx` の `COST_LABELS`、`SubmissionDetail.tsx` の `COST_TEXT`、`SubmissionModeration.tsx` の `COST_LABELS` を外した。管理画面の「知らない値は『未確認』」は残した（文言は `submissionCostLabels.unknown`）。`costs`（無料・有料・料金未確認）は変えていない。
- 文書：`docs/CLOUDFLARE.md` の「定数を直す」場所を、共有ファイルと `worker/userContent.ts` に分けて書いた。
- テスト：`tests/user-content-rules.test.ts`（新規、11件、node）と `tests/user-content-rules-ui.test.tsx`（新規、4件、jsdom）。既存のテストは `tests/user-api.test.ts` の `MAX_FAVORITES` の import 行だけ変えた。
- 変えなかったもの：`src/lib/validation.ts`、`src/lib/spotLink.ts`、`src/admin/Admin.tsx`、`package.json`、`package-lock.json`、旧構成（`api/`・`server/`・`server.ts`・`vercel.json`）、`data/`。UUID の形（Worker だけが使う）は PR2、応答の検証（zod）は PR3。「利用者」の残り2か所（`src/lib/submissionApi.ts`、`AccountSheet.tsx`）は意味が違うのでまとめていない。

## 挙動が変わった点

- 先頭が `-` のスポット ID を、`PUT /api/favorites`（`add`・`remove`）・`POST /api/reviews`・`GET /api/reviews?spotId=` が 400（「入力内容が不正です」）で断る。端末のお気に入り（localStorage）に残っていた先頭 `-` の ID は、読み込み時に黙って捨てる（保存先の値は、次に保存するまで書き換えない）。
- 計画の「挙動が変わる点 2」（投稿フォームの名前の表示が trim される）は、実際には変化なし。`SubmitSheet.tsx` は変更前から `auth.user.name.trim()` をしてから `slice(0, 40)` していた（計画の「trim していない」は読み違い）。表示は変更前と同じで、Worker が保存する名前とも同じ。
- これ以外の応答・画面の文言・保存される値は変えていない。`src/` の日本語の文字列リテラルの増減は、料金ラベル3つの移動（同じ文言）とコメントだけ。

## 検証結果

- `npm ci`：成功。
- `npm run check`（typecheck・lint・format:check・vitest・build）：成功。vitest は 46ファイル・2142件が成功。
- `npx playwright test --reporter=line`（build のあと、全件）：892件が成功、1022件がスキップ（画面の幅ごとに対象外のもの）、失敗0件。
- `npx wrangler deploy --dry-run --outdir <リポジトリの外の一時フォルダ>`：成功（デプロイはしていない）。
- `npm run data:validate`：成功（25件）。`npm run spots:check`：成功（158件）。
- 本番 D1 の確認（指揮役が読み取りだけのクエリで実施）：`favorites`・`reviews`・`spots` のどれにも、先頭が `-` の ID は0件。
- 完了条件の検索（`src/` と `worker/`）：
  - `a-z0-9-\]\{1,64\}`：0件。
  - `[a-z0-9][a-z0-9-]{0,63}`：`src/lib/validation.ts` と `src/admin/Admin.tsx`（`pattern` 属性）の2件。
  - `MAX_FAVORITES =`・`MAX_REVIEW_LENGTH =`：それぞれ `src/lib/userContentRules.ts` の1件。`MAX_LOCAL`：0件。
  - `slice(0, 40)`：0件。「利用者」を代わりに入れる `||` は共有ファイルの1件（`|| FALLBACK_AUTHOR_NAME`）。`|| '利用者'` は `AccountSheet.tsx` の1件が残る（自分の名前の表示。計画でまとめない対象）。
  - `unknown: '未確認'`：`src/lib/config.ts` の1件。`COST_TEXT`・`const COST_LABELS`：0件。
- 束の大きさ（`dist/assets/*.js`、バイト。変更前 → 変更後）：`main` 219,258 → 219,132、`global` 221,743 → 221,803、`admin` 24,056 → 24,024、`MapView` 14,764 → 14,764、`maplibre` 1,069,001 → 1,069,001、`maplibre-gl-worker` 518,989 → 518,989。管理画面の束に zod は入っていない。
- NOT_RUN：新しいテストを変更前のコードで実行して落ちることの確認（先頭 `-` を断る4件）。

## 残り作業

- PR #66 が main に入ったら、`git merge origin/main` をしてから push し、PR を作る。
- 次は PR2（Worker の共通処理、UUID の形、ログの追加）、その次に PR3（応答の検証を zod にそろえる）。
- 今回は直していない気づき：`src/admin/Admin.tsx` の `pattern` 属性は、文字クラスの末尾の `-` のためブラウザに無視されている可能性がある（計画の「気づいた点」）。`POST /api/reviews` は存在しないスポットの ID でも形が合えば保存する。

## 本番反映（2026-12-12）

- PR #67 は CI 3件（`npm run check`・削除と巻き戻しの確認・E2E）が成功してからマージした。
- `main`（031f467）だけを別の作業フォルダに取り出し、`npm ci` → `npm run build` → `npx wrangler deploy` で反映した。D1 のマイグレーションは無い。Version ID：045e0e3b-98e6-46c9-8a30-79a4319d1776。
- 反映後の確認：`npm run check:live` は OK 18件・WARN 0件・FAIL 0件。`GET /api/reviews?spotId=-a` は 400（`{"error":"入力内容が不正です"}`）、`?spotId=noritake-garden` は 200、`/api/spots` は 200、ログインなしの `/api/favorites` は 401。
