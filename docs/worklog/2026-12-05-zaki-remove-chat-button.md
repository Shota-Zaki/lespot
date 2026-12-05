# 2026-12-05 zaki：チャットのボタンと関連コードを削除（I-27 後半）

## やったこと

- 要件書13章（チャット機能は作らない）に合わせて、画面に残っていたチャットの入口を取り除いた。
  - `src/components/dock/WhooBottomDock.tsx`：下部ドックの「チャット」ボタンと `hasUnreadChat` を削除。ドックは「投稿」「保存済みの場所」の2つになった。
  - `src/components/dock/WhooBottomDock.module.css`：未読の丸印（`chatUnreadDot`）のスタイルを削除。
  - `src/app/App.tsx`：ドックのタブとクリック記録の対応表から `chat` を削除。
  - `src/components/sheets/FakeDoorSheet.tsx`、`src/lib/telemetry.ts`：クリック記録の項目 `fake_door_dock_chat` を削除。端末内に残っている過去の記録は、読み込み時に無視される（既知の項目だけを読むため）。
  - `tests/app.test.tsx`：ドックのボタンの期待値を2つに変更。
- ファイルの削除はない（端末内保存だけだったチャット画面は以前のPRで削除済み）。
- `TASKS.md` の I-27 の状態と、オーナー決定節の注記を更新した。
- `docs/REQUIREMENTS.md`（8章・11章・13章）と `AGENTS.md` のチャットの記述を「削除済み」に合わせた。
- 端末内に残った過去の `fake_door_dock_chat` を読み込まないことのテストを1件追加した（`tests/app.test.tsx`）。

## 検証

- `npm ci`：成功。
- `npm run check`：成功（型、Lint、整形、テスト78件、データ検証25件、ビルド）。
- 画面確認：`npm run dev` を手元のブラウザで開き、下部ドックが「投稿」「保存済み」の2つで崩れずに並ぶことをPC幅と375px幅で目視した。ボタンを押したあとの動作は単体テストで確認（手動操作は NOT_RUN）。
- E2E：NOT_RUN（既存のずれで失敗する状態のまま。I-35 で直す）。

## 残り作業

- 「口コミ」の仮ボタンの説明文に「混雑感の共有」が残っている（`FakeDoorSheet.tsx`）。口コミの実装（I-31）で仮ボタンごと置き換える。
- 要件書11章の「現在の実装」列は、ログイン・お気に入り・スポット投稿の行が実態とずれている。I-23 でまとめて直す。
