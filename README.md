# LeSpot

名古屋周辺の休憩スポット（ベンチ・休憩スペース、喫煙所、トイレ、充電、カフェ）を地図から探すWebアプリです。
閲覧は無料で、ログインは不要です。2027年2月のWeb公開に向けて開発しています。

## URL

| 何                                                                | URL                                                                                             |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 公開サイト                                                        | https://lespot.zakkolab.com/                                                                    |
| 管理画面                                                          | https://lespot.zakkolab.com/admin.html                                                          |
| 公開API                                                           | https://lespot.zakkolab.com/api/spots                                                           |
| 旧サイト（Google AI Studio。古い版。2026-12-05 時点で8件）        | https://lespot.ai.studio/                                                                       |
| 旧サイト（Vercel ＋ Upstash Redis。古い版。2026-12-07 時点で2件） | https://lespot-lac.vercel.app/                                                                  |
| リポジトリ                                                        | https://github.com/Shota-Zaki/lespot （旧 `suzaking/lespot` から移転済み）                      |
| 手元での確認（旧構成のサーバー）                                  | http://localhost:3000 （`npm run dev`）                                                         |
| 手元での確認（本番と同じ構成）                                    | http://localhost:8787 （`npm run cf:dev`。ログイン・お気に入り・口コミのAPIはこちらだけで動く） |

公開サイトは Cloudflare Workers ＋ D1 で動いています（2026-12-05に公開。[docs/CLOUDFLARE.md](docs/CLOUDFLARE.md)）。旧サイト2つは 2026-12-07 時点で応答があります（データもコードも古い版）。止める時期はオーナーが決めます（未定）。リポジトリの `api/`・`server/`・`server.ts`・`vercel.json` は旧構成用で、それまで残します。

## いまの状態

| 機能                                                       | 状態                                                                                                       |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 地図・検索・スポット詳細                                   | 公開中                                                                                                     |
| スポットの共有URL（`/?spot=<スポットID>`）と「共有」ボタン | 公開中（2026-12-07）                                                                                       |
| 管理画面でのスポット編集                                   | 公開済み。使うには管理キーの登録が必要（オーナー作業）                                                     |
| スポットのファイル管理（`data/spots/`、25件）              | 25件を公開中。追加分のDBへの登録はオーナーが行う                                                           |
| Cloudflare Workers ＋ D1                                   | 公開中                                                                                                     |
| Google／LINEログイン                                       | 実装済み。Google・LINE側の設定が済むまで「準備中」と表示                                                   |
| お気に入りのアカウント保存、口コミ、アカウント削除         | 公開済み。アカウント保存と口コミの投稿はログインの設定後に使える（端末内の保存と口コミの閲覧は今も使える） |
| 利用者によるスポット投稿（3人の確認で公開）                | 公開済み（2026-12-05）。投稿・確認はログインの設定後に使える（公開済みの投稿の表示は今も動く）             |
| 広告                                                       | 未着手                                                                                                     |
| チャット、混み具合                                         | 作りません（[docs/REQUIREMENTS.md](docs/REQUIREMENTS.md)で決定済み）                                       |

進み具合の正本は[TASKS.md](TASKS.md)と[NEXT_WORK.md](NEXT_WORK.md)です。

## 画面

- **地図がメイン：** MapLibre GL JS＋OpenFreeMapで、OpenFreeMap bright をもとにした地図（地名・施設・建物・公園などあり、駐車場とバス停なし）を表示します。スタイルは `public/map-style.json` に自前で置き、`npm run map:style` で作り直します（2026-12-06 決定、[docs/DECISIONS.md](docs/DECISIONS.md)）。
- **PC：** 全画面の地図の上に、必要なときだけ検索結果とスポット詳細のパネルを出します。
- **スマートフォン：** 常に出ているのは検索バーと小さな操作ボタンだけです。検索結果とスポット詳細は下からのシートで表示し、上下にドラッグして大きさを変えられます。
- **検索：** 地域、現在地（許可したときだけ）、名称、カテゴリ、料金、半径で絞り込めます。地図を動かしたあとは「このエリアを検索」で、見えている範囲のスポットに絞れます。
- **スポット選択：** 地図のマーカーと一覧が連動します。地図アプリ・徒歩ルートへは外部リンクで移ります。

