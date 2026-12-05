# 2026-12-06 ざき：稼働点検と無料枠保護（I-21）

## やったこと

- `scripts/live-check.ts`（新規）：`runLiveChecks({ baseUrl, fetch, distIndexHtml?, localSpotCount? })`。公開中のサイトを GET だけで点検し、`{ group, name, level: OK/WARN/FAIL, detail }` の一覧を返す。ヘッダー（管理キー・Cookie）を付けない、10秒で打ち切る、例外は FAIL（タイルは WARN）にする、応答の本文は出さない（JSONの誤りも中身を出さずに要約）。
  - 画面：`/` の200 HTML、CSP・nosniff・Referrer-Policy・Permissions-Policy、入口の `/assets/main-*.js` の200、手元の `dist/index.html` との JS 名の比較（違えば WARN）、`/admin.html`（転送後200 HTML）。
  - 公開API：`/api/spots`（`parseDataset`、0件は FAIL、手元の件数と違えば WARN、確認期限切れがあれば WARN）、`/api/submissions`（`submissions` の配列）、`/api/auth-providers`（`{google, line}` の真偽値）。
  - 認証：認証なしの `/api/admin/spots`・`/api/admin/reviews`・`/api/admin/submissions`・`/api/submissions/pending`・`/api/favorites` が401か。2xx は【重大】の FAIL。
  - 外部（タイル）：`https://tiles.openfreemap.org/styles/bright` と、そのスタイルが参照する TileJSON `https://tiles.openfreemap.org/planet`（`sources.openmaptiles.url` を実物で確認）。
- `scripts/check-live.ts`（新規、入口）：`LESPOT_BASE_URL`（既定 `https://lespot.zakkolab.com`）。`LESPOT_ADMIN_TOKEN` は読まない。`dist/index.html` と `data/spots/` の件数があれば渡す。FAIL があれば終了コード1。
- `package.json`：`"check:live": "node --import tsx scripts/check-live.ts"` を追加（`check` には入れない）。依存は増やしていない。`package-lock.json` は変わらない。
- `tests/live-check.test.ts`（新規。実装時は11件、テスト役が8件・指摘の修正で7件を足し、最終は26件）。実装時の11件：全部正常／すべて GET でヘッダー・Cookie・本文なし／管理APIが200で重大 FAIL・500でも FAIL／`/api/spots` の503・不正JSON・0件・形式違いで FAIL（本文を出さない）／件数違い・期限切れは WARN／タイル失敗は WARN／fetch の reject で例外が外へ出ない／セキュリティヘッダー欠けは FAIL／dist の JS 名違いは WARN・dist なしは比べない。
- `docs/OPERATIONS.md`：Cloudflare 向けに書き直し（現行構成、定期点検、無料枠と公式の出典、バックアップ・復旧、タイル障害、障害時の連絡・停止判断、監視ログの決まり、旧サイト）。
- `docs/CLOUDFLARE.md`：「公開後の確認と、元に戻す方法」を要約と OPERATIONS へのリンクに、0005 を「適用済み（2026-12-05）」に、「無料枠」に D1 の読み込み行数と確認日・リンクを足した。
- `docs/README.md`：OPERATIONS の説明を更新。`TASKS.md`：I-21 に状態の行を追加。

## 確かめた公式の数値（2026-12-06）

| 項目                      | 値                                                                                                   | URL                                                                                                                                   |
| ------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Workers Free のリクエスト | 1日10万、00:00 UTC にリセット、超えると Error 1027（Fail open / closed はルートで設定）              | https://developers.cloudflare.com/workers/platform/limits/                                                                            |
| Workers Free の CPU 時間  | 1リクエスト10ms                                                                                      | 同上                                                                                                                                  |
| 静的ファイルの配信        | 無料・無制限                                                                                         | https://developers.cloudflare.com/workers/platform/pricing/                                                                           |
| D1 Free                   | 読み込み1日500万行、書き込み1日10万行、容量合計5GB、00:00 UTC にリセット。上限でクエリがエラーになる | https://developers.cloudflare.com/d1/platform/pricing/                                                                                |
| D1 Free                   | 1つのDBは500MBまで、Time Travel は過去7日                                                            | https://developers.cloudflare.com/d1/platform/limits/                                                                                 |
| d1 export                 | 実行中はほかのDBリクエストが止まる                                                                   | https://developers.cloudflare.com/d1/best-practices/import-export-data/                                                               |
| Time Travel restore       | 破壊的（その場で上書き）。取り消し用の bookmark を返す                                               | https://developers.cloudflare.com/d1/reference/time-travel/                                                                           |
| rollback                  | 接続先の資源（D1）は変えない。最近の100版まで                                                        | https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/                                                         |
| Workers Logs（Free）      | 取り込み1日0.5GB、保存7日、上限で取り込み停止                                                        | https://developers.cloudflare.com/observability/pricing/ 、https://developers.cloudflare.com/workers/observability/logs/workers-logs/ |

| 静的ファイル付き Worker の上限超過 | `run_worker_first` に一致するリクエストは、Free の上限を超えると静的ファイルへ切り替わらず 429。LeSpot は `/api/*` が 429、静的ファイルは配信が続く | https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/ |
| CPU時間の上限超過 | Error 1102「Worker exceeded resource limits」、ダッシュボードでは `Exceeded CPU Time Limits` | https://developers.cloudflare.com/workers/platform/limits/ |

確かめられなかった点：なし（以前「要確認」としていた Fail open 時の `/api/*` の返り方は、上の公式の記述で 429 と確認した。実際に上限を超えさせての確認はしていない）。

