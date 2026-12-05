# 2026-12-05 ざき（Claude）：Google / LINE ログイン（M3・I-28）

## やったこと

- `better-auth` 1.7.29（MIT）を追加（exact固定）。`worker/auth.ts` で Google と LINE のログイン・ログアウト・セッションを D1 上に実装。
- D1 に認証テーブルを追加（`migrations/0002_auth.sql`、`scripts/auth-schema.ts` で生成）。
- Worker に `/api/auth/*` と `/api/auth-providers` を追加。秘密の値が未設定のときは 503（画面は「準備中」）。
- 右上の「アカウント」ボタンを近日公開の案内からアカウント画面に置き換え。設定済みのログイン方法だけボタンを出す。閲覧はログイン不要のまま。
- プライバシー：LINE からメールを受け取らない、IPアドレスを保存しない、OAuthトークンを暗号化して保存、Google と LINE を自動で結び付けない。
- テスト用の D1 再現（`scripts/node-d1.ts`、`tests/helpers/migratedD1.ts`）を共通化。
- 手順を `docs/CLOUDFLARE.md` に追記。

## 検証

- `npm run check`：成功（Vitest 80件。`tests/auth.test.ts` 5件、画面のアカウント表示2件を含む）
- `wrangler dev`（ローカルD1、ダミーのクライアントID）：`0002_auth.sql` の適用、`/api/auth-providers`、Google・LINE のログイン開始URL（LINE は `scope=openid profile`）、未ログインの `get-session` が null、390px でアカウント画面を確認。
- `wrangler deploy --dry-run`：Worker のサイズは gzip 417KiB（無料プランの上限 3MB 以内）
- 本物の Google / LINE でのログイン：NOT_RUN（OAuthクライアント・LINEチャネル未作成、公開ドメイン未確定）
- 1リクエストの CPU 時間（無料枠 10ms）：NOT_RUN（本番で計測する）
- E2E：NOT_RUN（I-35）

## 残り作業

- オーナー：Google OAuth クライアントと LINE Login チャネルの作成、シークレット登録、`0002_auth.sql` の本番適用。
- I-29（規約・プライバシーポリシー・アカウント削除）をログイン画面からつなぐ。
