# 2026-12-07 ざき：文書を現在の状態に合わせる（I-23 文書整合・1本目）

文書だけの変更です。プロダクトコード・テスト・設定・データは変えていません。本番への反映（デプロイ・D1 のマイグレーション）はありません。

## やったこと

リポジトリの文書を、いまの状態（Cloudflare Workers ＋ D1 で `https://lespot.zakkolab.com/` に公開済み、PR #25 まで main にマージ・本番反映済み）に合わせました。変更19ファイル・新規1ファイル（この記録）・削除0（合わせて20ファイル。`GEMINI.md` は、レビューの後にオーナーの承認が出て足した）。

| ファイル                    | 変更                                                                                                                                                                                                                                                                             |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AGENTS.md`                 | 5か所。公開先の行（公開済み・初期投入25件・旧構成のコードと文書は残す）、混み具合「削除済み（I-24）で、作り直さない」、合成データの拒否先を本番DB（D1）に、2026-12-05 の公開の経緯を1行追記、施設の正本を本番DB（Cloudflare D1）に。2026-10-24・2026-12-05 の経緯の2行は元のまま |
| `GEMINI.md`                 | 2か所だけ（36行の本番データの正本、45行の地図スタイルの最初の文）。2026-12-07 にオーナーが承認。ほかの行は変えていない（下の「`GEMINI.md` の2か所」）                                                                                                                            |
| `TASKS.md`                  | ざき担当の行だけ。更新日、I-12・I-14／I-18／I-21／I-22・I-23 の扱いの行、I-26・I-35 の状態、2026-11-14 の節の「未着手」に時点の注記、I-14〜I-17・I-19・I-20・I-23 の節に「状態」を1行ずつ追加、I-18・I-21 の状態を書き換え                                                       |
| `NEXT_WORK.md`              | 3・4行（リポジトリと旧サイトの説明）を書き換え、先頭に「いまの状態と次の作業 — 2026-12-07（ざき担当分）」の節と、古い節が記録であることの1文を追加。既存の節は変えていない                                                                                                       |
| `AI_WORK_STATE.md`          | 題の次に「2026-12-07 現在の状態（ざき／Claude）」の節と、古い節が記録であることの1文を追加。既存の節は変えていない                                                                                                                                                               |
| `README.md`                 | 旧サイトの行に確認日、旧サイトの説明、状態表に共有URLの行を追加、スポット投稿を「公開済み」に、コマンドに `npm run check:live`、文書リンクの名前と「運用」の追加（表の列幅は Prettier が揃え直したため、表の全行が差分に出る）                                                   |
| `docs/README.md`            | DB_OPERATIONS・VERCEL_DEPLOYMENT の説明を「旧サイトの記録」に、CLOUDFLARE・REVERIFICATION_2026-12-05・ROADMAP_2027-02 の行を追加、旧構成の記述が残る文書についての1段落を追加                                                                                                    |
| `docs/REQUIREMENTS.md`      | 注記だけ4か所（近い順の並び替えは実装済み、9章の【注意】と10章の【仮定】の末尾に実績、11章の見出しの下に注記）。【決定】の文・題・版は変えていない                                                                                                                               |
| `docs/CLOUDFLARE.md`        | 旧サイトの文を確認日つきに、ログインの手順の下に 2026-12-07 の状態、`0002`・`0004` の適用に「済」                                                                                                                                                                                |
| `docs/DB_OPERATIONS.md`     | 題と見出しに「旧サイト」、注記に停止待ちと現行の手順の場所                                                                                                                                                                                                                       |
| `docs/OPERATIONS.md`        | 「旧サイト」の節を書き直し（2つの旧サイトの書き分け、確認日、旧構成のコードを残すこと、未確認の点）                                                                                                                                                                              |
| `docs/DATA_CANDIDATES.md`   | 2行（`public/spots.json`・CSV の記述を `data/spots/`・ADDING_SPOTS に）                                                                                                                                                                                                          |
| `docs/VERCEL_DEPLOYMENT.md` | 題に「旧サイトの記録」、注記に停止待ちと確認日                                                                                                                                                                                                                                   |
| `docs/ROADMAP_2027-02.md`   | 表の下に「進み具合（2026-12-07）」の1段落                                                                                                                                                                                                                                        |
| `docs/ARCHITECTURE.md`      | 題の直下に「2026-12-07 注記」だけ                                                                                                                                                                                                                                                |
| `docs/API.md`               | 同上                                                                                                                                                                                                                                                                             |
| `docs/DATA_OPERATIONS.md`   | 同上                                                                                                                                                                                                                                                                             |
| `docs/DATA_MODEL.md`        | 同上                                                                                                                                                                                                                                                                             |
| `docs/DETAILED_DESIGN.md`   | 同上                                                                                                                                                                                                                                                                             |

計画（`.claude/plans/20261207-docs-sync.md`。リポジトリには入れていない）から変えた点：

- `GEMINI.md`：はじめは変えずにオーナー待ちとしたが、2026-12-07 にオーナーの承認が出たので、旧い記述2か所だけを直した（下の「`GEMINI.md` の2か所」）。`TASKS.md` の I-23 の「状態」にも `GEMINI.md` を対象として書いた。
- `docs/CLOUDFLARE.md` のログインの手順の下の文：計画の案は「1〜3 は未」だったが、分かるのは `/api/auth-providers` が Google・LINE とも false を返すことだけなので、「ログインは未設定。1〜3 のどこまで済んだかは、この応答からは分からない」と書いた。
- `docs/DATA_MODEL.md` の注記：計画の案の「項目の説明は現行のまま」は確かめていないので書かず、「項目の正本は `src/lib/validation.ts`」と書いた。
- `docs/OPERATIONS.md` の「旧サイト」：「Redis にある2件」を「旧サイト（Vercel）の公開APIが返す2件」とし、未確認の点に Upstash Redis の中身を足した。

## 根拠にした事実

リポジトリで確かめたもの（2026-12-07）：

- 公開日 2026-12-05 と公開URL：`wrangler.jsonc` の `routes`（`lespot.zakkolab.com`）、`docs/worklog/2026-12-05-zaki-cloudflare-launch.md`。
- 初期投入の25件：`data/bootstrap-spots.json` の `spots` は25件、`data/spots/` は25ファイルで、ID の並びが一致。`validUntil` は全件 2027-01-04。
- 旧構成のファイルがあること：`api/`・`server/database.ts`・`server.ts`・`vercel.json`・`.vercelignore`・`tests/database.test.ts`。`npm run dev` は `tsx server.ts`。
- 参照先の文書があること：`docs/CLOUDFLARE.md`・`docs/OPERATIONS.md`・`docs/VERCEL_DEPLOYMENT.md`・`docs/DB_OPERATIONS.md`・`docs/DECISIONS.md`（2026-12-06 の節）・`docs/REVERIFICATION_2026-12-05.md`・`docs/ROADMAP_2027-02.md`・`docs/ADDING_SPOTS.md`。
- ログインは Better Auth（`package.json` の `better-auth` 1.7.29）。
- PR 番号：`git log --merges origin/main` と、commit がどのマージに入ったかで確認。I-18（`567c697`）・I-21（`98df005`）は PR #22（`a9448e2`）。I-35 は `732fe17` が PR #18、`3fe5959` が PR #21、`200ca9d` が PR #22。I-19 は PR #23、I-22 は PR #25（`7fc9b73`）、近い順の並び替えは PR #4（`dabd100`）、I-15 は PR #5、I-20 は PR #6・#7。
- I-18 の本番反映（Version `08d68e20-cca3-469b-9eea-93cc65b9ffbb`、`check:live` OK 18・WARN 0・FAIL 0、公開URLの画面）：`docs/worklog/2026-12-06-zaki-map-style.md` の「本番反映」。
- 本番 D1 のマイグレーション：`0002`〜`0004` は公開の作業記録、`0005` は `docs/CLOUDFLARE.md` と `TASKS.md` の I-32。
- 近い順の並び替え：`src/lib/search.ts` の `searchSpots` が距離の昇順→ID順で返す。
- 候補2件（オアシス21 緑の大地、久屋大通庭園フラリエ）が `data/spots/` に無いこと：計画時の確認による（今回は取り直していない）。

公開サイトと旧サイト（2026-12-07、GET だけ）：

- `npm run check:live`：OK 18件、WARN 0件、FAIL 0件。`/` は 200、`/api/spots` は25件（手元の `data/spots/` と一致、確認期限切れ0件）、`/api/submissions` は公開済みの投稿0件、`/api/auth-providers` は google=false・line=false、認証なしの `/api/admin/spots`・`/api/admin/reviews`・`/api/admin/submissions`・`/api/submissions/pending`・`/api/favorites` は401。
- 旧サイト：`https://lespot-lac.vercel.app/` は 200、`https://lespot-lac.vercel.app/api/spots` は 200 で2件、`https://lespot.ai.studio/` は 200。`lespot.ai.studio` の件数は取り直していない（8件は 2026-12-05 の記録）。

