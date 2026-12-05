# 2026-12-05 ざき（Claude）：2月公開に向けた実装計画をTASKS.mdへ追加

## やったこと

- オーナーと計画を相談し、`TASKS.md`に「2026-12-05 2月公開に向けた実装計画（I-24〜I-36）」の節を追加した。
- オーナー決定を同じ節に記録した：運営者の承認1件でも投稿を公開できる／チャット機能は作らない／公開URLは`zakkolab.com`のサブドメイン／データ拡充はrikNoda2525が担当。
- 既存タスクI-11〜I-23の扱い（継続・完了・置き換え）を同じ節に整理した。既存の記述は消していない。
- 変更は`TASKS.md`とこの作業記録だけ。コード、データ、設定、要件書は変更していない。

## 検証

- `prettier --check TASKS.md docs/worklog/2026-12-05-zaki-launch-plan.md`：成功（作業環境のPrettier 3.8.1）
- `npm ci`：NOT_RUN（作業環境からパッケージを取得できない）
- `npm run check`：NOT_RUN（同上。文書だけの変更）

## 残り作業

- 要件書v3・ロードマップ・AGENTS.mdにはチャットの記述が残っている。I-27で反映する。
- サブドメイン名（仮：`lespot.zakkolab.com`）と`zakkolab.com`のDNS管理先の確認。
- 次はI-27（文書の改訂）→ I-25（Cloudflare Workers ＋ D1 の土台）。
