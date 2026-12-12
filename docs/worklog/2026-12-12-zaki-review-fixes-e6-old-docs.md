# 前の構成の時期の文書の整理（改善案 E6）

日付：2026-12-12　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

オーナーが 2026-12-12 に改善案 E を推奨案（E6 は `docs/UI_UX.md`・`docs/FREE_MVP_STRATEGY.md` の削除を含む）で進めることを承認。計画は改善案 E の E6。E5（登録手順の一本化）の commit の上に作った。文書だけの変更。

## やったこと

| ファイル                     | 操作     | 内容                                                                                                                                                                                                                                                 |
| ---------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/UI_UX.md`              | **削除** | 下の「削除の理由」                                                                                                                                                                                                                                   |
| `docs/FREE_MVP_STRATEGY.md`  | **削除** | 下の「削除の理由」                                                                                                                                                                                                                                   |
| `docs/DATA_OPERATIONS.md`    | 変更     | 題を「旧サイトのデータ運用（記録）」に。先頭に、旧サイト（Vercel ＋ Upstash Redis）の記録であることと、現行の正本（`ADDING_SPOTS.md`・`OPERATIONS.md`・`CLOUDFLARE.md`）へのリンクを書いた注記を足した。2026-12-07 の注記と本文は変えていない        |
| `docs/RESEARCH_AND_COSTS.md` | 変更     | 先頭に注記だけ（選定は要件書10章・DECISIONS 2026-12-05／12-06 が置き換えた。ライセンス・出典の調査は今も参照できる）                                                                                                                                 |
| `docs/VERIFICATION.md`       | 変更     | 先頭に注記だけ（日付つきの節は当時の記録。今の点検は `OPERATIONS.md`、テストは `TEST_PLAN.md`。I-19 の計測手順は今も使う）                                                                                                                           |
| `docs/README.md`             | 変更     | `FREE_MVP_STRATEGY.md` の項目を削除。24行の文から `FREE_MVP_STRATEGY`・`UI_UX` を外し「それぞれ先頭に注記があります」を足した。`DATA_OPERATIONS.md` の説明を「旧サイト（Upstash Redis）のデータ運用の記録」に（`UI_UX.md` の項目はもともと無かった） |
| `AI_WORK_STATE.md`           | 変更     | 先頭の「2026-12-07 現在の状態（ざき／Claude）」の節だけを「2026-12-12 現在の状態」に書き直した。下の古い記録は変えていない                                                                                                                           |
| `TASKS.md`                   | 変更     | I-23 にざきの状態の行を1行足した（既存の行は変えていない）                                                                                                                                                                                           |
| `NEXT_WORK.md`               | 変更     | ざきの節の候補1（I-23 の2本目）の「残り」から、片付いた5つの文書を外した                                                                                                                                                                             |

`design.md` のバスターミナルの記述と `docs/DECISIONS.md`（2026-12-06）のずれは、計画どおり今回扱っていない（I-23 の残り）。

## 削除の理由（PR 本文に書く。`allow-removal` ラベルを付ける）

- `docs/UI_UX.md`（9行、英語）：「現行の仕様は design.md」と、2026-10-24 の地図中心の画面への変更、2026-10-28 の「道路だけの地図」の記録だけ。画面の仕様は `design.md`、地図の見た目は `docs/DECISIONS.md`（2026-10-27・2026-12-06）にあり、「道路だけ」の記述は今の地図（bright ベース、地名・施設あり）と矛盾していた。
- `docs/FREE_MVP_STRATEGY.md`（7行）：Vercel Hobby、Sheets → CSV → 静的 JSON、「Cloudflare 案は未配信のまま置換」という 2026-10-21 時点の方針で、要件書 v3 の10章と `docs/DECISIONS.md` の 2026-12-05（Cloudflare Workers ＋ D1）と矛盾していた。残っていた原則（架空データや設計だけを完成扱いしない）は `AGENTS.md` にある。
- どちらも経緯は Git の履歴に残る。
- 旧構成の文書の決まり（`AGENTS.md`：`docs/VERCEL_DEPLOYMENT.md`・`docs/DB_OPERATIONS.md` は旧サイトが止まるまで消さない）に当たらない。旧サイト用の `docs/DATA_OPERATIONS.md` は、同じ趣旨で消さずに「記録」と明記して残した。

### 参照の確認

- 削除の前に、リポジトリ全体（`.github/`・`scripts/`・`tests/`・`.claude/skills/` を含む、全種類のファイル）を `UI_UX`・`FREE_MVP_STRATEGY` で grep した。参照は `docs/README.md` と `docs/FREE_MVP_STRATEGY.md` 自身、`docs/worklog/` の過去の記録2件（`2026-12-07-zaki-docs-sync.md`・`2026-12-12-zaki-docs-sync-2.md`）だけ。`scripts/pr-guard.ts`・テストからの参照は無い。
- 過去の作業記録は書き換えない決まりなので、そのままにした（どちらもファイル名を文中に書いているだけで、リンクではない）。

## 検証

| コマンド                                                                                                         | 結果                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `grep -rn "UI_UX.md\|FREE_MVP_STRATEGY.md" --include=*.md . \| grep -v node_modules \| grep -v "docs/worklog/"`  | 0件（`.claude/plans/` の計画を除く）                                                                                                                                                                                                                                           |
| `UI_UX`・`FREE_MVP_STRATEGY` の全種類のファイルの grep（node_modules・.git・dist・.claude・docs/worklog を除く） | 0件                                                                                                                                                                                                                                                                            |
| 相対リンクの確認（一時的なスクリプト。リポジトリの `*.md` の `](相対パス)` の先が存在するか。commit していない） | 161ファイル。Git で管理している文書の切れたリンクは0件（切れていたのは、commit しない `.claude/plans/20261207-docs-sync.md` の相対パスだけ。今回の変更とは関係ない）                                                                                                           |
| `git diff -U0 docs/DATA_OPERATIONS.md docs/RESEARCH_AND_COSTS.md docs/VERIFICATION.md`                           | DATA_OPERATIONS は1行目の題の変更と注記の追加だけ、ほかの2つは注記の追加だけ                                                                                                                                                                                                   |
| `git diff AI_WORK_STATE.md TASKS.md NEXT_WORK.md`                                                                | ざきの節・行だけ（ほかの人の行の削除・変更なし）                                                                                                                                                                                                                               |
| `npm run check`                                                                                                  | 終了コード 0（58ファイル・2774件 成功、ビルド成功）                                                                                                                                                                                                                            |
| `npm run pr:guard -- origin/main <commit> [--allow-removal] --branch suzaki`                                     | ラベルなしでは3件の削除（この PR の2件と、E5 の `scripts/register-prepared-spots.ts`）で止まり、`--allow-removal` 付きで「PRチェックOK」（commit 前の内容の一時的な commit に対して実行。比較は origin/main からなので、まだ main に入っていない E2・E3・E5 の変更も数に入る） |
| `npx playwright test`                                                                                            | NOT_RUN（文書だけの変更のため）                                                                                                                                                                                                                                                |

## 残り作業

- PR の作成（E2・E3・E5 を出した後）。PR に削除の理由と `allow-removal` ラベル。CI の `pr:guard` が緑になることを確かめる。
- I-23 の残り：`design.md` のバスターミナルの記述と `docs/DECISIONS.md`（2026-12-06）のずれ。
