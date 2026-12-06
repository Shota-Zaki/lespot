# 決定記録 — 2026-10-21

| ID / 状態                       | 判断・理由                                                                                           |
| ------------------------------- | ---------------------------------------------------------------------------------------------------- |
| D-21 USER_CONFIRMED             | ユーザーの実装指示により設計のみ制限を解除。ローカル実装/テスト/文書/GitHub反映を実施                |
| D-22 USER_CONFIRMED             | 無料・管理負担・スマホUX優先。写真、独自バックエンド/DB、従量APIを設けない                           |
| D-23 USER_CONFIRMED             | 地図と一覧の連動を必須化。旧一覧のみMVP0はSUPERSEDED                                                 |
| D-24 SUPERSEDED（2026-10-27）   | React/Vite/TS＋Leaflet直接統合＋Zod。地図記号なしの道路表現が困難なためMapLibreへ変更                |
| D-25 PROPOSED_DEFAULT（実装済） | Sheets編集→CSV取込→検証済JSON。新規接続なしでも運用できる                                            |
| D-26 PROPOSED_DEFAULT（実装済） | native input/selectと小規模CSS Modules。Radix等の複雑なUI機能は不要                                  |
| D-27 PROPOSED_DEFAULT（実装済） | GPSをメモリ保持、外部originなし。地図は操作後にロード                                                |
| D-28 IMPLEMENTED                | 再利用可能な愛知県位置データと公式条件を照合し実施設2件登録。代表位置の限界を表示。DATA_EVIDENCE参照 |
| D-29 CONNECTION_PENDING         | Vercel公開意向は2026-10-24確認済み。Hobbyアカウント接続、実設定・公開URL・窓口確認待ち               |
| D-30 VERIFIED / DEVICE_OPEN     | 本番ビルドE2E9件成功。標準配布ZIP失敗のため検証専用Chromium153を使用。実iOS/Androidは未検証          |
| D-31 SUPERSEDED                 | 旧写真/R2/D1/Worker API・高度な時間/価格推定・SvelteKit設計は現行ファイルから置換。履歴はGitに保持   |

main直接Commitは既存AGENTSの方針を維持。Repository公開化・ライセンスの一括付与はしない。Web Parts Libraryは所有者と限定MIT-0範囲を確認したが、Astro/Recipe境界の移植コストと本体権利留保を踏まえコードをコピーしていない。

2026-10-24 D-32 USER_CONFIRMED：配信先をVercelへ変更。Hobbyの個人・非商用条件で無料運用する。Cloudflare専用_headersを廃止しvercel.jsonへCSP/権限/キャッシュ設定を移す。Viteを維持し、Next.js・Functions等は追加しない。公開ビルドは期限検査とcheckを必須にする。Vercelアプリが未インストールのため公開操作は接続待ち。公開の意向を再質問しない。

2026-10-22追記：地図は検索起点と結果のboundsに余白をつけて収める。固定zoomでは実施設ピンが表示範囲外となるE2E不具合を修正。ピンの読み上げ名には見えている番号も含め、axeで見つかったラベル不一致を解消。CSV書出しは既存スキーマ・列定義を再利用し、編集開始時の手入力を減らす。追加の本番依存はない。検証用ブラウザはRepository/配信物に含めない。

## 2026-10-27 地図タイルと表現を変更

- MapLibre GL JS 6.16.0＋OpenFreeMapの公開ベクタータイルを採用。アカウント、APIキー、請求先登録が不要で、無料枠超過による自動課金もない。上限を超えたら停止する有料APIは採らない。
- OpenFreeMap Positronスタイルをクライアントで変換し、背景と道路線のみ残す。地名、施設アイコン、建物、行政境界、交通線などは表示しない。スポット番号はLeSpot側のマーカーとして維持。
- 既存Leaflet/GSIタイルを置換しLeaflet依存を削除。MapLibre GL JSは地図コンポーネントと一緒に遅延読込する。外部タイルの読み込み失敗時は一覧と外部地図リンクを維持。
- CARTOは公開タイルAPIキー要件が変化しており不採用。Stadiaは登録ドメイン認証が必要なため、不用意な新規サービス接続を避けて不採用。
- 参照：OpenFreeMap https://openfreemap.org/quick_start/ 、MapLibre https://maplibre.org/maplibre-gl-js/docs/ 、OpenFreeMap利用条件 https://openfreemap.org/ 。

## 2026-12-06 地図の見た目とスタイルの置き方（オーナー決定、I-18）

- 地図の見た目は公開版（OpenFreeMap bright ベース。地名・施設・建物・公園・水・陰影あり、駐車場なし）を正とする。2026-10-27 の「背景と道路線のみ残す」と、要件書・design.md・AGENTS.md の「道路だけ」はこれで置き換える。
- バス停の記号と名前を消す。OpenFreeMap の実タイル（栄周辺 z14）でバス停は `class: bus`／`subclass: bus_stop`。すべての施設（poi）レイヤーで `subclass: bus_stop` を外す。同日の追加決定で、同じ `class: bus` のバスターミナル（`subclass: bus_station`。オアシス21など）も消す（`class: bus` をまとめて外すため、オアシス21などの名前も地図から消える）。鉄道駅・地下鉄駅（`class: railway`）は残す。
- 歩道・小道・私道（`path`・`service`・`track`）は残す。
- スタイル JSON を自分で置く（OpenFreeMap の quick_start「スタイルを手直しするなら JSON を自分で置く」）。`npm run map:style`（`scripts/map-style.ts`）が bright を取得し、`src/lib/roadMapStyle.ts` で変換して `public/map-style.json` に書き出す。画面は毎回 bright を取って書き換えない。タイル・フォント・記号画像の参照先は OpenFreeMap のまま。
