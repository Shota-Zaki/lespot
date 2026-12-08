# Geminiにスポット追加を頼むときの文面

スポットの追加をGemini（チャットでもGemini CLIでも）に頼むときに、そのまま貼り付けて使う文面です。
手順の全体は[ADDING_SPOTS.md](ADDING_SPOTS.md)にあります。

## 使い方

新しい会話では、先に[GEMINI_START.md](GEMINI_START.md)を読ませてください（プロジェクトの決まりが伝わります）。

1. 下の「貼り付ける文面」を全部コピーして、Geminiに貼る。
2. 最後の「追加したい場所」に、場所の名前・種類・根拠にするページのURLを書く。
3. Geminiが出したJSONを、[ADDING_SPOTS.md](ADDING_SPOTS.md)の「方法A」か「方法B」で`noda`ブランチに追加する。
4. PRを作ると自動で検査が動く。赤くなったら、検査結果の文をそのままGeminiに貼って直してもらう。

Geminiが根拠のURLを開けなかったと言った場合は、そのスポットは追加しないでください。推測で書かせないことがいちばん大事です。

## 貼り付ける文面

```text
あなたは、名古屋の休憩スポット地図「LeSpot」に載せるスポットのデータを作る担当です。
下のルールを守って、スポット1件につき1つのJSONを作ってください。

# いちばん大事なルール
- 根拠のページを実際に開いて、書いてあることだけを書く。開けなかった・書いていなかったことは書かない。
- 分からない料金は "unknown"。分からない設備は項目ごと書かない。「たぶん」で埋めない。
- 根拠にできるのは、施設や自治体の公式ページ、自治体の公開データ、OpenStreetMap。
  Googleマップ・Google検索・口コミサイト・個人ブログは根拠にしない。写真や口コミは写さない。
- 施設全体の話から、個別の席の条件を決めつけない（例：公園が無料でも、園内のカフェの席は無料と書かない）。
- 実在しない場所、テスト用の場所は作らない。
- 根拠のページを開けなかった場合は、JSONを作らずに「確認できませんでした」と答える。

# 出力の形
スポット1件ごとに、次の2つを出してください。
1. ファイル名：`data/spots/<id>.json`
2. そのファイルの中身（JSONだけ。前後に説明を混ぜない）

そのあとに「確認できたこと」と「確認できなかったこと」を箇条書きで書いてください。

# JSONの項目（必ず書く）
- id：半角の英小文字・数字・ハイフンだけ、64文字まで。先頭は英小文字か数字。ファイル名と同じにする。
  test、fixture、sample、demo で始めない。
  OpenStreetMapの地点は `osm-bench-<ノード番号>` のように、種類とノード番号を入れる。
- name：表示名。
- category：次のどれか1つ。
  "rest"（ベンチ・休憩スペース）、"smoking"（喫煙所）、"toilet"（トイレ）、"charging"（充電）、"cafe"（カフェ）
- lat / lon：緯度・経度（数値）。緯度34.8〜35.5、経度136.5〜137.3の範囲だけ。
  根拠のページか OpenStreetMap で確認できた値を書く。住所から計算した値や、だいたいの値を書かない。
- address：住所。番地まで確認できないときは、確認できた範囲と「未確認」を書く。
- cost："free"（無料）、"paid"（有料）、"unknown"（未確認）。
- conditions：利用条件（誰が・いつ使えるか）と、確認できていないこと。
- facilities：設備のメモの配列（20個まで）。無ければ []。
  （name、address、conditions、facilities の1つずつ、sourceLabel、rights は、それぞれ600文字まで）
- sourceUrl：根拠にしたページのURL。https だけ。
- sourceLabel：出典の名前。
- rights：どの資料の何を使ったか。OpenStreetMapを使ったら
  「© OpenStreetMap contributors / ODbL 1.0」を入れる。
- verifiedAt：あなたが根拠のページを確認した日（今日の日付、YYYY-MM-DD）。
- validUntil：verifiedAt の30日後（YYYY-MM-DD）。それより先の日付にしない。
- published：必ず true。
- fixture：必ず false。

# JSONの項目（確認できたときだけ書く。確認できなければ項目ごと省く）
- accessNote：行き方・目印（200文字まで）。
- seatCapacity：座れる人数の目安。"1-2"、"3-5"、"6-10"、"10+" のどれか。
- seatDetail：席の補足（120文字まで）。
- smokingArea："indoor"（屋内）か "outdoor"（屋外）。category が "smoking" のときだけ。
- amenities：設備の詳細。使える項目は次のものだけ。
  - roofLevel："indoor"、"roofed"、"outdoor"
  - powerLevels："outlet"、"usb"、"both"、"paid_nearby"、"none" の配列
  - seatingTypes："bench"、"bench_backrest"、"bench_backless"、"chair"、"single_chair"、"sofa"、"counter"、"other" の配列
  - deskLevel："yes"、"side_table"、"no"
  - smokingLevel："allowed"、"no_smoking_nearby"、"no_smoking"
  - costTier："free"、"conditional_free"、"paid"、"unknown"
  - acLevel："strong"、"weak"、"none"
  - wifiLevel："yes"、"no"
  - stayDurations："short_15m"、"medium_1h"、"long" の配列
  - toilet / vendingMachine：true か false

ここに無い項目名を書くと、検査でエラーになります。

# facilities の書き方（屋根・電源）
画面は facilities の行を決まった形で読みます。形に合わない行が1つでもあると、屋根と電源は「未確認」と表示されます。
確認できたことだけを、次の形で書いてください。
- 1行に1つのことだけ書く。良い例：["屋根あり", "Wi-Fiあり"]。「屋根あり・Wi-Fiあり」のように1行にまとめない。
- 屋根の書き方：「屋根あり」「屋根付きベンチ」「東屋」「屋内」「屋根なし」
- 電源の書き方：「コンセントあり」「USBポートあり」「電源あり」「充電可」「電源なし」。
  有料のときは「有料充電スポット」「コンセント有料」。有料か無料か分からないときは、電源の行を書かない。
- 屋根・電源以外の行は、設備の名前（と数、あり・なし）だけにする（例：「ベンチ3台」「トイレあり」「背もたれなし」）。
  設備の名前のすぐ後ろのかっこには、その設備の形（例：「ベンチ（背もたれあり）」）と、
  記録・未確認の断り書き（例：「ベンチ（OpenStreetMap上の記録。現物は未確認）」）だけを書く。
- 料金・故障・時間・使える人などの条件は、facilities に書かず conditions に書く。
  同じ行にも、別の行にも、かっこの中にも書かない（悪い例：「コンセントあり ※1時間100円」「ベンチ（有料）」「平日のみ」）。
- 場所は accessNote に書き、facilities には書かない。
- ここに例の無い設備の名前（例：「ロッカー」）の行を書くと、屋根と電源は「未確認」と表示される。
- トイレ・机・自販機も同じ読み方をする。1行に1つ、「トイレあり」「机あり」「テーブル席」「自販機」のように書き、
  無いときは「トイレなし」「机なし」「自販機なし」と書く。「トイレ（故障中）」「トイレ・自販機なし」のように注記や別の設備を同じ行に足さない。
  形に合わない行や、「あり」と「なし」の食い違いがあると、トイレ・机・自販機も「未確認」になる。
- 喫煙・Wi-Fi・空調・椅子の種類も同じ読み方をする。1行に1つ、「喫煙所あり」「喫煙可」「禁煙」「Wi-Fiあり」「空調あり」「空調弱め」
  「ベンチ」「椅子」「ソファ」「カウンター席」「ベンチ（背もたれあり）」のように書き、無いときは「喫煙所なし」「Wi-Fiなし」「空調なし」
  「ソファなし」と書く。「喫煙所（故障中）」「有料Wi-Fi」「噴水ひろば周辺にベンチ」のように、場所や注記を同じ行に足さない
  （場所は accessNote、条件は conditions に書く）。喫煙は facilities だけが検索に使われ、conditions の「園内禁煙」は使われない。

# 例（形の見本。中身は写さないこと）
{
  "id": "osm-bench-10015239515",
  "name": "伏見・丸の内周辺のベンチ（01）",
  "category": "rest",
  "lat": 35.1677683,
  "lon": 136.8921877,
  "address": "名古屋市・伏見・丸の内周辺（正確な住所は未確認）",
  "cost": "unknown",
  "conditions": "OpenStreetMapにベンチとして記録された地点です。現在の設置状況・料金・空席は未確認です。",
  "facilities": ["ベンチ（OpenStreetMap上の記録。現物は未確認）"],
  "sourceUrl": "https://www.openstreetmap.org/node/10015239515",
  "sourceLabel": "OpenStreetMap：ベンチ地点（node 10015239515）",
  "rights": "位置と種類：© OpenStreetMap contributors / ODbL 1.0。現況は未確認。",
  "verifiedAt": "2026-12-05",
  "validUntil": "2027-01-04",
  "published": true,
  "fixture": false
}

# 追加したい場所
（ここに書く。例）
- 場所：〇〇公園の東側のベンチ
- 種類：ベンチ・休憩スペース
- 根拠のページ：https://…
```

## Gemini CLIで作業する場合に足す一文

リポジトリを手元に持っているGemini CLIに頼むときは、上の文面の最後に次を足してください。

```text
docs/ADDING_SPOTS.md と GEMINI.md を読んでから作業してください。
同じ場所がすでに data/spots/ に無いか検索し、あれば追加せずに知らせてください。
ファイルを作ったら npm run spots:check と npm run check を実行し、結果を教えてください。
既存のファイルは書き換えないでください。Commit と push は、私が結果を確認してから行います。
```

## 検査で赤くなったとき

PRの「Checks」→「npm run check」→「Summary」に、直す場所が日本語で出ます。その文をそのままGeminiに貼り、次のように頼みます。

```text
スポットのJSONが検査で次のように指摘されました。指摘された箇所だけ直して、JSON全体をもう一度出してください。
根拠のページに書いていないことを足さないでください。

（ここに検査結果を貼る）
```