## 検証結果

| コマンド・確認                                                                                                 | 結果                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `git fetch origin`、`git diff --stat origin/main...origin/noda`、`gh pr list --state open --json number,title` | `origin/noda`（`4f3b92a`）に main より先の変更なし（出力は空）。開いている PR は0件（`[]`、終了コード0）。`origin/main`（`7fc9b73`）は `suzaki` に取り込み済み                                                                                                                                                                                                                                                   |
| `npx prettier --check . '!.claude/**'`                                                                         | PASS                                                                                                                                                                                                                                                                                                                                                                                                             |
| `npm run typecheck`                                                                                            | PASS                                                                                                                                                                                                                                                                                                                                                                                                             |
| `npm run lint`                                                                                                 | PASS                                                                                                                                                                                                                                                                                                                                                                                                             |
| `npm test`                                                                                                     | PASS（25ファイル、309件）                                                                                                                                                                                                                                                                                                                                                                                        |
| `npm run build`                                                                                                | PASS（チャンクが500kBを超える既存の警告あり）                                                                                                                                                                                                                                                                                                                                                                    |
| `npm run data:validate`                                                                                        | PASS（25件）                                                                                                                                                                                                                                                                                                                                                                                                     |
| `npm run check:live`                                                                                           | OK 18件、WARN 0件、FAIL 0件                                                                                                                                                                                                                                                                                                                                                                                      |
| `node --import tsx scripts/pr-guard.ts origin/main HEAD --branch suzaki`                                       | 「PRチェックOK（変更2ファイル）」。ただし比べたのは commit 済みの `HEAD`（`b1a0f2f`）までで、今回の変更は commit 前のため含まれない。今回の変更を含めた確認は NOT_RUN（commit の後に行う）。代わりに `git diff --diff-filter=D --name-only b1a0f2f` が空（削除なし）、`git status --short` の変更が文書19ファイル・新規1ファイルと、もとからある `tests/SheetGrip.test.tsx`・`.claude/` だけであることを確かめた |
| 触らない範囲の差分                                                                                             | `CLAUDE.md`・`CONTRIBUTING.md`・`design.md`・`src/`・`worker/`・`migrations/`・`data/`・`public/`・`.github/`・`api/`・`server/`・`package.json`・`package-lock.json`・`wrangler.jsonc`・`vercel.json`・`index.html`・`task-progress.html` に差分なし                                                                                                                                                            |
| `task-progress.html` が読む場所                                                                                | `TASKS.md` の3行は `更新：2026-12-07` で始まる。5〜18行の表と、`NEXT_WORK.md` の `## Current handoff — 2026-11-14` の節は変更前と同じ（`diff` で確認）                                                                                                                                                                                                                                                           |
| 改行コード                                                                                                     | 変えたファイルは変更前と同じ改行コードのまま（CRLF のファイルは全行 CRLF、LF のファイルは全行 LF）                                                                                                                                                                                                                                                                                                               |
| リンク・パス・コマンド名                                                                                       | 変更で足した行から、相対リンク29個、バッククォートのリポジトリ内パス104個、`npm run` の名前6個を抜き出し、ファイルの有無と `package.json` の `scripts` に当てた。無かったものは0（この記録のパスは作成後に存在）                                                                                                                                                                                                 |
| 語の検索（変えた18ファイル）                                                                                   | 「移行完了まで」「PR待ち」「本番反映と公開URLでの確認は未」「別作業で対応中」「停止済み」「停止した」は0件。「PR前」は `AGENTS.md` 38行の決まり（「PR前に `npm ci` と…」）だけで `TASKS.md` には無い。「削除済み」は混み具合・チャット・`public/spots.json`・アカウントの話だけで、旧サイトについては無い                                                                                                        |
| 秘密の値                                                                                                       | 足した行にキー・トークンの値なし（名前 `LESPOT_ADMIN_TOKEN` だけ）                                                                                                                                                                                                                                                                                                                                               |

