# Cloudflare Workers ＋ D1（2026-12-05、M2）

要件書v3 10章の決定に沿った公開先の構成です。2026-12-05に `https://lespot.zakkolab.com/` で公開しました。旧サイト（`lespot.ai.studio`、Vercel）は止めずに残しています。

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
4. `npx wrangler secret put LESPOT_ADMIN_TOKEN` で管理用トークンを登録する。【未。登録するまで管理APIは401で閉じている】
5. スポットをD1へ入れる。【2026-12-05 済：空のD1への初期投入（`data/bootstrap-spots.json`。`data/spots/` の25件と同じ内容）で入れた。Redisの2件はこの25件に含まれる】
6. `npm run build && npx wrangler deploy` で公開する。【2026-12-05 済：`lespot.zakkolab.com`（`wrangler.jsonc` の `routes`）。`workers.dev` のURLは出していない】

### 公開後の確認と、元に戻す方法

- 確認：`/` が200、`/api/spots` が25件、`/api/admin/spots` が認証なしで401、`/api/auth-providers` が `{"google":false,"line":false}`（ログインは準備中の表示）。
- 前の版に戻す：`npx wrangler rollback`（直前のデプロイに戻る。D1の中身は戻らない）。
- 公開を止める：`wrangler.jsonc` の `routes` を外してデプロイするか、Cloudflareの画面でWorkerのドメインを外す。旧サイトは残してあるので、URLの案内を戻せば閲覧は続けられる。
- D1を前の状態に戻す：D1のTime Travel（`npx wrangler d1 time-travel restore lespot --timestamp=<戻したい時刻>`。無料枠で戻せるのは過去7日。この手順は未実施で、実行前にオーナーの承認が必要）。
- `zakkolab.com` のゾーンではCloudflare Web Analyticsのスクリプトが自動で差し込まれるが、CSP（`script-src 'self'`）で読み込みを止めている。ブラウザのコンソールにエラーが1件出るのはこのため。計測を使うかはオーナー判断（使うならCSPとプライバシーポリシーを直す）。

## ログイン（Google / LINE、M3・I-28）

`worker/auth.ts`（Better Auth 1.7.29）。テーブルは `migrations/0002_auth.sql`（`scripts/auth-schema.ts` で生成）。ログインAPIは `/api/auth/*`、画面のボタン表示用に `/api/auth-providers`（設定済みの方法だけ true を返す）。

- 閲覧はログイン不要のまま。秘密の値が未設定なら、アカウント画面は「ログインは準備中」と表示する。
- LINE からはメールアドレスを受け取らない（`openid profile` のみ）。IPアドレスは保存しない。OAuthのトークンは暗号化して保存する。
- 別のログイン方法同士（Google と LINE）は自動で結び付けない。

### オーナーが行うこと（秘密の値は Git・チャットに書かない）

1. **Google**：Google Cloud Console で OAuth クライアント（ウェブアプリケーション）を作る。承認済みのリダイレクトURIに `https://<公開ドメイン>/api/auth/callback/google` を入れる。
2. **LINE**：LINE Developers で LINE Login チャネルを作る。コールバックURLに `https://<公開ドメイン>/api/auth/callback/line` を入れる。
3. 次の値を `npx wrangler secret put <名前>` で登録する：`BETTER_AUTH_SECRET`（32文字以上のランダム文字列）、`BETTER_AUTH_URL`（`https://<公開ドメイン>`）、`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`、`LINE_CHANNEL_ID`、`LINE_CHANNEL_SECRET`。
4. `npx wrangler d1 migrations apply lespot --remote` で `0002_auth.sql` を本番D1に適用する。

ローカルでは `.dev.vars` に同じ名前で書けば動く（実際のログインには本物のクライアントIDと `http://localhost:8787/api/auth/callback/...` の登録が必要）。

## お気に入り・口コミ・アカウント削除（I-29〜I-31）

