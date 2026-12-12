# データモデル v2

スポットの正本は Cloudflare D1 `lespot`（2026-12-05 から）、項目の正本は `src/lib/validation.ts` です。下の「保存先（2026-12-05 から）」は 2026-12-12 にコードに合わせて書きました。表と「要件書v3への項目変更」は項目の説明として今も有効です。末尾の「DB正本への移行（2026-10-24）」は旧サイト（Upstash Redis）の記録です。

## 保存先（2026-12-05 から。Cloudflare D1）

スポットは `migrations/0001_spots.sql` の2つのテーブルに入れます（`worker/spotStore.ts`）。

| テーブル       | 列                                                                     | 内容                                                                                                                                                   |
| -------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `dataset_meta` | `id`（1だけ）、`revision`（1以上）、`write_token`、`updated_at`        | 1行だけ。`revision` で楽観ロックする。`write_token` は保存のたびに変え、同じ `db.batch` の後の書き込みを、先頭の revision 更新が通ったときだけ効かせる |
| `spots`        | `id`（主キー）、`position`（並び順）、`category`、`lat`、`lon`、`data` | `data` に Spot 1件の JSON（下の表の項目）。`category`・`lat`・`lon` は列にも持つが、索引は `0003` で外した                                             |

- 公開 API は `{ schemaVersion: 1, spots }`（`position` 順）を、管理 API は `{ revision, data: { schemaVersion: 1, spots } }` を返します（[API.md](API.md)）。
- 空の D1（`dataset_meta` の行が無い）にだけ、Worker が `data/bootstrap-spots.json` を revision 1 として入れます。`npm run data:register:d1` は空の D1 に `data/spots/` の内容を revision 1 として入れます（[ADDING_SPOTS.md](ADDING_SPOTS.md)）。
- ほかのテーブル（ログイン・口コミ・お気に入り・利用者の投稿）は [ARCHITECTURE.md](ARCHITECTURE.md) の「D1 のテーブル」。利用者の投稿は `spots` に混ぜません（出典・確認日を持たないため）。

## 項目

正本：`src/lib/validation.ts`（Zodスキーマと推論型）。公開JSONは `schemaVersion: 1` と `spots`。未知フィールドを拒否し、非公開メモを誤って配信しない。

| 列                      | 内容                                                              |
| ----------------------- | ----------------------------------------------------------------- |
| id                      | ASCII小文字・数字・ハイフン、1–64文字、重複不可                   |
| name                    | 名称。架空/テスト用は禁止                                         |
| category                | rest / smoking / toilet / charging / cafe（v3、下記参照）         |
| lat / lon               | 名古屋周辺の座標。緯度34.8–35.5、経度136.5–137.3。入替/空欄を拒否 |
| address                 | 住所・区画・入口等の場所補足                                      |
| cost                    | free / paid / unknown。unknownは無料ではない                      |
| conditions              | 根拠が確認できた休憩利用条件。営業中/空席は保証しない             |
| facilities              | JSONでは文字列配列。CSVでは縦棒 `\|` 区切り。空欄は未確認         |
| sourceUrl / sourceLabel | HTTPS出典URLと出典名。認証情報を含むURLは禁止                     |
| rights                  | 出典の利用条件と転記範囲・根拠を記録                              |
| verifiedAt / validUntil | YYYY-MM-DD。実在日、確認日はUTC今日以前、期限は確認日以後         |
| published               | CSVはtrue/false厳密。JSONはtrueのみ                               |
| fixture                 | 実データはfalse。true/空欄/誤記は公開拒否                         |

2026-12-12 追記：上の表のほかに、任意の項目として `accessNote`（200文字まで）、`seatCapacity`・`smokingArea`（下の「要件書v3への項目変更」）、`seatDetail`（120文字まで）、`amenities`（屋内・トイレ・電源・机・椅子の種類・自販機・屋根・喫煙・料金・空調・Wi-Fi・滞在時間などの区分。未知の項目は拒否）、`photos`（10件まで。URL は HTTPS か `/photos/...`）があります。どれも定義は `src/lib/validation.ts`。`photos` の置き場所は決めていません（未確認）。

全体最大500件。確認期限は運営者が情報変動性に応じて設定し、期限切れを無料/有料検索に含めない。日付はUTC日単位で判定、画面表示は記録された日付そのもの。期限切れでも一覧から完全削除せず前回情報として警告する。初回公開ゲートは期限切れを拒否する。

スキーマは内容の真偽・権利の実在を証明できない。人による確認が必要。過去のD1テーブル・写真・営業時間推定モデルは採用しない。（2026-12-12 注：ここの「過去のD1テーブル」は 2026-10-21 より前の設計のもの。2026-12-05 から正本は上の「保存先」の D1 で、テーブルは別に作り直した。写真は `photos` の項目だけがある。）

初期掲載2件は施設代表位置（2026-12-12 注：2026-10 時点の2件の話。いまの `data/bootstrap-spots.json` は25件）。入口・休憩席を示す座標として扱わない。画面に限界を明示し、各rightsに位置原資料・ライセンス・改変を記録。複数の公式資料による照合はDATA_EVIDENCE参照。座席未確認の場合はfacilitiesを空に保つ。

## 要件書v3への項目変更（2026-12-05）

- `category`：`rest`（ベンチ・休憩スペース）/ `smoking`（喫煙所）/ `toilet`（トイレ）/ `charging`（充電スポット）/ `cafe`。旧値 `park` / `public` / `other` は読み込み時に `rest` へ読み替える。
- `seatCapacity`（任意）：座れる人数の目安 `1-2` / `3-5` / `6-10` / `10+`。未設定は「未確認」。旧 `seatScale` は `many`（15人以上）だけ `10+` へ移し、`few` / `normal` は4段階に確実に対応しないため未確認に戻す。
- `smokingArea`（任意、`category: smoking` のときだけ）：`indoor` / `outdoor`。施設全体の屋根から推測しない。
- 混み具合（`amenities.crowdLevel`）は機能削除。旧データにあれば読み込み時に捨てる。
- 読み替えは `normalizeLegacySpot`（`src/lib/validation.ts`）で行うため、現行Redisの旧形式データもそのまま読める。保存し直すと新形式になる。（2026-12-12 注：「現行Redis」は書いた当時の旧サイト。D1 から読むときも同じ読み替えを通る。）

## DB正本への移行（2026-10-24。旧サイトの記録）

2026-12-05 に正本は Cloudflare D1 へ移りました（上の「保存先」）。下は旧サイト（Vercel ＋ Upstash Redis）の記録です。

上記のCSV列に関する説明は旧運用向けです。現在はRedis`lespot:spots:v1`が唯一の正本です。格納するJSONは`{ revision: number, data: { schemaVersion: 1, spots: Spot[] } }`です。新規・編集・削除時にZod検証とリビジョン比較を行い、一般公開は`GET /api/spots`で検証済みの`data`だけを返します。DB初期化時のみ`data/bootstrap-spots.json`を使用します。