NOT_RUN：

- `npm ci`（指示により実行していない。依存は変えていない）。
- `npm run check` を1本で実行すること（未追跡の `.claude/` の整形で `format:check` が止まるため、段ごとに実行した）。
- E2E（`npm run test:e2e`）：画面・コードを変えていないため実行していない。
- `npm run task-progress`：実行していない（上の差分の確認で代えた）。
- 今回の変更を含めた `pr:guard`、GitHub の CI：commit・push の前のため。
- commit・push・PR 作成：していない。

## 2本目に回したもの

- `docs/ARCHITECTURE.md`・`docs/API.md`・`docs/DATA_MODEL.md`・`docs/DETAILED_DESIGN.md`・`docs/DATA_OPERATIONS.md` の本文の書き直し（今回は先頭の注記だけ）。
- `design.md` の旧構成の記述（Upstash Redis・Vercel Functions）。
- `docs/TEST_PLAN.md`（CSV・`spots.json`）、`docs/FREE_MVP_STRATEGY.md`、`docs/UI_UX.md`、`docs/RESEARCH_AND_COSTS.md` の旧構成の記述。
- `docs/DECISIONS.md` への 2026-12-05 の決定（Cloudflare、チャットなし）の追記。

## `GEMINI.md` の2か所（2026-12-07 にオーナーの承認が出たので直した）

