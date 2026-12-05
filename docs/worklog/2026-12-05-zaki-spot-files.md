# 2026-12-05 スポット追加の手順（1件1ファイル）とD1の差分書き込み

担当：ざき（Claude）。オーナーの指示「開発側がアプリを使わずにスポットを追加する方法を整える。共同開発者がAIで追加できるように」「Cloudflareの無料枠に注意し、DB更新数を最小限に」への対応です。

## やったこと

- `data/prepared-spots.json`（25件を1つのJSONにまとめたもの）を、`data/spots/<id>.json` の1件1ファイルに分割しました。内容は同じです。
  - 1つのファイルを複数人で編集するとぶつかり、古いコピーでの丸ごと上書きも起きやすいためです。
  - 元の `data/prepared-spots.json` は削除しました（PRに `allow-removal` ラベルが必要）。
- `scripts/spot-files.ts`：`data/spots/` を読み、形式・ファイル名とidの一致・未来の確認日を検査します。期限切れと、同じカテゴリで10m以内のスポット（二重登録の疑い）は注意として表示します。
- `scripts/check-spots.ts`：上の検査を日本語で表示するコマンド（`node --import tsx scripts/check-spots.ts`）。
- `tests/spot-files.test.ts`：`npm test`（＝PRのチェック）で全ファイルを検査します。旧 `tests/prepared-data.test.ts` は「25件ちょうど」「確認日が2026-12-05」と固定しており、1件追加するだけで失敗する作りだったため置き換えました。
- `scripts/register-prepared-spots.ts`（`npm run data:register`）：読み込み元を `data/spots/` に変更しました。動作（差分表示、`--apply` でバックアップ後に保存、削除はしない）は同じです。
- `worker/spotStore.ts`：保存時に全件を消して入れ直していたのを、変わったスポットだけを書くように変更しました。変更が無ければ何も書きません。
- `docs/ADDING_SPOTS.md`：人とAI向けの追加手順書。`GEMINI.md` と `docs/README.md` から参照を追加しました。

`package.json` は変更していません（ログイン開発と重なるため）。

## 検証結果

- `npm run check`：成功。テスト71件
- `node --import tsx scripts/check-spots.ts`：25件OK
- ローカル（`npm run dev`、メモリ上のデータ）で `npm run data:register` のドライラン・`--apply`・再実行（変更なしで保存しない）を確認
- Cloudflare D1 本番・Vercel本番への登録：NOT_RUN（本番DBの変更はオーナー承認後）
- E2E：NOT_RUN

## 残り作業

- `data/bootstrap-spots.json`（空のDBへの初期投入用。25件の古い版）は残っています。Workerとテストが読み込んでいるため、I-26の移行時に `data/spots/` へ一本化します。
- `npm run data:register` の接続先の初期値は現行の本番（Vercel）です。Cloudflare公開後に変更します。
- `GET /api/spots` は毎回D1から全行を読みます（キャッシュなし）。D1無料枠は読み取り1日500万行のため、スポット数とアクセスが増えると上限に近づきます。公開前（I-21）に短時間キャッシュを検討します。
- `AGENTS.md` の「施設の唯一の正本は現行DB」は変更していません。開発側が追加する分は `data/spots/` を登録元とし、配信はDBから行います。文言を合わせるかはオーナー判断です。