## 仮に決めた点（オーナー確認待ち）

- タイルの失敗は WARN（サイトは一覧と外部地図リンクで使えるため）。
- 無料枠の目安：5割で原因を調べ、8割で停止判断へ。
- `wrangler d1 export` は月1回とマイグレーション・Time Travel の前。保存先はリポジトリの外（利用者データが入るため）。オーナーが行う。
- 地図の警告文そのもののE2Eは I-18 で足す。
- 利用者へ知らせる手段は今はない（要検討）。
- 旧サイト（Vercel・Redis）を止める時期はオーナーが決める。

## 検証

- `npm ci`：成功。
- `npm run check`：成功（型・Lint・整形・Vitest 20ファイル191件・データ検証・ビルド）。
- `npm run build` の後、本番へ `npm run check:live`（GETだけ）：**OK 16件、WARN 1件、FAIL 0件**、終了コード0。
  - WARN：手元のビルドとの一致（配信中 `/assets/main-iz63qihn.js`、手元の dist は `/assets/main-BT03tRg5.js`）。手元の `suzaki` には main に未マージ・未デプロイの I-35（`200ca9d`）が入っているためと考えられる。本番はいじっていない。
  - `/api/spots` 25件（手元と一致）、確認期限切れ0件、認証なしの管理API5本はすべて401、タイル2本とも200。
- NOT_RUN：`npm run cf:dev` を相手にした `check:live`（省略）、E2E（`npm run test:e2e`。今回は画面を変えていない）、Cloudflare ダッシュボードでの使用量確認、`wrangler d1 export`・`time-travel info` など `--remote` の操作（オーナーが行う）。

## レビュー・テストの指摘への修正（2026-12-06）

- `scripts/check-live.ts`：FAIL のとき `process.exit(1)` ではなく `process.exitCode = 1`。Windows で接続失敗の後に `exit` すると libuv の Assertion で終了コード127になっていた。
- `scripts/live-check.ts`：
  - `/admin.html`：SPA のフォールバックで admin.html が無くても index.html が 200 で返るため、本文に `<title>LeSpot 管理画面</title>` か `/assets/admin-*.js` の入口があるかで判定（`isAdminHtml`）。無ければ FAIL。本文は出さない。転送をたどった最後の URL の origin が点検先と違えば FAIL。
  - `/api/*`（公開API・認証の確認）は `redirect: 'manual'`。3xx は「転送 3xx」の FAIL（認証は「401を期待、転送 3xx」）。
  - 認証なしの管理APIが 2xx の HTML なら「API が応答していません（HTML が返りました）」の FAIL（【重大】にしない）。HTML 以外の 2xx は従来どおり【重大】。
  - `/` に接続できない・時間切れのときは、残りの自サイトの項目を通信せずに「省略（トップページに届かないため）」の FAIL として1行ずつ出す。タイルは従来どおり調べる。
  - `/` の OK は本文を読み終えてから記録する（本文の読み込み失敗で OK と FAIL の2行が出ないように）。
- `tests/live-check.test.ts`：7件追加（admin.html にトップページの HTML／`isAdminHtml`／別サイトへの転送／API の 3xx と `redirect` の指定／管理APIの 200 HTML と JSON／トップページに届かないときの省略／本文の読み込み失敗で1行だけ）。正常応答の admin.html の fixture に `<title>` と入口 JS を入れた。既存のテストは消していない（合計26件）。
- `docs/OPERATIONS.md`：「要確認」を公式の記述（`/api/*` は 429、静的ファイルは配信が続く）に置き換え。CPU超過の Error 1102、障害表の 429 に Workers の1日の上限の見分け方、定期点検にデプロイ後の E2E・ブラウザ確認（未実施は NOT_RUN）、件数違いの WARN は管理画面での更新後は正常に起こること、`/api/*` は転送をたどらないこと・`/` に届かないときの省略、セキュリティの決まりへのリンク（AGENTS.md・CLOUDFLARE.md）を追加。点検表の `/admin.html` と認証の行を更新。

### 修正後の検証

- `npx vitest run tests/live-check.test.ts`：26件成功。
- `npm run build` の後、本番へ `npm run check:live`（GETだけ）：OK 16件、WARN 1件（手元のビルドとの一致。前回と同じ理由）、FAIL 0件、終了コード0。`/admin.html` は「転送後 200 HTML（管理画面）」。
- `LESPOT_BASE_URL=http://127.0.0.1:9 npm run check:live`：トップページ FAIL、自サイトの残り9項目は「省略」の FAIL、タイル2件 OK、終了コード1、数秒以内で終了。
- `npm ci`：成功。`npm run check`：成功（型・Lint・整形・Vitest 20ファイル206件・データ検証・ビルド）。

## 残り

- オーナー：ダッシュボードで使用量を見て、5割/8割の目安を確定する。初回の `d1 export` をリポジトリの外に取る。Fail open / closed の設定を確認する（Fail open でも `/api/*` は 429 になる）。
- デプロイ後の E2E とブラウザでの確認（地図・検索・GPS拒否・外部地図）：今回は画面を変えていないため NOT_RUN。
- I-23 に回したもの：`README.md`・`docs/DB_OPERATIONS.md`・`docs/DATA_CANDIDATES.md`・`docs/VERCEL_DEPLOYMENT.md`・`AGENTS.md` の Vercel 時代の記述の整理、`.gitignore` に backups などを足すか。
- I-18：タイル障害時の警告文のE2E。