`GEMINI.md` は rikNoda2525（`noda`／Gemini）側の入口のため、はじめは変えずにオーナー待ちとしていました。2026-12-07 にオーナーの承認が出たので、次の2か所だけを直しました。ほかの行は変えていません（`git diff b1a0f2f -- GEMINI.md` の差分は2行）。`GEMINI.md` には「内容が異なる場合は `AGENTS.md` を優先」とあります。

| 行  | 直す前の文                                                                         | 直した後の文                                                                                                                                                                                                   |
| --- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 36  | 「本番施設データの正本は現行DB（Cloudflare D1への移行完了まではUpstash Redis）。」 | 「本番施設データの正本はCloudflare D1（2026-12-05に公開。Upstash Redisは旧サイト用）。」（この1文だけ。前後は変えない）                                                                                        |
| 45  | 「MapLibre GL JS＋OpenFreeMapを使用し、道路レイヤーだけを残す。」                  | 「MapLibre GL JS＋OpenFreeMapを使用する。地図スタイルは自前の`public/map-style.json`（bright ベース、駐車場・バス停なし。2026-12-06決定、`docs/DECISIONS.md`）。」（最初の文だけ。「APIキー…」以降は変えない） |

## オーナー待ち

- 旧サイトの停止：`lespot-lac.vercel.app`（Vercel ＋ Upstash Redis）と `lespot.ai.studio`（Google AI Studio）を止める時期。止める前に Upstash Redis のバックアップを取るか。
- 旧構成のファイル（`api/`・`server/`・`server.ts`・`vercel.json`・`.vercelignore`・`docs/VERCEL_DEPLOYMENT.md`・`docs/DB_OPERATIONS.md`）を消すか（`npm run dev` と `tests/database.test.ts` も変わる。`allow-removal` が要る）。
- 秘密情報：管理キー `LESPOT_ADMIN_TOKEN` の登録、Google／LINE のクライアントとシークレットの登録（I-26・I-28）。
- 旧サイトにだけあるスポット1件（「森下近くの公園のベンチ」）を載せるか（I-26）。
- 無料枠の5割・8割の目安の確定、ダッシュボードの使用量確認、`wrangler d1 export`（I-21）。
- 仕様：口コミ・投稿の仮の件数、公開済みスポットの修正を3人確認で反映する件（I-31・I-32）、規約・ポリシーの文面と運営窓口（I-29）、Cloudflare Web Analytics を使うか、検索画面の仮ボタンを残すか。
- AdSense の申請（I-34）。
- `AGENTS.md` の「本番公開・サービス接続・課金は別承認」と、`CLAUDE.md` の「確認なしで進めてよい」の関係を `AGENTS.md` にも書くか。
- `task-progress.html` が読む `NEXT_WORK.md` の節（`## Current handoff — 2026-11-14`）を今の節に変えるか（コードの変更が要る。進み具合の画面の「次の作業」は古いまま）。
- `NEXT_WORK.md` の「次の作業の候補」のうち、台帳に無いものへタスク番号を振るか。

