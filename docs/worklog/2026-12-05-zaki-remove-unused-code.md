# 2026-12-05 未使用コードの削除（整理その1）

担当：ざき（Claude）。冗長コード調査の結果を受けた、段階的な整理の1本目です。

## やったこと

どこからも読み込まれていないコードを削除しました。画面の見た目と動作は、下の「ZIPリンク」以外は変わりません。

- 削除：`src/components/sheets/ChatSheet.tsx`、`PostSpotSheet.tsx`、`SavedPlacesSheet.tsx`、`SheetCommon.module.css`
  - `FakeDoorSheet`（近日公開の案内）に置き換わっており、どの画面からも使われていませんでした。
  - 中身は端末内保存（localStorage）だけの仮実装で、チャットには架空の投稿が入っていました。サーバー保存版はI-30〜I-32で作ります。
- 削除：`src/lib/communityStore.ts`、`src/lib/communityStore.test.ts`
  - 上の3画面だけが使っていました。テストは`tests/`の外にあり、`npm test`の対象に入っていませんでした。
- 削除：未使用の関数`getSeatCapacityBadgeText`（`src/lib/search.ts`）、未使用の定数`PIN_LEGEND`（`src/lib/pinTheme.ts`）
- 削除：情報パネルの「最新プロジェクトZIPを保存」リンク（`src/app/App.tsx`）
  - `/lespot.zip`は存在せず、押すとエラーになっていました。

## 検証結果

- `npm ci`：成功
- `npm run check`（型・Lint・整形・テスト・ビルド）：成功。テスト74件（削除前と同数）
- E2E（`npm run test:e2e`）：NOT_RUN（現行UIとずれており、I-35で直す予定）
- 実機・本番：NOT_RUN（公開・本番DBの変更なし）

## 残り作業

- CSVの道具（`scripts/csv.ts`ほか）は`tests/core.test.ts`と`tests/published-data.test.ts`が使っているため、今回は残しました。消す場合はテスト約7件と依存`csv-parse`も一緒に外します。
- 未使用のCSSクラス（約20個）は、見た目の確認が必要なため今回は残しました。
- `src/lib/slideZoom.test.ts`も`tests/`の外にあり、`npm test`で実行されていません。`tests/`へ移すか、対象設定を広げる必要があります。
- `task-progress.html`、`bun.lock`は使っている人がいないか確認してから判断します。
- Vercel／Redisの経路（`server.ts`、`server/`、`api/`、`vercel.json`、`express`）はI-26の公開時に削除します。
- 絞り込み条件の新旧一本化は別PRで行います。

## 追加（同日・2回目）：CSVの道具と bun.lock の削除

オーナーの了承を得て、次を削除しました。

- `scripts/csv.ts`、`scripts/import-csv.ts`、`scripts/export-csv.ts`、`data/template.csv`
  - 2026-10-24にCSV管理を廃止済みで、`package.json`に実行コマンドも残っていませんでした。出力先の`public/spots.json`も廃止済みです。
- 上のCSVコードだけを対象にしたテスト7件（`tests/import-cli.test.ts`の1件、`tests/core.test.ts`の4件、`tests/published-data.test.ts`の2件）。スポットの検証・検索のテストは残しています。
- `bun.lock`：パッケージ管理はnpm（`package-lock.json`）で、`bun.lock`は更新されていませんでした。

検証結果

- `npm run check`：成功。テスト67件（74件からCSV用の7件を削除）
- E2E・実機・本番：NOT_RUN

残り作業（上の一覧からの変更点）

- 依存`csv-parse`と`npm run task-progress`・`task-progress.html`の削除は、`package.json`と`package-lock.json`を触るため、ログイン開発（I-28）のpush後に行います。
