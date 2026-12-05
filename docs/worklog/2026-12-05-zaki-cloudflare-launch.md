# 2026-12-05 zaki：Cloudflareで公開（lespot.zakkolab.com）

オーナーの指示「先にURL乗せ換えて」→ 確認のうえ「Cloudflareへ公開」。公開URLは `lespot.zakkolab.com`、範囲は「地図とスポットだけ先に公開」（どちらもオーナーが選択）。

## やったこと

- `wrangler.jsonc`：`routes` に `lespot.zakkolab.com`（custom domain）を追加。`workers.dev` とプレビュー用のURLは出さない。
- `data/bootstrap-spots.json`：空のD1に最初に1回だけ入るデータ。古い版（確認期限切れ、座標3件のずれ）だったので、再確認済みの `data/spots/` 25件と同じ内容にした（件数・IDは同じ）。`tests/published-data.test.ts` を新しい座標での並びに合わせた。
- 本番D1（`lespot`）にマイグレーション3本を適用：`0002_auth.sql`、`0003_drop_unused_spot_indexes.sql`、`0004_user_content.sql`（`0001` は適用済みだった）。
- `npm run build` → `npx wrangler deploy`。Version ID `b4ba438b-8b0f-422b-b116-2b5de22b9619`。
- 文書のURLを更新：`README.md`、`docs/CLOUDFLARE.md`（公開後の確認と戻し方を追加）、`docs/REQUIREMENTS.md`（サブドメイン名の確定）、`TASKS.md`（I-26の状態）、`NEXT_WORK.md` の先頭、`docs/ADDING_SPOTS.md`。
- `scripts/register-prepared-spots.ts`：接続先の既定値を `https://lespot.zakkolab.com` に変更。
- Claude Code に Cloudflare のプラグイン（`cloudflare@cloudflare`）を入れた（オーナーの指示。リポジトリの外の設定）。

## 検証

- `npm run check`：成功（型、Lint、整形、テスト106件、データ検証25件、ビルド）。
- `npx wrangler deploy --dry-run`：成功（デプロイ前）。
- 公開後、`https://lespot.zakkolab.com` で確認した：
  - `/`：200。ブラウザで地図・ピン・件数（既定の範囲で24件）の表示を確認。
  - `/api/spots`：200、25件、全件 `validUntil` 2027-01-04、カテゴリ `rest`。
  - `/api/admin/spots`（GET・PUT）、`/api/admin/reviews`、`/api/favorites`：認証なしで401。
  - `/api/reviews?spotId=tsuruma-park`：200。`/api/auth-providers`：`{"google":false,"line":false}`。
  - `/admin.html`・`/terms.html`・`/privacy.html`：307で拡張子なしのURLへ転送され、200で表示。
  - セキュリティヘッダー（CSP、nosniff、Referrer-Policy、Permissions-Policy）が付いている。
- 管理画面でのログインと保存：NOT_RUN（管理キーが未登録）。
- 本物のGoogle／LINEログイン、E2E、スマートフォン実機：NOT_RUN。

## 分かったこと

- オーナーから教えてもらった `https://lespot.ai.studio/` は、Google AI Studio から公開された別の版だった。スポットは8件で、今のmainには無い古い項目（`spotNumber`、`spotGenre`、`seatScale`、カテゴリ `park`）を持つ。
  - mainにある駅ベンチ3件・OSMベンチ15件は入っていない。
  - 「森下近くの公園のベンチ」（`morishita-suzuran-donguri-bench`）はそちらにだけある。出典がアンケートの写真ファイルのURLで、今回の公開には入れていない。
- `zakkolab.com` のゾーンでは Cloudflare Web Analytics のスクリプトが自動で差し込まれる。CSPで読み込みを止めているため、コンソールにエラーが1件出る。

## 残り作業

- 管理キーの登録（オーナー）：`npx wrangler secret put LESPOT_ADMIN_TOKEN`。
- 旧サイト（`lespot.ai.studio`、Vercel）を止める時期の決定（オーナー）。Upstash Redis のバックアップは取っていない（Redisの2件は公開中の25件に含まれる）。
- `lespot.ai.studio` にだけあるスポット1件を載せるかどうか。載せるなら出典を付け直して `data/spots/` に追加する。
- Google／LINEのログイン設定（`docs/CLOUDFLARE.md`）。コールバックURLは `https://lespot.zakkolab.com/api/auth/callback/google` と `/line`。
- Web Analytics を使うかどうか（使うならCSPとプライバシーポリシーの変更が必要）。
- `AGENTS.md` の「移行完了までは現行の Vercel Functions ＋ Upstash Redis を維持」の書き換え（共通ルールなので別途）。
- 今回の変更（`wrangler.jsonc` ほか）はまだmainに入っていない。公開中の版は手元の `suzaki` からデプロイした。