## 未確認の事実

- 旧サイト2つを今後も動かし続ける予定か（分かっているのは、2026-12-07 に GET で 200 が返ったことだけ）。`lespot.ai.studio` のいまの件数。
- Upstash Redis の中身（公開APIの2件以外）、Vercel の環境変数・Blob ストアの状態、移転後の Vercel の Git 連携。
- 管理キー `LESPOT_ADMIN_TOKEN` が本番に登録済みか（認証なしで401は、未登録でも登録済みでも同じ。文書は 2026-12-05 の「未」のまま）。
- Google・LINE 側のクライアント作成がどこまで済んだか（`/api/auth-providers` が false であることしか分からない）。
- I-25 の「API の処理が1回10msに収まることの計測」が行われたか（記録が見つからない。`TASKS.md` の I-25 は変えていない）。
- `noda` 側の手元の作業（`origin/noda` に無いもの）。

## 残り作業・気づいたこと

- PR 番号は未定（commit・push・PR 作成の前）。`TASKS.md` の I-23 の「状態」には PR 番号を書いていない。
- `README.md` の表は、足した行の幅に合わせて Prettier が全行の空白を揃え直した（中身を変えたのは、やったことの表のとおり）。
- 設計の文書5つは注記だけで、本文は古いまま。注記を読まずに本文だけを読むと誤解するので、2本目で書き直す。
- 旧サイトの状態（200・件数）は 2026-12-07 の結果で、後で変わりうる。

## レビュー・テストの指摘への対応と `GEMINI.md`（2026-12-07）

文書だけの修正です。commit・push はしていません。

