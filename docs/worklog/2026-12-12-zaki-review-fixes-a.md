# コードレビューの小さな修正6件（A1〜A6）

日付：2026-12-12　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

## やったこと

- A1 お気に入りの回数制限：`worker/userApi.ts` の `favorites()` で `spend()` の引数が1つ多く（`MAX_REPORTS_PER_HOUR`）、期間（`windowMs`）に 30、現在時刻（`now`）に `HOUR_MS` が入っていた。期間が変わらず、同じインスタンスの中で累積600件に達すると止まったままになっていた。余分な1行を外した。`tests/user-api.test.ts` に「1時間の合計が600件に達すると 429、最初の保存から1時間たつと 200、1ミリ秒手前はまだ 429」のテストを足した（直す前は落ち、直した後に通ることを確かめた）。`worker/` のほかの `spend`（6か所）・`spendInWindow`（1か所）は4引数、`refund`（1か所）は3引数で正しい。
- A2 Worker の失敗の記録：`worker/http.ts` に `logFailure(request, error)` を足し、例外を握っていた catch 6か所（`worker/index.ts` の `getSpots`・`adminGet`・`adminPut`、`worker/userApi.ts` の `handleUserApi`、`worker/submissionApi.ts` の `handleSubmissionApi`、`worker/session.ts` の `getSessionUser`）から呼ぶ。記録するのは 503 または `null` にする分だけで、400 にする分（ZodError・SyntaxError）は記録しない。応答のステータスと文は変えていない。
  - 記録する内容：`[api] <メソッド> <パス> failed: <エラーの名前（先頭60文字）>: <メッセージの先頭200文字>` を `console.error` で1回（文字列1つ）。
  - パスは、固定の語だけをそのまま出し、それ以外のセグメントを `:id` に置き換える（例：`/api/reviews/<口コミのID>/report` → `/api/reviews/:id/report`、`/api/admin/submissions/<投稿のID>` → `/api/admin/submissions/:id`）。固定の語は `worker/http.ts` の `LOG_PATH_WORDS`：`api`・`admin`・`spots`・`favorites`・`account`・`reviews`・`mine`・`submissions`・`pending`・`report`・`confirm`・`auth-providers` と、画面が呼ぶ Better Auth のパスの語（`auth`・`get-session`・`sign-in`・`sign-out`・`social`・`callback`・`google`・`line`）。口コミ・投稿の ID や、Better Auth のほかのパス（トークンが入りうる）はログに残らない。
  - 名前とメッセージは、空白類（改行を含む）を1つの空白に置き換えてから切る。メッセージに改行を入れて、偽の記録に見える行を作ることはできない。
  - `name`・`message` が文字列でない Error も、文字列にして記録する（以前は記録が消えていた）。
  - 記録しない内容：リクエスト本文、ヘッダー、Cookie、利用者ID、トークン、URL のクエリ、パスの中の ID、`error` オブジェクトそのもの（スタックなど）。Error でも文字列でもない値はメッセージを出さない。
  - `getSpots` は記録にパスを使うため、引数に `request` を足した。
  - `tests/worker-logging.test.ts`（新規、37件。ID を含むルート8本で `:id` になること、パスの置き換え14通り、改行、名前の上限、文字列でない `message` を含む）と `tests/worker-logging-extra.test.ts`（新規、23件。切る長さの境界、Error でない値、記録しない応答 401・404・405・429）。`getSessionUser` のテストは、本物の Better Auth のまま `DB` が例外を投げる形で起こせた（`vi.mock` は使っていない）。セッションの Cookie が無い要求では記録されない。
  - 既存の Worker のテスト（`worker`・`user-api`・`submissions-api`・`auth`）の出力に、今回の記録（`[api]`）は出なかった。
- A3 管理画面の通信：`src/admin/adminApi.ts`（新規）の `adminRequest(token, path, { method, body, notFoundMessage })` に共通の部分を移し、`Admin.tsx` の `request`、`ReviewModeration.tsx` と `SubmissionModeration.tsx` の `call` から使う。送る内容（`Authorization: Bearer`、本文があるときだけ `Content-Type`、`cache: 'no-store'`）と文言は今までどおり。
  - 変わった動き：`Admin.tsx` は応答が JSON でない（HTML のエラー画面など）とき、JSON 解釈の生のエラー文の代わりに「操作に失敗しました」を出す。成功（200）なのに JSON でないときも同じ。
  - 変えていない動き：2つの確認画面の、一覧が 404 のときの文、`error` の文、`run`・`load` など。
  - `tests/admin-api.test.tsx`（新規、14件）。HTML の 502・HTML の 200 の2件は、変更前のコードでは落ちることを確かめた。本文つきの操作（口コミの「非公開にする」）で送る method・`Content-Type`・body と、一覧以外のパスの 404 では API の文（「見つかりません」）が出ることも確かめている。
  - `tests/e2e/admin-api-errors.spec.ts`（新規）。本番ビルドの画面で、失敗時の文言を確かめる。