テーブルは `migrations/0004_user_content.sql`（`favorites`、`reviews`、`review_reports`）。処理は `worker/userApi.ts`（入口）と `worker/userContent.ts`（D1の読み書き）。

| API                                     | ログイン | 内容                                                                     |
| --------------------------------------- | -------- | ------------------------------------------------------------------------ |
| `GET /api/reviews?spotId=`              | 不要     | 公開中の口コミ（新しい順に50件まで）。利用者のIDやメールは返さない       |
| `POST /api/reviews`                     | 必要     | 口コミを書く。400文字まで、1人1スポット1件、1時間に5件まで               |
| `GET /api/reviews/mine`                 | 必要     | 自分の口コミのID・スポット・非公開かどうか（「自分の口コミを消す」用）   |
| `DELETE /api/reviews/:id`               | 必要     | 自分の口コミを消す                                                       |
| `POST /api/reviews/:id/report`          | 必要     | 通報。別々の3人から通報されたら、運営者が判断するまで非公開にする        |
| `GET /api/favorites`                    | 必要     | 保存済みの場所                                                           |
| `PUT /api/favorites`                    | 必要     | `{ add, remove }` をまとめて反映。1人200件まで                           |
| `DELETE /api/account`                   | 必要     | アカウントと本人のデータ（口コミ・通報・お気に入り・ログイン情報）を消す |
| `GET /api/admin/reviews`                | 管理キー | 通報された口コミと非公開の口コミ                                         |
| `PUT` / `DELETE /api/admin/reviews/:id` | 管理キー | 非公開・公開に戻す・削除                                                 |

- 書き込みは同一オリジンからの送信だけを受け付け、ログインはCookieのキャッシュを使わずD1で確かめる（ログアウト済み・削除済みのアカウントを通さない）。
- 件数や文字数の決まり（400文字、1時間5件、通報3人、お気に入り200件）は仮置き。変えるときは `worker/userContent.ts` の定数を直す。
- 書き込みの繰り返しを止める回数制限がある（口コミの投稿は1時間に10回まで試せる、お気に入りの追加・削除は1時間に600件まで、通報は1時間に30回まで。超えると429）。`worker/limiter.ts` がインスタンス内のメモリで数え、D1は使わない。Workerは複数のインスタンスで動くことがあるので、厳密な上限ではない。
- 本番D1には `npx wrangler d1 migrations apply lespot --remote` で `0004_user_content.sql` を適用する（オーナーが行う。`0002_auth.sql` が先に必要）。

## 利用者のスポット投稿（I-32）

テーブルは `migrations/0005_submissions.sql`（`submissions`、`submission_votes`）。処理は `worker/submissionApi.ts`（入口）と `worker/submissions.ts`（D1の読み書き）。画面と共通の決まり（確認3人、文字数、場所の範囲）は `src/lib/submissionRules.ts`。

**`0005_submissions.sql` は本番D1に未適用（2026-12-05時点）。オーナーの承認後に `npx wrangler d1 migrations apply lespot --remote` で適用する。** 適用とデプロイの前は、本番の `/api/submissions` は使えない（画面は投稿のピンを出さないだけで、ほかの機能は動く）。

| API                                 | ログイン | 内容                                                                                      |
| ----------------------------------- | -------- | ----------------------------------------------------------------------------------------- |
| `GET /api/submissions`              | 不要     | 公開済みの投稿（新しい順に500件まで）。利用者のIDは返さない。インスタンス内で60秒使い回す |
| `GET /api/submissions/pending`      | 必要     | 確認待ちの投稿と自分の投稿（新しい順に50件まで）。自分の投稿か、自分の票、確認の数つき    |
| `POST /api/submissions`             | 必要     | 投稿する。名前・種類・緯度経度・料金・メモだけ。写真・URLは受け付けない                   |
| `POST /api/submissions/:id/confirm` | 必要     | 「この場所は正しい」。投稿者を除く別々の3人で公開                                         |
| `POST /api/submissions/:id/report`  | 必要     | 「間違っている」。別々の3人で非公開（運営者が判断する）                                   |
| `DELETE /api/submissions/:id`       | 必要     | 自分の投稿を取り消す（状態を問わない）                                                    |
| `GET /api/admin/submissions`        | 管理キー | すべての投稿（新しい順に200件まで）と、確認・報告の数                                     |
| `POST /api/admin/submissions/:id`   | 管理キー | `{ "action": "publish" \| "hide" \| "delete" }`。公開は運営者の承認1件でできる            |

