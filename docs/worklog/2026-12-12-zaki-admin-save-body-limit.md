# 2026-12-12 ざき：管理画面の保存の大きさの上限を2MBにする

## やったこと

- 2026-12-12 に noda の133件を登録して本番が158件になり、スポット全件の JSON が約309KB（UTF-8）になった。管理API（`PUT /api/admin/spots`）の上限 `MAX_BODY = 300_000` を超えるため、管理画面から保存すると「データが大きすぎます」（413）になる状態だった（PR #50 のテストで、ローカルの159件で 413 を確認）。
- `worker/index.ts` の `MAX_BODY` を 2,000,000 にした。スキーマの上限500件で約1MB（158件を繰り返して500件にすると 986,531 バイト）なので、余裕を見て2MBにした。
- 旧サイト（Vercel）の `api/admin/spots.ts` の 300,000 は、旧サイト用に残す決まりなので変えていない。
- `tests/worker.test.ts` に、`data/spots` の158件全部を、ブラウザと同じく Content-Length（バイト数）付きで保存して 200 になること、2MB を超える Content-Length は 413 になることのテストを足した。古い上限に戻すとこのテストが 413 で落ちることを確かめた。

## 確認したこと

- 500件の JSON の解析と検証（`JSON.parse` と `parseDataset`）は手元の Node で約6ms（初回10ms）。158件ならその3分の1ほど。Workers の無料枠の CPU 時間（10ms）に収まる見込みだが、500件近くになったら本番で確かめる。

## 検証

- `npm run typecheck`・`npm run lint`・`npx prettier --check . '!.claude/**'`・`npm test`・`npm run build`：PR の本文に結果を書く。
- 本番の管理画面からの保存：NOT_RUN（管理キーはオーナーだけが持つ）。反映した後にオーナーが保存して確かめる。

## 残り

- 本番の管理画面から実際に保存できるかの確認（オーナー）。

## 本番への反映（2026-12-12）

- PR #51 をマージ（CI 緑）。`npm run build && npx wrangler deploy`、Version ID `9df68e7c-ff12-4fb8-8cd4-19d9ec09e1a0`。D1 の変更なし。
- `npm run check:live`：OK 18・WARN 0・FAIL 0。
