# 静的データ配信契約

> 2026-12-07 注記：下は静的JSONを配信していた時期の記述で、`/spots.json` の JSON はもう配信していません。現行の API（`/api/spots`、管理、ログイン、口コミ、お気に入り、投稿）は [CLOUDFLARE.md](CLOUDFLARE.md) の表が正です。本文の書き直しは `TASKS.md` の I-23 の残りです。

独自APIはない。`GET /spots.json` が唯一のアプリ用データ取得。200 JSON `{schemaVersion:1, spots:[...]}` をZodで全体検証する。フィールドはDATA_MODEL参照。

非200、ネットワーク失敗、15秒timeout、不正JSON、未知版、不正データはerrorとして再試行を提供する。0件は正常データとし「掲載スポットを確認中」を表示。条件一致0件とは区別する。

同一originのみ取得。fetchはcache:no-cache、Vercelのvercel.jsonでもspots.jsonをno-cacheとする。サービスワーカーやオフラインキャッシュは設けない。以前の写真・公開Worker APIは廃止しGit履歴へ保存。
