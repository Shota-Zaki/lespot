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

## 無料枠を節約するための決まり（2026-12-05 オーナー指示）

オーナー方針：「ビルドやDB更新数をできるだけ最小限に抑える」。

- **ビルド・公開**：Workers Builds（GitHub連携の自動ビルド）は使わない。公開は手元で `npm run build && npx wrangler deploy` を、まとまった変更のときだけ行う。PRごとの確認はGitHubのCIで行い、Cloudflare側ではビルドしない。
- **D1の読み込み**：`/api/spots` は同じWorkerインスタンス内で60秒使い回し、ブラウザにも `max-age=60` を返す。管理画面から保存すると使い回しを消す（別インスタンスでは最大60秒古い内容が出る）。
- **D1の書き込み**：管理画面の保存は、変わったスポットだけを書き換える（変更なしなら revision の1行だけ）。使っていない索引は外した（`0003_drop_unused_spot_indexes.sql`）。索引は書き込み行数を増やすので、必要になってから足す。
- **ログイン**：セッションはCookieに5分キャッシュし、その間はD1を読まない。セッションの更新書き込みは1日1回まで。ログイン状態はアカウント画面を開いたときだけ確認する。
- 新しい機能でも、1リクエストあたりのD1の読み書き行数を意識し、一覧の全件読み込みや毎回の書き込みを避ける。

## 無料枠

無料枠（2026-12-05 時点）：Workers は1日10万リクエスト、D1 は5GB・書き込み1日10万行。無料枠を超えると止まるだけで課金はされない。