| 項目                 | ファイル・行                                    | 直した内容                                                                                                                                                                                                  |
| -------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GEMINI.md`          | `GEMINI.md` 36・45行                            | オーナーの承認（2026-12-07）を受けて2か所だけ直した（上の「`GEMINI.md` の2か所」）                                                                                                                          |
| S1                   | `AGENTS.md` 14行                                | 「Better Auth で」を元の「Better Auth 等で」に戻した（要件書の【決定】「認証ライブラリ（Better Auth など）」より狭くしない）                                                                                |
| S2                   | `AGENTS.md` 14行                                | 「消さない」を「オーナーが旧サイトの停止を決めるまで消さない（消すときは共同開発ルールの`allow-removal`）」に                                                                                               |
| S3                   | `docs/REQUIREMENTS.md` 155行                    | 「Redis にあった2件」を「旧サイト（Vercel）の公開APIが返していた2件」に（Redis の中身は確かめていないため）                                                                                                 |
| S4                   | `AI_WORK_STATE.md` 7行                          | E2E を「全165件（3件は既存のスキップ）を14回実行し、13回は162件成功、1回は既存の `tests/e2e/search.spec.ts:46` が1件失敗（待ちを1行入れた後の7回は失敗0件）」に。数字は `TASKS.md` の I-22 と作業記録に一致 |
| S5                   | `docs/ROADMAP_2027-02.md` 13行                  | 「…確認などが残り（残りの一覧は `TASKS.md` の I-28〜I-32）。」に                                                                                                                                            |
| 細かい指摘           | `docs/API.md` 3行                               | 「`/spots.json` はもうありません」を「`/spots.json` の JSON はもう配信していません」に                                                                                                                      |
| 細かい指摘           | `AGENTS.md` 14行                                | 「`data/spots/`と同じ25件」を「公開時は`data/spots/`と同じ25件」に                                                                                                                                          |
| 細かい指摘           | `TASKS.md` 69行（I-26）                         | 末尾に「マイグレーション4本」は公開時点（`0001`〜`0004`）の数で、のちに `0005` も本番D1へ適用した（2026-12-05、I-32）ことを1文足した。既存の文は消していない                                                |
| `GEMINI.md` に伴う分 | `TASKS.md` 232行、`NEXT_WORK.md` 39行、この記録 | I-23 の「状態」に `GEMINI.md` を対象として書き、「番号なし」と「オーナー待ち」から `GEMINI.md` の件を外した                                                                                                 |

根拠：S4 の「7回」は `docs/worklog/2026-12-06-zaki-spot-share-url.md` の、待ちを入れた後の全件3回（実装役）＋4回（テスト役）。`0005` の本番適用は `docs/CLOUDFLARE.md`（「適用済み（2026-12-05）」）と `docs/worklog/2026-12-05-zaki-spot-submissions.md`（本番反映の手順1）。

検証（2026-12-07、修正の後）：

| コマンド・確認                                  | 結果                                                                                                                            |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `npx prettier --check . '!.claude/**'`          | PASS                                                                                                                            |
| `npm run typecheck`                             | PASS                                                                                                                            |
| `npm run lint`                                  | PASS                                                                                                                            |
| `npm test`                                      | PASS（25ファイル、309件）                                                                                                       |
| `git diff b1a0f2f -- GEMINI.md`                 | 変更は2行だけ（36・45行。`--numstat` は追加2・削除2）                                                                           |
| `git diff --stat b1a0f2f`、`git status --short` | 追跡ファイルの変更は文書19ファイル。新規はこの記録1ファイル。ほかは、もとからある `tests/SheetGrip.test.tsx` と `.claude/` だけ |
| `git diff --diff-filter=D --name-only b1a0f2f`  | 空（削除なし）                                                                                                                  |
| 改行コード（`git ls-files --eol`、`file`）      | 今回触ったファイルは修正の前と同じ（`TASKS.md` とこの記録は LF、ほかは CRLF）                                                   |

NOT_RUN（今回の修正の後）：`npm ci`、`npm run build`、`npm run data:validate`、`npm run check:live`、E2E、`pr:guard`（上の「検証結果」の表のこれらの行は、指摘対応の前の時点の結果）。上の表の「語の検索（変えた18ファイル）」と「リンク・パス・コマンド名」も、指摘対応の前の時点の結果で、取り直していない。
