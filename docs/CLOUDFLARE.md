# Cloudflare Workers ＋ D1（2026-12-05、M2）

要件書v3 10章の決定に沿った新しい公開先の構成です。移行が終わるまでは、本番は今の Vercel ＋ Upstash Redis のままです。

## 構成

| ファイル                    | 役割                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------- |
| `wrangler.jsonc`            | Worker・静的ファイル（`dist/`）・D1 の設定。`/api/*` だけ Worker を通す                           |
| `worker/index.ts`           | API の入口。`GET /api/spots`、`GET/PUT /api/admin/spots`（Vercel 版と同じ入出力）                 |
| `worker/spotStore.ts`       | D1 の読み書き。空のDBにだけ `data/bootstrap-spots.json` を1回入れる。更新は revision で楽観ロック |
| `migrations/0001_spots.sql` | D1 のテーブル（`dataset_meta`、`spots`）                                                          |
| `public/_headers`           | 静的ファイルのセキュリティヘッダー（`vercel.json` と同じ）                                        |

画面側（`src/`）は変更なしで、そのまま `/api/spots` を読みます。

## ローカルで動かす（アカウント不要）

```sh
npm ci
echo "LESPOT_ADMIN_TOKEN=好きな文字列" > .dev.vars   # .dev.vars はCommitしない
npm run cf:dev                                      # ビルド → ローカルD1作成 → http://localhost:8787
```

ローカルのD1は `.wrangler/` に保存されます（Commitしない）。

## 本番に出すまでにオーナーが行うこと（承認が必要）

1. Cloudflare の無料アカウントを作る（Workers Free プラン。有料プランにはしない）。【2026-12-05 済】
2. `npx wrangler login` → `npx wrangler d1 create lespot` を実行し、表示された `database_id` を `wrangler.jsonc` に入れる。【2026-12-05 済：`lespot`】
3. `npx wrangler d1 migrations apply lespot --remote` でテーブルを作る。【2026-12-05 済】
4. `npx wrangler secret put LESPOT_ADMIN_TOKEN` で管理用トークンを登録する。
5. Redis の本番データを D1 へ移す（M5 で手順とスクリプトを用意する）。
6. `npm run build && npx wrangler deploy` で公開する。

無料枠（2026-12-05 時点）：Workers は1日10万リクエスト、D1 は5GB・書き込み1日10万行。無料枠を超えると止まるだけで課金はされない。
