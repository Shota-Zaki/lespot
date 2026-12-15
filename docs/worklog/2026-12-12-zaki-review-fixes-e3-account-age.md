# 作成から24時間未満のアカウントの確認・報告・通報を受け付けない（改善案 E3）

日付：2026-12-12　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

オーナーが 2026-12-12 に改善案 E を推奨案（24時間、対象は確認・報告・通報の3つ、`privacy.html` は変えない）で進めることを承認。計画は改善案 E の E3。E2（管理キーの失敗の制限）の commit の上に作った。

## やったこと

- **決まり**：`src/lib/userContentRules.ts` に `MIN_ACCOUNT_AGE_HOURS = 24`（仮）、断るときの文 `NEW_ACCOUNT_MESSAGE`（「確認・報告・通報は、アカウントを作ってから24時間たつとできます。時間をおいてください」）、純粋関数 `accountCreatedAtMs(value)`（作成日時をミリ秒に）と `accountOldEnough(createdAtMs, nowMs)` を足した。画面と Worker で同じ値を使う。
- **作成日時**：`worker/session.ts` の `SessionUser` に `createdAt?: number | null`（ミリ秒）。`getSessionUser` が Better Auth のセッションの `user.createdAt` を `accountCreatedAtMs` で読んで入れる。要求の本文・ヘッダーからは取らない。
- **判定**：`worker/http.ts` の `tooNewAccount(user)`。`POST /api/submissions/:id/confirm`・`/report`（`worker/submissionApi.ts`）と `POST /api/reviews/:id/report`（`worker/userApi.ts`）で、`writer()`（送信元・ログイン）の後、利用者ごとの回数制限（`spend`）と D1 の前に呼ぶ。満たさなければ 403 `{ error: NEW_ACCOUNT_MESSAGE }`。投稿者本人かどうかの確認（D1）より前なので、作成直後の投稿者が自分の投稿を確認すると、この 403 になる（24時間たっていれば今までどおり「自分の投稿は確認・報告できません」）。
- 投稿（`POST /api/submissions`）・口コミの投稿・お気に入り・取り消し・アカウント削除は変えていない。
- **既存の票**：消さない。数え方の SQL も変えていない。
- **画面の文**：`SubmitSheet`（確認待ちのタブの説明）、管理画面の `SubmissionModeration`・`ReviewModeration` の説明に1文ずつ。数字は `MIN_ACCOUNT_AGE_HOURS` から作る。`public/terms.html` の4章（スポットの投稿の段落）に1文、最終更新を「2026年12月12日（案）」に。`public/privacy.html` は変えない（作成日時はログインのために今も保存している情報で、新しく集めない）。拒否の文はサーバーの `error` がそのまま画面に出る（画面のコードの変更なし）。
- **文書**：`docs/REQUIREMENTS.md` の6章に【決定】、14章「2026-12-12 に決まった事項」を新設。`docs/API.md`（利用者の機能）、`docs/CLOUDFLARE.md`（口コミ・投稿の節）に 403 の条件。
- **D1 マイグレーション：なし**（`migrations/` に変更なし）。

## 作成日時の保存形式（確かめたこと）

- `migrations/0002_auth.sql`：`"createdAt" date not null`（SQLite の型の宣言は `date` で、値は何でも入る）。
- Better Auth 1.7.29 の Kysely アダプタ（`node_modules/@better-auth/kysely-adapter`）：D1 は `D1SqliteDialect` で、`supportsDates` が false（sqlite・型の指定なし）。書くときに `Date` → `toISOString()`、読むときに文字列 → `Date` に戻す。つまり **D1 には ISO 文字列（`2026-12-12T03:04:05.678Z`）** で入り、`fresh: true`（D1 を読む）のセッションでは `Date` で来る。Cookie のキャッシュ（5分）から読んだときは JSON の文字列になりうる。
- テストの D1（`tests/helpers/migratedD1.ts`、node:sqlite）でも、既存テストは `new Date().toISOString()` を入れている。新しいテストで、署名した本物のセッション Cookie と ISO 文字列の `createdAt` から `getSessionUser` がミリ秒を返すことを確かめた（`fresh` の true・false の両方）。
- 本番 D1（読み取りだけ）：`SELECT typeof(createdAt), createdAt FROM "user" LIMIT 3` → **0行**（まだ利用者がいない）。本番の値の形は実物では確かめられなかった（上のコードとテストで判断）。
- 念のため、`accountCreatedAtMs` は次も読む：`Date`、ミリ秒の数、秒の数（1e11 未満を秒とみなす）、数の文字列、タイムゾーン付きの ISO 文字列、SQLite の `datetime()` の形（`2026-12-01 03:04:05`。UTC とみなす）。

### 読めない値のとき：**受け付けない（安全側）**

