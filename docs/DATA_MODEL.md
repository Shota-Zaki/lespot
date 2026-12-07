# データモデル v2

> 2026-12-07 注記：下の「現行Redis」「Redis…が唯一の正本」は旧サイトの話です。現行の正本は Cloudflare D1（[CLOUDFLARE.md](CLOUDFLARE.md)）で、項目の正本は `src/lib/validation.ts` です。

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

全体最大500件。確認期限は運営者が情報変動性に応じて設定し、期限切れを無料/有料検索に含めない。日付はUTC日単位で判定、画面表示は記録された日付そのもの。期限切れでも一覧から完全削除せず前回情報として警告する。初回公開ゲートは期限切れを拒否する。

スキーマは内容の真偽・権利の実在を証明できない。人による確認が必要。過去のD1テーブル・写真・営業時間推定モデルは採用しない。

初期掲載2件は施設代表位置。入口・休憩席を示す座標として扱わない。画面に限界を明示し、各rightsに位置原資料・ライセンス・改変を記録。複数の公式資料による照合はDATA_EVIDENCE参照。座席未確認の場合はfacilitiesを空に保つ。

## 要件書v3への項目変更（2026-12-05）

- `category`：`rest`（ベンチ・休憩スペース）/ `smoking`（喫煙所）/ `toilet`（トイレ）/ `charging`（充電スポット）/ `cafe`。旧値 `park` / `public` / `other` は読み込み時に `rest` へ読み替える。
- `seatCapacity`（任意）：座れる人数の目安 `1-2` / `3-5` / `6-10` / `10+`。未設定は「未確認」。旧 `seatScale` は `many`（15人以上）だけ `10+` へ移し、`few` / `normal` は4段階に確実に対応しないため未確認に戻す。
- `smokingArea`（任意、`category: smoking` のときだけ）：`indoor` / `outdoor`。施設全体の屋根から推測しない。
- 混み具合（`amenities.crowdLevel`）は機能削除。旧データにあれば読み込み時に捨てる。
- 読み替えは `normalizeLegacySpot`（`src/lib/validation.ts`）で行うため、現行Redisの旧形式データもそのまま読める。保存し直すと新形式になる。

## DB正本への移行（2026-10-24）

上記のCSV列に関する説明は旧運用向けです。現在はRedis`lespot:spots:v1`が唯一の正本です。格納するJSONは`{ revision: number, data: { schemaVersion: 1, spots: Spot[] } }`です。新規・編集・削除時にZod検証とリビジョン比較を行い、一般公開は`GET /api/spots`で検証済みの`data`だけを返します。DB初期化時のみ`data/bootstrap-spots.json`を使用します。
