# LeSpot アーキテクチャ v3

2026-12-12 に、いまのコード（`wrangler.jsonc`・`worker/`・`src/`・`migrations/`・`package.json`）に合わせて書き直しました。公開の手順と API の一覧は [CLOUDFLARE.md](CLOUDFLARE.md)、点検・無料枠・復旧は [OPERATIONS.md](OPERATIONS.md) が正本です。2026-12-05 より前の構成（Vercel ＋ Upstash Redis）は、下の「旧構成」に記録として残しています。

## 構成（2026-12-05 から。Cloudflare Workers ＋ D1）

```mermaid
flowchart TD
 U[利用者ブラウザ] -->|画面 dist/| S[Workers の静的ファイル配信]
 U -->|/api/*| W[Worker lespot<br/>worker/index.ts]
 W --> DB[(Cloudflare D1 lespot)]
 W -->|ログイン| P[Google / LINE]
 U -->|ベクタータイル・フォント・記号画像| G[OpenFreeMap]
 U -->|外部リンクだけ| M[Google / Apple Maps]
 O[運営者] -->|/admin.html と管理キー| W
 C[オーナーの PC<br/>npm run data:register:d1] -->|wrangler d1 execute| DB
```

| 部分         | 使っているもの                                                                                                                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 公開URL      | `https://lespot.zakkolab.com/`（`wrangler.jsonc` の `routes`）。`workers_dev`・`preview_urls` は false                                                                                                         |
| 画面         | `npm run build` の出力 `dist/` を Workers の静的ファイル配信で返す。ヘッダーは `public/_headers`。`/api/*` だけ Worker を先に通す（`run_worker_first`）                                                        |
| 無いファイル | `not_found_handling: "none"`。Worker が、画面の URL には `index.html`、無い `/assets/*` には保存しない 404 を返す（`worker/index.ts` の `serveAsset`）                                                         |
| API          | `worker/index.ts` が入口。スポット（`/api/spots`・`/api/admin/spots`）とログイン（`/api/auth/*`・`/api/auth-providers`）を自分で扱い、残りの `/api/*` を `worker/submissionApi.ts`・`worker/userApi.ts` へ渡す |
| DB           | Cloudflare D1 `lespot`（binding `DB`）。テーブルは `migrations/0001`〜`0005`（下の「D1 のテーブル」）                                                                                                          |
| ログイン     | Better Auth 1.7.29（`worker/auth.ts`）。Google・LINE。秘密の値が未登録の間は `/api/auth/*` が 503（「ログインは準備中です」）                                                                                  |
| 地図         | MapLibre GL JS 6.16.0 ＋ 自前スタイル `public/map-style.json`（OpenFreeMap bright を `npm run map:style` で変換。[DECISIONS.md](DECISIONS.md) の 2026-12-06）。タイル等は `https://tiles.openfreemap.org/`     |
| 公開         | オーナーが手元で `npm run build && npx wrangler deploy`。Workers Builds（GitHub 連携の自動ビルド）は使わない                                                                                                   |
| CI           | `.github/workflows/pr-check.yml`（main への PR ごと。下の「CI」）                                                                                                                                              |

### スポットの公開処理

`src/hooks/useSpots.ts` → `src/data/spotRepository.ts`（`fetch('/api/spots', { cache: 'no-cache' })`）→ `worker/index.ts` の `getSpots` → `worker/spotStore.ts` の `loadStored`（D1 の `spots` を `position` 順に読み、`src/lib/validation.ts` の `parseDataset` で検証）→ `{ schemaVersion: 1, spots }` を返す。

- 同じ Worker インスタンスの中で応答を60秒使い回し、ブラウザへも `Cache-Control: public, max-age=60` を返す。管理画面から保存すると使い回しを消す（別インスタンスでは最大60秒古い）。
- D1 に `dataset_meta` の行が無い（空の DB）ときだけ、`data/bootstrap-spots.json` を1回入れる。行があれば上書きしない。
- D1 を読めないときは 503（`{ error: 'スポットを取得できませんでした' }`）。画面は15秒で取得を打ち切り、失敗の表示と再試行を出す。

### スポットの編集処理

2つの経路があり、どちらも `dataset_meta.revision` の比較（楽観ロック）で、変わったスポットの行だけを書きます。

1. 管理画面：`/admin.html` → `src/admin/Admin.tsx` → `PUT /api/admin/spots`（Bearer の管理キー・同一オリジン・本文2MBまで・Zod 検証）→ `replaceStored`。revision が合わなければ 409。詳しくは [API.md](API.md)。
2. ファイルから：`data/spots/` の1件1ファイル → オーナーの PC で `npm run data:register:d1`（`scripts/register-spots-d1.ts`。`wrangler` のログインを使い、管理キーは使わない）。`--apply` を付けたときだけ、`backups/` へ控えを取ってから1回の `wrangler d1 execute --file` で書く。DB にあってファイルに無いスポットは消さない（管理画面の保存とは違う）（2026-12-12。手順は [ADDING_SPOTS.md](ADDING_SPOTS.md) の「DBへの登録」）。管理キーで管理 API を呼ぶ `npm run data:register` もある。

### 利用者の機能（ログインが要るもの）

口コミ・保存（お気に入り）・アカウント削除は `worker/userApi.ts` ＋ `worker/userContent.ts`、利用者のスポット投稿は `worker/submissionApi.ts` ＋ `worker/submissions.ts`。閲覧はログイン不要。書き込みは同一オリジンからだけ受け付け、本文は `Content-Length` と文字数の両方で20,000まで（`worker/http.ts` の `MAX_USER_BODY`。超えると413）。繰り返しの書き込みは `worker/limiter.ts`（インスタンス内のメモリで数える。厳密な上限ではない）で止める。API の一覧と件数の決まりは [CLOUDFLARE.md](CLOUDFLARE.md)。

