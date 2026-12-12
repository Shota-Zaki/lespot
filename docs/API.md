# API

2026-12-12 に、いまのコード（`worker/index.ts`・`worker/http.ts`・`worker/userApi.ts`・`worker/submissionApi.ts`・`src/data/spotRepository.ts`）に合わせて書き直しました。API は Cloudflare Worker `lespot` が `/api/*` で返します（[ARCHITECTURE.md](ARCHITECTURE.md)）。口コミ・お気に入り・アカウント・投稿の API の一覧と件数の決まりは [CLOUDFLARE.md](CLOUDFLARE.md) の表が正本で、ここではスポットの API と共通の決まりを書きます。

## 共通

- エラーは `{ "error": "<日本語の文>" }` の JSON。API の応答には `X-Content-Type-Options: nosniff` を付け、`Cache-Control` は `no-store`（`worker/http.ts` の `apiHeaders`）。例外は `GET /api/spots`・`GET /api/reviews`・`GET /api/submissions` の公開の応答で、`public, max-age=60`。
- 決まっていないパスの `/api/*` は 404（`見つかりません`）、決まったパスでも許していないメソッドは 405。
- 管理 API（`/api/admin/*`）は `Authorization: Bearer <管理キー>` が要る。管理キーは Worker の秘密の値 `LESPOT_ADMIN_TOKEN`（値はここに書かない）。未登録なら、どのキーでも 401。比べるときは両方の SHA-256 を全バイト比べる。違う値の Bearer が同じ送信元 IP から1時間に10回（仮）あると、その1時間は Bearer の要求に 429（2026-12-12〜。ヘッダーが無い要求は数えず 401 のまま。[CLOUDFLARE.md](CLOUDFLARE.md) の「管理キーの失敗の制限」）。
- ログインが要る API は Better Auth のセッションで確かめる（`worker/session.ts`）。書き込み（`worker/http.ts` の `writer`）は、`Origin` が同じオリジンのときだけ受け付け（違えば 403）、Cookie のキャッシュを使わず D1 のセッションを確かめる。読み込みは Cookie のキャッシュ（5分）を使うことがある。

## スポット

### `GET /api/spots`（ログイン不要）

- 200：`{ "schemaVersion": 1, "spots": [...] }`。項目は [DATA_MODEL.md](DATA_MODEL.md)。D1 の `spots` を `position` 順に読み、`parseDataset` で検証してから返す。
- `Cache-Control: public, max-age=60`。同じ Worker インスタンスの中でも60秒使い回す（管理画面から保存すると消す）。
- 空の D1（`dataset_meta` の行が無い）では、先に `data/bootstrap-spots.json` を1回だけ入れてから返す。
- D1 を読めない・検証に通らない：503 `スポットを取得できませんでした`。

画面（`src/data/spotRepository.ts`・`src/hooks/useSpots.ts`）は、同じオリジンへ `cache: 'no-cache'` で取りに行き、`parseDataset` で全体を検証する。200 以外、ネットワークの失敗、15秒で打ち切り、壊れた JSON、未知の版、検証に通らないデータは、どれもエラーとして再試行のボタンを出す。0件は正常として「掲載スポットを確認中です」を出し、条件に合うものが0件のときと分ける。サービスワーカーやオフラインのキャッシュは無い。

### `GET /api/admin/spots`（管理キー）

- 200：`{ "revision": <数>, "data": { "schemaVersion": 1, "spots": [...] } }`。
- 401 `認証が必要です`、503 `DB読み込みに失敗しました`。

### `PUT /api/admin/spots`（管理キー）

本文：`{ "revision": <いま読んでいる revision>, "data": { "schemaVersion": 1, "spots": [...] } }`。スポットは全件を送る（送らなかったスポットは消える）。

確かめる順番と応答：

1. 管理キー → 違えば 401 `認証が必要です`。
2. `Origin` が同じオリジン → 違う・無ければ 403 `不正な送信元です`。
3. 本文の大きさ：`Content-Length`（バイト）と本文の文字数のどちらかが 2,000,000 を超えれば 413 `データが大きすぎます`（`worker/index.ts` の `MAX_ADMIN_SPOTS_BODY`。2026-12-12。スキーマの上限500件で約1MB、158件で約309KBの見込みから）。
4. JSON と `revision`（安全な整数）→ 不正なら 400 `入力内容が不正です。必須項目や日付を確認してください`（`worker/index.ts` の `adminPut`）。
5. D1 の `dataset_meta.revision` と比べる → 違えば 409 `更新競合です。再読込してください`（ここから `worker/spotStore.ts` の `replaceStored`）。
6. `data` を `datasetSchema` で検証 → 通らなければ 400（4 と同じ文）。
7. 1回の `db.batch` で revision を1つ上げ、変わったスポットの行だけを書く・消す。先頭の revision の `UPDATE` が1行も変えなかったとき（ほかの保存と同時になったとき）は、後の書き込みも効かず 409（5 と同じ文）。200：保存後の `{ revision, data }`。D1 の失敗は 503 `保存できませんでした`。

