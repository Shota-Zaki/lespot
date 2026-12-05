# スポットの追加手順（人・AI共通）

開発側がアプリの画面を使わずにスポットを追加・更新するための手順です。
GeminiやClaudeなどのAIに作業を頼むときは、このファイルを読ませてください。

## 全体の流れ

1. `data/spots/` に、スポット1件につき1ファイル（`<id>.json`）を追加する。
2. `node --import tsx scripts/check-spots.ts` で形式を検査する。
3. `npm run check` を通し、自分のブランチ（`noda` / `suzaki`）にCommitしてpush、mainへのPRを作る。
4. PRがmainに入ったあと、オーナーが `npm run data:register` でDBへ登録する。

追加する人が行うのは1〜3だけです。DBの管理キーは不要で、本番には触りません。

- 1件1ファイルなので、ほかの人が追加したスポットとぶつかりません。**既存のファイルを丸ごと置き換えたり、まとめて1つのファイルに書き直したりしないでください。**
- 既存スポットの修正は、そのスポットのファイルだけを部分的に直します。
- スポットの削除（ファイルの削除）は、PRに理由を書いて `allow-removal` ラベルを付けます。DBからの削除はオーナーが管理画面で行います。

## ファイルの形

`data/spots/sakae-example-bench.json`（例。実在しません）

```json
{
  "id": "sakae-example-bench",
  "name": "〇〇公園のベンチ",
  "category": "rest",
  "lat": 35.1709,
  "lon": 136.9084,
  "address": "名古屋市中区〇〇1丁目",
  "cost": "free",
  "conditions": "公園の開園時間内は誰でも利用できます。空席は未確認です。",
  "facilities": ["ベンチ（背もたれあり）"],
  "sourceUrl": "https://www.city.nagoya.jp/example",
  "sourceLabel": "名古屋市：〇〇公園の案内",
  "rights": "公式案内の事実を独自に要約（写真・本文の転載なし）。",
  "verifiedAt": "2026-12-05",
  "validUntil": "2027-01-04",
  "published": true,
  "fixture": false
}
```

### 必ず書く項目

| 項目          | 内容                                                                                                           |
| ------------- | -------------------------------------------------------------------------------------------------------------- |
| `id`          | 半角の英小文字・数字・ハイフンで64文字まで。ファイル名と同じにする。OSM由来のベンチは `osm-bench-<ノード番号>` |
| `name`        | 表示名                                                                                                         |
| `category`    | `rest`（ベンチ・休憩スペース）、`smoking`（喫煙所）、`toilet`（トイレ）、`charging`（充電）、`cafe`（カフェ）  |
| `lat` / `lon` | 緯度・経度。今は名古屋周辺だけ（緯度34.8〜35.5、経度136.5〜137.3）                                             |
| `address`     | 住所。番地まで確認できないときは、確認できた範囲と「未確認」を書く                                             |
| `cost`        | `free`（無料）、`paid`（有料）、`unknown`（未確認）                                                            |
| `conditions`  | 利用条件（誰が・いつ使えるか、確認できていないこと）                                                           |
| `facilities`  | 設備のメモの配列（最大20個）。無ければ `[]`                                                                    |
| `sourceUrl`   | 根拠にしたページのURL（httpsだけ）                                                                             |
| `sourceLabel` | 出典の名前                                                                                                     |
| `rights`      | 権利の扱い（どの資料の何を使ったか、ライセンス表記）                                                           |
| `verifiedAt`  | 確認した日（`YYYY-MM-DD`）。未来の日付は不可                                                                   |
| `validUntil`  | 確認期限。今の運用では確認日の30日後。過ぎると画面に「確認期限切れ」と表示される                               |
| `published`   | 必ず `true`                                                                                                    |
| `fixture`     | 必ず `false`（テスト用の架空データは登録できません）                                                           |

### 分かるときだけ書く項目

| 項目           | 内容                                                                             |
| -------------- | -------------------------------------------------------------------------------- |
| `accessNote`   | 行き方・目印（200文字まで）                                                      |
| `seatCapacity` | 座れる人数の目安：`"1-2"`、`"3-5"`、`"6-10"`、`"10+"`                            |
| `seatDetail`   | 席の補足（120文字まで）                                                          |
| `smokingArea`  | 喫煙所の `indoor`（屋内）／`outdoor`（屋外）。`category` が `smoking` のときだけ |
| `amenities`    | 設備の詳細。使える項目は下の表                                                   |
| `photos`       | 自分で撮った写真など、権利を確認できたものだけ。Googleなどの写真は使わない       |