### D1 のテーブル

| マイグレーション                    | テーブル                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------- |
| `0001_spots.sql`                    | `dataset_meta`（1行。revision・write_token・updated_at）、`spots`（`data` に Spot の JSON） |
| `0002_auth.sql`                     | Better Auth のテーブル（`scripts/auth-schema.ts` で生成）                                   |
| `0003_drop_unused_spot_indexes.sql` | `spots` の使っていない索引を外す（書き込み行数を減らすため）                                |
| `0004_user_content.sql`             | `favorites`、`reviews`、`review_reports`                                                    |
| `0005_submissions.sql`              | `submissions`、`submission_votes`                                                           |

本番 D1 への適用はオーナーが `npx wrangler d1 migrations apply lespot --remote` で行う（[OPERATIONS.md](OPERATIONS.md)）。

### 地図と検索

`src/app/App.tsx` が検索条件と選択中のスポットを持ち、`MapView`（`src/components/map/MapView.tsx`。`React.lazy` で別のファイルに分けて読む）へ渡す。地図は最初の表示から読み込む。スタイルは同じオリジンの `/map-style.json` で、画面の中では書き換えない。スタイルが読めなくても帰属表示は `customAttribution` で出す。タイル用に `https://tiles.openfreemap.org` への preconnect を1つだけ入れる（`vite.config.ts`・`scripts/mapPreload.ts`）。PC は一覧＋地図、スマホは地図＋下のシート。UI の決まりは [design.md](../design.md)。

### 現在地（GPS）

現在地ボタン・検索条件の「現在地から探す」を押したときだけ要求する（`src/hooks/useGeolocation.ts`）。位置は画面のメモリだけに持ち、API・URL・ストレージ・外部地図リンクの origin には入れない。

### ローカルで動かす

- 今の構成：`npm run cf:dev`（ビルド → ローカルの D1 にマイグレーション → `wrangler dev`、`http://localhost:8787`）。手順は [CLOUDFLARE.md](CLOUDFLARE.md)。
- `npm run dev`・`npm run start` は旧構成の `server.ts`（Express ＋ `api/`）を動かす。`KV_REST_API_URL` が無いときは `data/bootstrap-spots.json` を入れたメモリの DB で動く（`server/database.ts`）。ログイン・口コミ・投稿の API は無い。

### CI

`.github/workflows/pr-check.yml` が main への PR ごとに3つのジョブを動かす：`guard`（`scripts/pr-guard.ts`。削除・巻き戻し・作業ブランチの確認）、`check`（`npm ci` → `npm run spots:check` → `npm run check`）、`e2e`（`npm run build` → Playwright の Chromium で E2E。2026-12-12、PR #54）。詳しくは [TEST_PLAN.md](TEST_PLAN.md)。

### ファイルストレージ

画像などを置く仕組み（R2 など）は使っていない。Spot のスキーマには `photos`（HTTPS か `/photos/...`）の項目があるが、置き場所は決めていない（未確認）。

## 旧構成（2026-12-05 まで。Vercel ＋ Upstash Redis、旧サイト用の記録）

下は 2026-10-24〜2026-12-05 の構成と、道路だけの地図（2026-12-06 に置き換え）の記録です。旧サイト `https://lespot-lac.vercel.app/` はこの構成のまま動いています（止める時期はオーナーの判断待ち。[OPERATIONS.md](OPERATIONS.md) の「旧サイト」）。コードは `api/`・`server/`・`server.ts`・`vercel.json`、手順は [VERCEL_DEPLOYMENT.md](VERCEL_DEPLOYMENT.md)・[DB_OPERATIONS.md](DB_OPERATIONS.md) に残しています。

### 旧構成の図

```mermaid
flowchart TD
 U[利用者ブラウザ] -->|ページ| V[Vercel 静的配信]
 U -->|GET /api/spots| R[Vercel Node.js Function]
 R -->|Upstash REST| DB[(Upstash Redis)]
 U -->|地図スタイル・ベクタータイル| G[OpenFreeMap]
 U -->|外部地図| M[Google / Apple Maps]
 O[運営者] -->|認証付き管理画面| A[Vercel Admin Function]
 A -->|認証 + 比較更新| DB
 B[初回の確認済み2件] -->|SET NXのみ| DB
```

### 旧構成の公開処理

`src/data/spotRepository.ts` → `GET /api/spots` →
`server/database.ts` → Upstash Redis → Zodで検証したJSON。

CSVからのデプロイ時生成や`public/spots.json`は廃止しました。
DBが空の場合だけ、`data/bootstrap-spots.json`を初期登録します。
既存DBは上書きされません。DB障害時はHTTP 503を返します。

### 旧構成の編集処理

`/admin.html` → `src/admin/Admin.tsx` →
`/api/admin/spots` → Bearer認証・Origin検査・Zod検証 →
Redis上の楽観的比較更新（Lua EVAL）。
保存に成功するとrevisionを増やして配信します。

### 旧構成の地図と検索

`src/app/App.tsx`が検索条件と選択中のスポットを保持し、
MapLibre GL JSの`MapView`に渡します。OpenFreeMap Positronスタイルを読み込み、
`roadOnlyMapStyle`で背景と道路レイヤー以外を描画前に除外します。
APIキー・アカウントは不要で、タイルリクエストはブラウザから直接送信します。
初回表示から地図が主役です。
PCは一覧＋地図、スマホは地図＋検索/結果シートです。
GPSは許可制で、DBに送信しません。

### 旧構成のファイルストレージ

Vercel Blobは接続済みですが、画像等の必要性が確定するまで
アプリのデータ経路に含めません。施設の構造化データを二重管理しません。