同じ書き方（revision を上げ、変わった行だけを書く）で、オーナーの PC から `npm run data:register:d1` も D1 へ直接書きます（API を通らない。[ADDING_SPOTS.md](ADDING_SPOTS.md) の「DBへの登録」）。ただし、DB にあってファイルに無いスポットは消しません（全件を送って、送らなかったスポットを消す管理画面の保存とは違う）。

## ログイン

- `GET /api/auth-providers`：`{ "google": <真偽>, "line": <真偽> }`。設定済みのログイン方法だけ true（秘密の値は返さない）。ログインが使えない設定なら両方 false。
- `/api/auth/*`：Better Auth（`worker/auth.ts`）。使えない設定の間は 503 `ログインは準備中です`。応答には `Cache-Control: no-store` を付ける。

## 利用者の機能

口コミ（`/api/reviews`）・お気に入り（`/api/favorites`）・アカウント削除（`/api/account`）・管理用の口コミ（`/api/admin/reviews`）・投稿（`/api/submissions`）・管理用の投稿（`/api/admin/submissions`）は [CLOUDFLARE.md](CLOUDFLARE.md) の表のとおり。本文は `Content-Length` と文字数の両方で20,000まで（超えると413。`worker/http.ts` の `MAX_USER_BODY`）。回数を超えると429。

- 投稿の確認・報告（`POST /api/submissions/:id/confirm`・`/report`）と口コミの通報（`POST /api/reviews/:id/report`）は、作成から24時間（仮。`src/lib/userContentRules.ts` の `MIN_ACCOUNT_AGE_HOURS`）以上たったアカウントだけ（2026-12-12〜、要件書6章・14章）。24時間未満・作成日時が分からない・未来のアカウントは 403 `{ "error": "確認・報告・通報は、アカウントを作ってから24時間たつとできます。時間をおいてください" }`。作成日時は Better Auth のセッションの `user.createdAt`（本文・ヘッダーからは取らない）。判定は送信元とログインの確認の後、利用者ごとの回数制限と D1 の前（断った要求は回数に数えず、票も増えない）。

## 回数制限・HSTS・https への転送（2026-12-12）

- 書き込み（`/api/*` の GET・HEAD 以外。`/api/auth/*` と `/api/admin/*` を除く）は送信元 IP ごと（IPv6 は /64 ごと）に60秒で60回、`/api/admin/*`（すべてのメソッド）は60秒で30回まで（仮。拠点ごとのおおよその上限）。超えると、ログインや管理キーを確かめる前に 429 `{ "error": "短い時間に送信が多すぎます。しばらく待ってからもう一度お試しください" }`（`Cache-Control: no-store`）。詳しくは [CLOUDFLARE.md](CLOUDFLARE.md) の「回数制限と HSTS」。
- Worker の中で受け止めそこねた例外は、記録して 500 `{ "error": "処理できませんでした" }`（HSTS 付き）を返す。
- Worker の応答には `Strict-Transport-Security: max-age=31536000` が付く。
- Worker に http で来た要求（手元を除く：ホストが `localhost`・`127.0.0.1`・`[::1]` か、送信元がループバック・プライベートアドレス）は、同じパス・クエリの https へ転送する（GET・HEAD は 301、それ以外はメソッドと本文を保つ 308）。

## 旧：静的データ配信契約（2026-10-24 より前の記録）

下は `public/spots.json` を配信していた時期の記述で、もう使っていません。

独自APIはない。`GET /spots.json` が唯一のアプリ用データ取得。200 JSON `{schemaVersion:1, spots:[...]}` をZodで全体検証する。フィールドはDATA_MODEL参照。

非200、ネットワーク失敗、15秒timeout、不正JSON、未知版、不正データはerrorとして再試行を提供する。0件は正常データとし「掲載スポットを確認中」を表示。条件一致0件とは区別する。

同一originのみ取得。fetchはcache:no-cache、Vercelのvercel.jsonでもspots.jsonをno-cacheとする。サービスワーカーやオフラインキャッシュは設けない。以前の写真・公開Worker APIは廃止しGit履歴へ保存。
