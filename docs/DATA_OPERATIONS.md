# 旧サイトのデータ運用（記録）

> 2026-12-12 注記：この文書は旧サイト（Vercel ＋ Upstash Redis）の時期の記録で、旧サイトが止まるまで残しています。今の手順ではありません。現行の正本は、スポットの追加・DBへの登録が [ADDING_SPOTS.md](ADDING_SPOTS.md)、稼働点検・バックアップ・復旧が [OPERATIONS.md](OPERATIONS.md)、構成と公開の手順が [CLOUDFLARE.md](CLOUDFLARE.md) です。

> 2026-12-07 注記：下の「Upstash Redisを正本」は旧サイトの話です。現行の正本は Cloudflare D1 で、スポットの追加は [ADDING_SPOTS.md](ADDING_SPOTS.md)、バックアップ・復旧は [OPERATIONS.md](OPERATIONS.md) です。

2026-10-24からLeSpotは**CSV管理を廃止し、Upstash Redisを正本**とします。

現行の管理・バックアップ・復旧手順は
[DB_OPERATIONS.md](DB_OPERATIONS.md)に移動しました。

初期移行用スナップショットは`data/bootstrap-spots.json`です。
`public/spots.json`は公開配信から削除済みで、実際のスポットは
`GET /api/spots`経由でRedisから取得します。

以前のSheets / CSV運用手順と、CSVの変換コード（`scripts/csv.ts`など）はGit履歴に残しています（2026-12-05削除）。
