# アプリ起動・操作スキルの追加（2026-12-05、ざき／Claude）

## やったこと

- `.claude/skills/run-lespot/`を追加した。`SKILL.md`（起動・操作・テスト手順と注意点）と、Playwrightでクリック・入力・スクリーンショットを行う`driver.mjs`。
- `driver.mjs`はOpenFreeMapに届かない環境でも地図コードが動くよう、地図スタイルとタイルを白地の最小版に差し替える（`--real-tiles`で無効化）。
- 製品コード・データ・設定は変更していない。

## 検証

- `npm ci`：成功。
- `npm run dev`（メモリ内DB）＋driverで、トップ、一覧→詳細、スマホ表示＋現在地＋カテゴリ「休憩」・直線1km以内の絞り込み（4件）、管理画面ログイン→一覧を操作し、スクリーンショットを目視確認：成功。
- `npm run build`→`npm start -- --port 3001`＋driver `detail`：成功。
- `npm run check`：成功（Vitest 69件、データ項目v3のマージ後）。
- E2E（`E2E_BASE_URL`指定、同梱Chromium）：9件中6件失敗。axe違反と`published.spec.ts`のタイムアウトで、今回の変更前からある新UIとのずれ。

## 残り

- E2Eを新UIに合わせる（別作業）。
