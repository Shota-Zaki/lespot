# 改善案 D8：`npm run check` の型検査を1回にする

日付：2026-12-13　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

## やったこと

- `package.json` の `scripts.check` だけを変えた（計画の案 A、要確認 Q6 の既定）。`build`・`typecheck` は変えていない。
  - 前：`npm run typecheck && npm run lint && npm run format:check && npm test && npm run build`
  - 後：`npm run typecheck && npm run lint && npm run format:check && npm test && npm run data:validate && vite build`
- 前は `check` の最初の `typecheck` と、`build` の中の `tsc --noEmit` で、同じ型検査（同じ tsconfig）が2回走っていた。後は最初の1回だけ。
- `build`（`npm run data:validate && tsc --noEmit && vite build`）には型検査が残る。本番の反映（`npm run build && npx wrangler deploy`、`docs/CLOUDFLARE.md`）と CI の E2E ジョブ（`.github/workflows/pr-check.yml` の `npm run build`）は `build` を使うので、型検査は抜けない。CI の `check` ジョブは `npm run check` で、最初の `typecheck` で型を見る。
- 注意（計画のリスク D8）：`build` の中身を変えるときは、`check` の後半（`data:validate && vite build`）も同じに直す。
- `package-lock.json` は変えていない（差分0行）。

## 着手時の確認

- `git fetch origin` の後、`git diff --name-only origin/main...origin/noda` に `package.json`・`package-lock.json` は無い。開いている PR は #80（suzaki 自身）だけ。

## 検証結果（手元、Windows）

| コマンド                                                      | 結果                                                                                                                                                               |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run check`（変更前）                                     | 終了コード 0。出力の `tsc --noEmit` は **2回**。51.1秒・51.0秒                                                                                                     |
| `npm ci`                                                      | 終了コード 0                                                                                                                                                       |
| `npm run check`（変更後）                                     | 終了コード 0。出力の `tsc --noEmit` は **1回**（`npm run check 2>&1 \| grep -c "tsc --noEmit"` が 1）。47.2秒・46.8秒（約4秒短い）。vitest 3106 passed（前と同じ） |
| 一時の型の誤り（`src/` に `const x: number = 'x'`）で `check` | 終了コード 2。`typecheck`（`tsc --noEmit`）の `error TS2322` で止まり、lint より前に終わった                                                                       |
| 同じ一時の型の誤りで `npm run build`                          | 終了コード 2。`data:validate` の後の `tsc --noEmit` で `error TS2322` で止まり、`vite build` は走らない（`&& npx wrangler deploy` も走らない）                     |
| 一時のファイルを消した後の `npm run build`                    | 終了コード 0                                                                                                                                                       |
| `npm run build && npx playwright test`                        | NOT_RUN（スクリプトの順番だけの変更で、画面・テストのコードは変えていないため。レビュー役・テスト役で実行する）                                                    |

- 時間は `date +%s%N` の差で測った（各2回）。

## 完了条件

- D8-1 `package.json` の差分が `scripts.check` の1行だけ：満たす。
- D8-2 `tsc --noEmit` が1回：満たす。
- D8-3 型の誤りで `check` が lint より前に止まり、`build` も止まる：満たす（上の表）。
- D8-4 時間の前後：上の表。
- G1 満たす。G2 NOT_RUN。G3・G4：変更は `package.json` と作業記録の2ファイル、削除なし。G5 vitest 3106 件は前と同じ、playwright の件数は NOT_RUN。G6 この記録。G7 追加行に `waitForTimeout` なし。

## 残り作業

- push・PR は未実施（指揮役の指示待ち）。E2E 全件はレビュー・テストの段階で実行する。
