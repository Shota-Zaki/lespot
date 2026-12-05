# 2026-12-05 zaki：要件書へ公開計画の決定を反映（I-27 文書）

## やったこと

- `TASKS.md` の「オーナー決定（2026-12-05）」のうち、文書に未反映だった3点を反映した。オーナーに「チャットは作らない」を再確認してから着手した。
  - `docs/REQUIREMENTS.md`：チャットを機能一覧・ログイン表・データベースの条件から外し、「削除する機能」へ移した。6章に「運営者の承認1件でも公開できる」を追加。10章に公開URL（`zakkolab.com` のサブドメイン、`lespot.zakkolab.com` は仮置き）を追加。経緯を13章にまとめた。
  - `docs/ROADMAP_2027-02.md`：M4 からチャットを外し、公開条件に運営者の承認を追加。
  - `AGENTS.md`：採用済み機能の行からチャットを外し、公開条件を合わせた。
  - `TASKS.md`：I-27 の状態と、オーナー決定節の注記だけを更新。
- コード・データ・依存・設定は変更していない。

## 検証

- `npm ci`：成功（esbuild・workerd の postinstall は npm の allow-scripts 設定で未実行と警告あり）。
- `npm run check`：成功（型、Lint、整形、テスト、データ検証25件、ビルド）。1回目は `docs/REQUIREMENTS.md` の表の整形で失敗し、`npx prettier --write docs/REQUIREMENTS.md` のあと成功。
- E2E：NOT_RUN（文書だけの変更）。

## 残り作業

- I-27 の後半：チャット画面と関連コード・テストの削除（`src/app/App.tsx`、`src/components/dock/WhooBottomDock.tsx`、`src/components/sheets/FakeDoorSheet.tsx`、`src/lib/telemetry.ts`、`tests/app.test.tsx` にチャットの記述が残っている）。別PRにし、ファイル削除があれば `allow-removal` ラベルを付ける。
- `NEXT_WORK.md` は 2026-11-14 時点（Redis 前提）のままで古い。I-23 でまとめて直す。