画面デザインの正本は[design.md](design.md)です。Googleマップの操作を参考にしていますが、Googleの地図データ・写真・口コミ・経路APIは使っていません。

## スポットを追加する

スポットは `data/spots/` に1件1ファイル（`<id>.json`）で置きます。アプリの画面やDBの管理キーは使いません。

- 手順：[docs/ADDING_SPOTS.md](docs/ADDING_SPOTS.md)（GitHubの画面だけで追加する方法と、手元で追加する方法）
- Geminiに頼むとき：最初に[docs/GEMINI_START.md](docs/GEMINI_START.md)を読ませ、続けて[docs/GEMINI_SPOT_PROMPT.md](docs/GEMINI_SPOT_PROMPT.md)の文面を貼ります。
- 検査：`npm run spots:check`。PRを作ると同じ検査が自動で動き、直す場所が日本語で表示されます。
- DBへの登録：PRがmainに入ったあと、オーナーが `npm run data:register:d1` で行います（手順は[docs/ADDING_SPOTS.md](docs/ADDING_SPOTS.md)の「DBへの登録」）。

確認できていない料金・設備は書きません。Googleマップ、口コミサイト、個人ブログは根拠にしません。

## 開発

Node.js 24、React 19、Vite 8、TypeScript strict、CSS Modules、MapLibre GL JS、Zod を使います。依存は`package-lock.json`で固定しています。

```bash
npm ci
npm run dev          # 旧構成のサーバー（Express）。http://localhost:3000
npm run cf:dev       # 本番と同じ構成（Cloudflare Worker＋ローカルD1）。http://localhost:8787
npm run check        # 型・Lint・整形・単体テスト・データ検証・ビルド
npm run spots:check  # スポットファイルだけの検査
npm run release:check  # 上に加えてブラウザE2E
npm run check:live   # 公開サイトの点検（GETだけ。手順は docs/OPERATIONS.md）
npm run task-progress  # TASKS.md と NEXT_WORK.md の進み具合を手元の画面で見る（ファイルは変更しない）
```

- `npm run dev` は Upstash の設定が無ければ、`data/bootstrap-spots.json` を初期値にしたメモリ内のデータで動きます（止めると元に戻ります）。
- ログイン、お気に入り、口コミのAPIは Cloudflare Worker にだけあります。`npm run dev` では「準備中」と表示されます。
- 管理画面のキーは環境変数`LESPOT_ADMIN_TOKEN`で渡します。キーをGitHub、画面のソース、ブラウザの保存領域に置きません。

## 共同開発のルール

複数の人とAI（Claude、Gemini）で開発しています。

- 作業ブランチは人ごとに固定です（ざき：`suzaki`、rikNoda2525：`noda`）。`main`へは Pull Request だけで入れます。
- GitHubの画面の「Upload files」は使いません。
- 手順の正本は[CONTRIBUTING.md](CONTRIBUTING.md)、AI向けの共通ルールは[AGENTS.md](AGENTS.md)です。

## 運用上の決まり

- スポットの位置は代表の座標です。入口・席・空席・営業時間を保証しません。
- 利用条件と出典を確認したスポットだけを載せます。確認期限が切れたスポットは、その旨を表示します。
- 現在地は、利用者が許可したときだけ取得し、保存しません。
- 地図の表示では、OpenFreeMapへIPアドレスと地図の表示範囲が伝わります。現在地は送りません。
- 無料枠の範囲で運用します。有料プランへの変更はしません。

## 文書

[ドキュメント一覧](docs/README.md) /
[要件](docs/REQUIREMENTS.md) /
[Cloudflareの構成](docs/CLOUDFLARE.md) /
[運用](docs/OPERATIONS.md) /
[アーキテクチャ](docs/ARCHITECTURE.md) /
[旧サイトのDB運用](docs/DB_OPERATIONS.md) /
[データ根拠](docs/DATA_EVIDENCE.md) /
[検証結果](docs/VERIFICATION.md) /
[AI共同作業ガイド](GEMINI.md)