- 同じ人は1つの投稿に1票（確認か報告のどちらか。押し直すと上書き）。本人の投稿には票を入れられない（403）。
- 票を入れる・数える・状態を切り替えるは、1つのトランザクション（`db.batch`）の中の条件付き `UPDATE` で行う。同時に押されても数え間違えない。
- 投稿は出典・確認日を持たない。運営者のスポット（`spots`）には混ぜず、画面では別のピンで「利用者の投稿です。運営者は内容を確認していません」と出す。「確認済み」とは表示しない。
- 投稿の場所は地図の中心の座標で、現在地（GPS）は使わない。
- 回数や件数の決まりは仮置き（要件書で決まっていない）：報告3人で非公開、名前60文字、メモ200文字、投稿は1時間に5件、確認・報告は合わせて1時間に60回、確認待ちは1人20件まで。変えるときは `src/lib/submissionRules.ts` と `worker/submissions.ts` の定数を直す。
- 1回の操作でのD1の読み書き：公開一覧は60秒に1回だけ読む（索引 `submissions_status_created`）。投稿は読み1回（本人の確認待ちの数、索引 `submissions_user`）＋書き1行。票は読み1回＋1つのトランザクション（票1行、切り替え時だけ投稿1行）。
- アカウント削除（`DELETE /api/account`）で、本人の投稿・票と、本人の投稿に付いた票も消える。
- 公開済みスポットの内容修正を3人確認で反映する件（要件書6章の仮定）は未実装。

## 無料枠を節約するための決まり（2026-12-05 オーナー指示）

オーナー方針：「ビルドやDB更新数をできるだけ最小限に抑える」。

- **ビルド・公開**：Workers Builds（GitHub連携の自動ビルド）は使わない。公開は手元で `npm run build && npx wrangler deploy` を、まとまった変更のときだけ行う。PRごとの確認はGitHubのCIで行い、Cloudflare側ではビルドしない。
- **D1の読み込み**：`/api/spots` は同じWorkerインスタンス内で60秒使い回し、ブラウザにも `max-age=60` を返す。管理画面から保存すると使い回しを消す（別インスタンスでは最大60秒古い内容が出る）。
- **D1の書き込み**：管理画面の保存は、変わったスポットだけを書き換える（変更なしなら revision の1行だけ）。使っていない索引は外した（`0003_drop_unused_spot_indexes.sql`）。索引は書き込み行数を増やすので、必要になってから足す。
- **ログイン**：セッションはCookieに5分キャッシュし、その間はD1を読まない。セッションの更新書き込みは1日1回まで。ログイン状態はアカウント画面を開いたときだけ確認する。
- **口コミ**：画面で「口コミを見る」を押したときだけ読む。公開応答はスポットごとに同じWorkerインスタンス内で60秒使い回し、ブラウザにも `max-age=60` を返す。ログイン中の画面は、書いた直後に古い一覧を出さないよう、ブラウザの保存分を使わずに取りに行く（Worker側の60秒の使い回しは効くので、D1の読み込みは増えない）。
- **お気に入り**：ログインしていない間は端末内だけに保存し、D1を使わない。ログイン状態は、ログインしたことがある端末だけ起動時に確かめる。
- 新しい機能でも、1リクエストあたりのD1の読み書き行数を意識し、一覧の全件読み込みや毎回の書き込みを避ける。

## 無料枠

無料枠（2026-12-05 時点）：Workers は1日10万リクエスト、D1 は5GB・書き込み1日10万行。無料枠を超えると止まるだけで課金はされない。