`amenities` に書ける項目（どれも省略可。**確認できたものだけ**書く）：

| 項目                        | 値                                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------------------- |
| `roofLevel`                 | `indoor`（屋内）、`roofed`（屋根あり）、`outdoor`（屋根なし）                                           |
| `powerLevels`               | `outlet`、`usb`、`both`、`paid_nearby`、`none` の配列                                                   |
| `seatingTypes`              | `bench`、`bench_backrest`、`bench_backless`、`chair`、`single_chair`、`sofa`、`counter`、`other` の配列 |
| `deskLevel`                 | `yes`、`side_table`、`no`                                                                               |
| `smokingLevel`              | `allowed`、`no_smoking_nearby`、`no_smoking`                                                            |
| `costTier`                  | `free`、`conditional_free`、`paid`、`unknown`                                                           |
| `acLevel`                   | `strong`、`weak`、`none`                                                                                |
| `wifiLevel`                 | `yes`、`no`                                                                                             |
| `stayDurations`             | `short_15m`、`medium_1h`、`long` の配列                                                                 |
| `toilet` / `vendingMachine` | `true` / `false`                                                                                        |

項目の正確な定義は `src/lib/validation.ts` です。表に無い項目名を書くと検査でエラーになります。

## 守ること（AIは特に）

- **確認できていないことを書かない。** 分からない料金は `unknown`、分からない設備は書かない。「たぶん無料」「たぶん屋内」で埋めない。
- 根拠は公式サイト、自治体の公開データ、OpenStreetMapなど、利用条件を確認できるものに限る。出典と権利表記を `sourceUrl`・`sourceLabel`・`rights` に書く。
- Googleマップの写真・口コミ・施設情報を取得・転載しない。
- 施設全体の情報から、個別の席や区画の条件を推測しない（例：公園が無料でも、園内カフェの席を無料と書かない）。
- 架空のスポットやテスト用のデータを入れない。
- すでに同じ場所が登録されていないか、`data/spots/` を検索してから追加する。

## 検査

```sh
node --import tsx scripts/check-spots.ts
```

- `✗` は直さないとPRのチェック（`npm run check`）が通らない問題です。ファイル名と項目名が表示されます。
- `!` は注意です（確認期限切れ、同じカテゴリのスポットが10m以内にある、など）。登録はできますが、二重登録でないかを確認してください。

## 手元の画面で確認したいとき（任意）

```sh
LESPOT_ADMIN_TOKEN=local-test npm run dev   # 別のターミナルで起動したままにする。http://localhost:3000
LESPOT_BASE_URL=http://localhost:3000 LESPOT_ADMIN_TOKEN=local-test npm run data:register -- --apply
```

手元のメモリ上のデータにだけ登録されます（`npm run dev` を止めると消えます）。本番には影響しません。

## DBへの登録（オーナーだけ）

PRがmainに入ったら、最新のmainを取得して実行します。

```sh
LESPOT_ADMIN_TOKEN=... npm run data:register            # 差分を表示するだけ
LESPOT_ADMIN_TOKEN=... npm run data:register -- --apply # バックアップを取って保存
```

- 接続先は `LESPOT_BASE_URL` で指定します（省略時は現行の本番）。Cloudflareへの移行後は新しいURLを指定します。
- ファイルにあるスポットを追加・更新します。DBにあってファイルに無いスポットは消しません。
- 管理キーはファイル・チャット・URLに書かず、環境変数だけで渡します。

### 無料枠への配慮

- 登録は何件あっても1回の通信で行い、変更が無ければ何も保存しません。
- Cloudflare D1では、**変わったスポットの行だけ**を書き込みます（25件中1件の追加なら、スポット1行と管理用の1行）。
- スポットの追加にアプリのビルドやデプロイは不要です。DBに入った時点で画面に反映されます。
- 数件ずつ何度も登録するより、PRをまとめてから1回登録するほうが書き込みが少なく済みます。

## AIへの頼み方の例

> `docs/ADDING_SPOTS.md` を読んで、その手順どおりに、〇〇（場所・種類）のスポットを追加して。
> 根拠のURLを必ず確認し、分からない項目は書かないで。最後に `node --import tsx scripts/check-spots.ts` と `npm run check` の結果を教えて。
