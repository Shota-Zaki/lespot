# Worker の共通処理を worker/http.ts に集める（B の PR2：B3・UUID の形・ログの追加）

日付：2026-12-12　担当：ざき（Claude）　ブランチ：suzaki　PR：#68

## やったこと

- B3 `worker/http.ts` へ移したもの（定義の中身はそのまま）：
  - `worker/userApi.ts` から：`loginRequired`・`badOrigin`・`badInput`・`notFound`・`notAllowed`・`tooMany`・`HOUR_MS`・`writer`。`writer` が使う型（`GetUser`・`SessionUser`）は `./session` から `import type` で読む（実行時の循環は無い）。
  - `worker/userApi.ts` の `MAX_BODY`（20,000）を `MAX_USER_BODY` という名前にして移した。`worker/index.ts` の `MAX_BODY`（2,000,000）は `MAX_ADMIN_SPOTS_BODY` にした（`index.ts` に残す）。
  - `under()`：`userApi.ts` と `submissionApi.ts` にあった同じ実装を、`under(pathname, base)` の1つにした。
  - UUID の形：`REVIEW_ID`（`userApi.ts`）と `SUBMISSION_ID`（`submissionApi.ts`）を `UUID_PATTERN` の1つにした。
- B3 `worker/http.ts` に足したもの：
  - `tooLarge()`（413「データが大きすぎます」。7か所）、`keyRequired()`（401「認証が必要です」。4か所）。
  - `PUBLIC_CACHE_MS`（60秒。`index.ts` の `PUBLIC_CACHE_MS`、`userApi.ts` の `REVIEWS_CACHE_MS`、`submissions.ts` の `PUBLISHED_CACHE_MS` の3つを1つに）と、`publicJson(本文)`（`Content-Type`・`Cache-Control: public, max-age=60`・`X-Content-Type-Options` をこの順で持つ公開の応答。3か所）。
  - `failureResponse(request, error, 400 の文, 503 の文)`：最後の catch の共通部分（ZodError か SyntaxError なら 400、それ以外は `logFailure` して 503）。文を省くと「入力内容が不正です」「処理できませんでした」（`userApi.ts`・`submissionApi.ts`）。`index.ts` の `adminPut` は今の2つの文を渡す。
- 呼び替え：
  - `worker/submissionApi.ts`：`./userApi` からの import をやめ、`./http` から読む。
  - `worker/index.ts`：`adminPut` の送信元の確認を `sameOrigin()` と `badOrigin()` に、405 の2か所を `notAllowed()`、404 を `notFound()` に、`getSpots` の応答を `publicJson()` に。
  - `tests/user-api.test.ts`：`HOUR_MS` の import 行だけ（`../worker/http` から）。
- ログの追加（`worker/http.ts` の `logFailure`）：
  - メッセージ・名前で、空白類に加えて制御文字と書式文字（Unicode の Cc・Cf。ESC・NUL・BS・U+0085・U+200B・U+FEFF など）も空白に置き換える。
  - 記録に出すパス（`:id` に置き換えたあとの全体）を200文字で切る（`LOG_PATH_MAX`）。
  - `request.method` も同じ置き換えを通し、16文字で切る（`LOG_METHOD_MAX`）。
- テスト：
  - `tests/worker-http.test.ts`（新規、98件）：公開の応答3つ、413、管理キーの 401、`PUT /api/admin/spots` の 403・400・409・503、405・404、ログインの 401、送信元の 403、利用者の API の 400・503 の、ステータス・本文の文字列・ヘッダーを固定した。
  - `tests/worker-logging.test.ts`：ログの追加3点のテストを足した（3件）。
  - `tests/worker-logging-extra.test.ts`：「does not throw when the error cannot be read」から、`message = 12345` の部分だけ外した（`tests/worker-logging.test.ts` と重複。`hostile` の確認は残した）。
- 文書：`docs/API.md`（`MAX_BODY` の名前と場所の2か所、`writer` の場所の1か所）、`docs/ARCHITECTURE.md`（`MAX_BODY` の名前と場所）。

## まとめずに残したもの

- `worker/index.ts` の `adminPut` の本文の読み取り（`request.text()` と `JSON.parse`）：`readJson()` にしていない。`readJson()` は大きすぎるときに文字列 `'too_large'` を返すので、本文が JSON の文字列 `"too_large"` のとき、今の 400（「入力内容が不正です。必須項目や日付を確認してください」）が 413 に変わってしまう。応答を変えないため手書きのまま残し、413 の応答だけ `tooLarge()` にした（完了条件 2-8 のうち `request.headers.get('origin')` は無くなり、`request.text()`・`JSON.parse` は残る）。`tests/worker-http.test.ts` の「answers 400 for the string "too_large"」で固定した。
  - 利用者の API（`PUT /api/favorites` など `readJson()` を使う5か所）は、変更前から本文 `"too_large"` に 413 を返す。今回は変えていない（直すなら `readJson()` の「大きすぎる」の知らせ方を変える別の PR）。
- `worker/index.ts` の `getSpots`・`adminGet` の catch：計画どおり共通の関数にしていない（ZodError のとき 503 が 400 に変わるため）。
- `json({ error: '更新競合です。再読込してください' }, 409)` など、1か所でしか使わない応答はそのまま。

## 挙動が変わった点

