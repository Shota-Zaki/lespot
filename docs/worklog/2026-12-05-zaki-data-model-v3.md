# 2026-12-05 ざき（Claude）：データ項目を要件書v3に合わせる（M1）

## やったこと

- 2月公開までのマイルストーンを[ROADMAP_2027-02.md](../ROADMAP_2027-02.md)にまとめた。
- カテゴリを `rest` / `smoking` / `toilet` / `charging` / `cafe` に変更。地図のピン色もカテゴリ別にし、確認期限切れは「要確認」の灰色にした。
- 座れる人数を4段階（1〜2人 / 3〜5人 / 6〜10人 / 10人以上）の `seatCapacity` に変更。絞り込み・バッジ・管理画面・CSVを対応。
- 喫煙所の屋内／屋外 `smokingArea` を追加（喫煙所カテゴリのみ）。絞り込み・バッジ・管理画面を対応。施設全体の屋根からは推測しない。
- 混み具合（絞り込み、投稿フォーム、データ項目）を削除。
- 旧形式のデータ（Redisの既存データ、旧CSV、端末に保存済みの投稿）は読み込み時に読み替える（`normalizeLegacySpot`）。`seatScale` は `many` だけ `10+` に移し、他は未確認に戻す。
- `data/bootstrap-spots.json`・`data/prepared-spots.json` のカテゴリを `rest` に変更（件数は25件のまま）。
- `docs/DATA_MODEL.md` に変更点を追記。

## 検証

- `npm ci`：成功
- `npm run check`：成功（typecheck・lint・format・Vitest 9ファイル70件・build）
- E2E（`npm run test:e2e`）：NOT_RUN（既知のとおり新UIとずれており、本PRの範囲外）
- 本番Redis・Vercelへの反映：NOT_RUN（デプロイしていない）

## 残り作業

- 既存スポットの喫煙所・トイレ・充電などへのカテゴリ付け直しは、出典を確認しながら運営者が行う。
- 次はM2（Cloudflare Workers ＋ D1 の土台）。
