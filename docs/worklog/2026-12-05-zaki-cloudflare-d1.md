# 2026-12-05 ざき（Claude）：Cloudflare Workers ＋ D1 の土台（M2）

## やったこと

- `wrangler`（4.171.0、MIT OR Apache-2.0）を開発依存に追加（exact固定）。
- `wrangler.jsonc`、`worker/`（API）、`migrations/0001_spots.sql`（D1テーブル）、`public/_headers` を追加。
- `/api/spots` と `/api/admin/spots` を D1 で動かす。入出力は今の Vercel 版と同じなので、画面と管理画面は変更なし。
- 管理APIの認証（Bearer トークン＋同一オリジン）、サイズ上限、Zod検証、revision による更新競合の検出を維持。空のDBにだけ初期データを入れ、既存データは上書きしない。
- 手順を `docs/CLOUDFLARE.md` にまとめた。`npm run cf:dev` でローカル起動できる。

## 検証

- `npm run check`：成功（typecheck・lint・format・Vitest 10ファイル74件・build）。`tests/worker.test.ts`（5件）は node:sqlite で D1 を再現して API を確認。
- `npm run cf:dev` 相当（build → `wrangler d1 migrations apply --local` → `wrangler dev`）：成功。`/api/spots` が25件を返す、管理APIの取得・更新（revision 1→2）、静的ファイルのヘッダー、Playwright（390px）で一覧表示を確認。地図タイルは実行環境から外部に出られないため未確認。
- Cloudflare 本番への反映：NOT_RUN（アカウント未作成。承認が必要）
- E2E（`npm run test:e2e`）：NOT_RUN（既存E2Eが新UIとずれているため）

## 残り作業

- Cloudflare アカウント作成と D1 作成（オーナー）。
- Redis → D1 のデータ移行スクリプト（M5）。
- M3：Google / LINE ログイン。