- Worker のログだけ（計画の「挙動が変わる点 3」）：メッセージ・名前の制御文字・書式文字が空白になる。パスが200文字、メソッドが16文字で切れる。記録の形（`[api] <メソッド> <パス> failed: <名前>: <メッセージ>`）は同じ。
- 応答の本文・ステータス・ヘッダーは変えていない。

## 検証結果

- 変更前のコードで通ることを確かめたテスト：`tests/worker-http.test.ts` を先に書き、変更前のコード（`301f9a9`）で 98件が成功。そのまま commit（`567983d`）してから移した。移したあとも、テストの内容を変えずに 98件が成功。
- 足したログのテスト3件は、変更前の `logFailure` では3件とも失敗し、変更後に成功することを確かめた。
- `npm ci`：成功。
- `npm run check`（typecheck・lint・format:check・vitest・build）：成功。vitest は 49ファイル・2351件が成功。
- 関係する vitest（`worker`・`user-api`・`submissions-api`・`auth`・`limiter`・`worker-logging`・`worker-logging-extra`・`worker-http`）：8ファイルが成功。
- `npx wrangler deploy --dry-run --outdir <リポジトリの外の一時フォルダ>`：成功（デプロイはしていない）。
- E2E（`npx playwright test --reporter=line`、build のあと）：全1917件のうち 894件が成功、1022件が skipped、1件が失敗。失敗は `tests/e2e/initial-view-extra.spec.ts:364`（narrow）で、`page.goto('/')` が `net::ERR_NO_BUFFER_SPACE`（実行した端末の通信バッファの不足）になった。この spec だけをもう一度実行すると 21件が成功・3件が skipped・失敗0（同じテストも成功）。全件を1回の実行で通した結果は無い。
- `npm run cf:dev` と `curl -i` での確認（計画の PR2-4、任意）：NOT_RUN。
- 完了条件の検索（`git grep`、`worker/`）：
  - `from './userApi'`：`submissionApi.ts` に0件（`index.ts` の `handleUserApi` の1件だけ）。
  - `MAX_BODY\b`：0件。`2_000_000` は `index.ts` の1件、`20_000` は `http.ts` の1件。
  - `データが大きすぎます`・`認証が必要です`・`max-age=60`・`60_000`・`許可されていない操作です`・`見つかりません`・`不正な送信元です`・`ログインが必要です`：どれも `http.ts` の1件だけ。
  - `instanceof ZodError`：`http.ts` の1件だけ。`ZodError` の import は `http.ts` だけ。
  - `[0-9a-f-]{36}`：`http.ts` の1件だけ。`under` の定義は `http.ts` の1件だけ。
  - `adminPut` の中：`request.headers.get('origin')` は0件。`request.text()`・`JSON.parse` は1件ずつ残る（上の「まとめずに残したもの」）。
  - `docs/API.md`・`docs/ARCHITECTURE.md` の `MAX_BODY\b`：0件。
  - `tests/worker-logging-extra.test.ts` の `12345`：`message = 12345` のテストは0件。文字列としては、テスト用の秘密の値 `'test-secret-0123456789abcdef0123456789'` の中に1件残る（変更前からあり、別の用途）。
- 既存のテストの変更：`tests/user-api.test.ts` の import 行と、上の重複の削除だけ。期待値は変えていない。
- 差分が無いこと：`package.json`・`package-lock.json`・`src/`・`data/`・`eslint.config.js`・旧構成（`api/`・`server/`・`server.ts`・`vercel.json`）。

## 既存のテストが既に確かめていた項目

`tests/worker-http.test.ts` は計画の完了条件 2-9 の項目を全部入れた（足さなくてよい項目も、本文の文字列とヘッダーまでは既存のテストが見ていなかったため）。ステータスだけなら、次が既に確かめていた：`tests/worker.test.ts`（`GET /api/spots` の `public, max-age=60`、管理キーなしの 401、別オリジンの 403、`Content-Length` 超えの 413、404・405）、`tests/user-api.test.ts`・`tests/submissions-api.test.ts`（公開の応答の `public, max-age=60`、404・405）。

## 残り作業

- ~~push と PR 作成~~：PR #68 として 2026-12-12 に main へマージ済み（CI の E2E は1回目が制限時間25分で打ち切られ、失敗0件のまま再実行で成功）。
- ~~本番反映~~：2026-12-12、main（f0d5eac）を `npx wrangler deploy`（Version ID 58ecf601-cc76-43b8-afb7-f854701cdab6。D1 のマイグレーションの追加なし）。`npm run check:live` は OK 18件・WARN 0件・FAIL 0件。公開URLで `/api/spots` 200、ログインなしの `/api/favorites` と `/api/admin/spots` 401、`/api/reviews?spotId=-a` 400、`/api/nope` 404。
- 本番で未確認：失敗時のログが Cloudflare のログに出ること（失敗を起こす手段が無いため）。
- 次の PR：PR3（応答の検証を zod にそろえる）。
- オーナーに確認したい点：`readJson()` が本文 `"too_large"` を「大きすぎる」と取り違える件を直すか（直すと、利用者の API で本文 `"too_large"` の応答が 413 から 400 に変わる。そのあとなら `adminPut` も `readJson()` にできる）。
- 気づいた点（今回は直していない）：`logText` は切る位置がサロゲートペアの途中になりうる（計画に記載済み）。