- A4 slideZoom のテスト：`src/lib/slideZoom.test.ts` を `git mv` で `tests/slideZoom.test.ts` へ移し、`node:test`＋`node:assert/strict` から vitest の書き方に直した。6件の名前と確かめる値は同じ。6件とも今の実装で通った。
- A5 csv-parse：`src/`・`worker/`・`scripts/`・`tests/`・`api/`・`server/`・設定ファイルに import が無いことを確かめ、`package.json`・`package-lock.json`・`THIRD_PARTY_NOTICES.md`・`public/THIRD_PARTY_NOTICES.txt` から外した。
  - `npm uninstall csv-parse` は、`package-lock.json` の csv-parse と関係のない約100か所で `dev` / `devOptional` の印も書き換えた（版の変更は無い）。差分を csv-parse の削除だけにするため、lock はいったん元に戻し、csv-parse の2か所（8行）だけを外した。そのあと `npm ci` が成功し、lock に差分が出ないことを確かめた。
- A6 CSS：参照が無いことを直前に `src/` と `tests/` で検索して確かめてから消した。残る規則の宣言は変えていない。
  - `src/app/App.module.css`：`.dockSheet`（3つのセレクタの並びとコメントから外した）、`.peekSeatBadge`・`.peekSeatConfirmed`・`.peekSeatPending`
  - `src/components/search/SearchControls.module.css`：`.mobileHistoryEmpty`・`.mobileEmptyNote`・`.seatingRow`（メディアクエリの中の分を含む）・`.suggestions`（子孫セレクタを含む）
  - `src/components/spots/SpotCard.module.css`：`.seatScaleBadge`・`.seatScaleConfirmed`・`.seatScalePending`
  - `src/styles/tokens.css`：`--space`・`--space-lg`
  - ビルド後の `dist/assets/*.css` にも、これらの名前は残っていない。

## 検証

| コマンド                                                                                 | 結果                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`                                                                                 | 成功（変更前と、csv-parse を外した後の2回）                                                                                                                                                                                                                   |
| `npm run check`                                                                          | 一括では format:check で失敗。残る原因は commit していない `.claude/launch.json` の1個だけ（`.prettierignore` に `.claude/plans` と `.claude/progress` を足す前は `.claude/` の29個）。typecheck・lint は一括の中で成功し、残りは下のとおり段階ごとに確かめた |
| `npm run typecheck`                                                                      | 成功                                                                                                                                                                                                                                                          |
| `npm run lint`                                                                           | 成功                                                                                                                                                                                                                                                          |
| `npx prettier --check . "!.claude/**"`                                                   | 成功（`npx prettier --check . "!.claude/launch.json"` でも成功）                                                                                                                                                                                              |
| `npm test`                                                                               | 成功。44ファイル 2127件（変更前は40ファイル 2046件。A1 1件＋A2 60件（`worker-logging` 37件＋`worker-logging-extra` 23件）＋A3 14件＋A4 6件）                                                                                                                  |
| `npm run build`                                                                          | 成功                                                                                                                                                                                                                                                          |
| `npx playwright test --reporter=line`                                                    | 成功（失敗0件。全1914件のうち892件成功、1022件は skip。`tests/e2e/admin-api-errors.spec.ts` を含む）。手元に Playwright 1.64.1 用のブラウザが無かったため、最初に `npx playwright install chromium-headless-shell` で入れた                                   |
| `node --import tsx scripts/pr-guard.ts origin/main HEAD --branch suzaki`                 | 失敗（削除1件：`src/lib/slideZoom.test.ts`。ラベルが無いときの想定どおり）                                                                                                                                                                                    |
| `node --import tsx scripts/pr-guard.ts origin/main HEAD --branch suzaki --allow-removal` | 成功                                                                                                                                                                                                                                                          |

変更ファイルは25個（`origin/main` との差分。新規6・変更18・移動1。移動を削除＋新規と数えると26個）。計画の22個に、`tests/worker-logging-extra.test.ts`・`tests/e2e/admin-api-errors.spec.ts`・`.prettierignore` の3個が加わった。目安の20個を超えている。

## 削除したもの

- `src/lib/slideZoom.test.ts`：`tests/slideZoom.test.ts` へ移した（vitest で実行されるようにするため。中身の6件は同じ）。PR に `allow-removal` ラベルが要る。
- 依存 `csv-parse`、CSS のクラス11個とトークン2個（ファイルの削除ではない）。

## 残り

- push、`suzaki` → `main` の PR（`allow-removal` ラベル）、本番反映と反映後の確認（`npm run check:live`、Cloudflare のログで失敗の行が出ること）。
- 今回は直していない点：
  - `docs/RESEARCH_AND_COSTS.md` に `csv-parse` を「管理CLIだけ採用」とする行が残っている（採用の記録）。
  - `THIRD_PARTY_NOTICES` の表に `better-auth`・`express`・`@types/express`・`wrangler` が無い。
  - `/api/auth/*` には catch が無く、失敗の記録は Workers の既定に任せている。
  - 確認画面2つは、成功の応答が JSON でないと「確認が必要な口コミはありません」などを出す。
  - `npm run check` の format:check は、commit していない `.claude/launch.json`（手元だけのファイル）でまだ止まる。`.prettierignore` には `.claude/plans` と `.claude/progress` だけを足した（`.claude/` には追跡しているファイルがあり、その整形チェックは続けるため）。CI には影響しない。
  - `logFailure` は、`message` の読み取り自体が例外になる Error では何も記録しない（例外を投げないことを優先）。
  - `npm uninstall` が lock の `dev` / `devOptional` の印を書き換える（lock を作った npm と手元の npm の違いと思われる）。次に依存を変えるときに同じ差分が出る。