- 理由：この決まりは水増しを防ぐためのもので、読めない値を「古いアカウント」とみなすと、形式の変化（Better Auth の更新など）で決まりが黙って無効になる。受け付けない側なら、困るのは「確認・報告・通報ができない」ことだけで、投稿・口コミ・お気に入りは使える。AGENTS.md の「unknown を利用可としない」と同じ考え方。
- 同じ理由で、今より未来の作成日時、0 以下の数、日付だけ（`2026-12-01`）・タイムゾーンなしの `T` 区切り以外の形・壊れた日付も受け付けない。
- 形式が変わって全員が断られるようになった場合は、テスト（`getSessionUser の作成日時`）で気づける見込み。本番では「24時間以上前に作ったのに確認できない」という問い合わせで分かる。

## 検証

| コマンド                                                                                                                                                                                                                       | 結果                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `npx vitest run tests/account-age-votes.test.ts`                                                                                                                                                                               | 17件 成功                                                                                       |
| `npx vitest run tests/submissions-api.test.ts tests/user-api.test.ts tests/worker tests/submissions-ui.test.tsx tests/user-features.test.tsx tests/user-content-rules tests/rate-limit.test.ts tests/admin-auth-limit.test.ts` | 15ファイル・583件 成功                                                                          |
| `npm ci`                                                                                                                                                                                                                       | 成功                                                                                            |
| `npm run check`                                                                                                                                                                                                                | 終了コード 0（58ファイル・2774件 成功、ビルド成功）                                             |
| `npx playwright test tests/e2e/signed-in.spec.ts tests/e2e/admin-moderation-lists.spec.ts tests/e2e/admin-api-errors.spec.ts tests/e2e/ui-copy.spec.ts`                                                                        | 55件 成功、26件 skip、失敗 0                                                                    |
| `npx playwright test --reporter=line`（全件、desktop・mobile・narrow、build のあと）                                                                                                                                           | 全1,923件のうち 897件成功・1,026件 skipped・失敗0（E1 の記録と同じ件数）                        |
| `npx wrangler deploy --dry-run --outdir <scratchpad>`                                                                                                                                                                          | 成功（バインディング DB・WRITE_RATE_LIMITER・ADMIN_RATE_LIMITER・ASSETS）。デプロイはしていない |
| 本番 D1（読み取り）`SELECT (SELECT COUNT(*) FROM "user") AS users, (SELECT COUNT(*) FROM submission_votes) AS votes, (SELECT COUNT(*) FROM review_reports) AS reports`                                                         | users 0、votes 0、reports 0（2026-12-12。消した行は無い）                                       |
| 手元の `npm run cf:dev` で 403 を確かめる                                                                                                                                                                                      | NOT_RUN（ローカルのログインに本物の OAuth が要るため、単体テストで代えた）                      |
| 本番での確認（デプロイ後の `npm run check:live`）                                                                                                                                                                              | NOT_RUN（デプロイ前）                                                                           |

`tests/account-age-votes.test.ts`（新規）で確かめていること：

- 23時間59分は不可、24時間ちょうど以上は可（純粋関数と API の両方。1分たつと確認できる）。
- 作成日時が無い・読めない・未来は 403。
- 403 の `error` が「24時間」を含む文で、`submission_votes`・`review_reports` が増えず、投稿の状態が変わらない。
- 断った要求は回数制限の枠を使わない（上限より多く断られた後、同じ1時間のうちに24時間に達すると 200）。
- 投稿・口コミの投稿・お気に入り・取り消しは、作成直後のアカウントでも通る。
- 投稿者本人：作成直後なら作成からの時間の 403、24時間たっていれば今までどおりの「自分の投稿」の 403（口コミは 404）。
- 既存の票（作成直後のアカウントが決まりの前に入れた票）は残り、数えられ続ける（確認3票目で公開、通報3件目で非公開）。
- `getSessionUser` が、D1 の `user.createdAt`（ISO 文字列）をミリ秒で返す。

既存テストの変更は、5ファイル（`tests/submissions-api.test.ts`・`tests/user-api.test.ts`・`tests/worker-http.test.ts`・`tests/worker-http-extra.test.ts`・`tests/worker-logging.test.ts`）の偽の `getUser` の戻り値に `createdAt: Date.UTC(2026, 0, 1)` を足した1行ずつだけ（期待値は変えていない）。

## 残り作業

- PR の作成（E1 の PR #71 が main に入り、E2 を出した後）。
- デプロイ後：`npm run check:live` の FAIL 0 を確かめ、この記録に書き足す。
- 24時間は仮の値。変えるときは `MIN_ACCOUNT_AGE_HOURS` の1か所。
- Google・LINE のアカウントを作って24時間置けば水増しはできる（手間を増やす対策）。
