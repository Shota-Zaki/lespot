# テスト方針

2026-12-12 に、いまの構成（Cloudflare Workers ＋ D1）と CI に合わせて「現行の構成でのテスト」と「CI」を足しました。下の表と、その後の段落は前からの記述です（published.spec.ts の段落と `npm run check` の段落には注を付けました）。

## 現行の構成でのテスト（2026-12-12 追記）

| 層                    | 検証内容                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vitest Worker（D1）   | `tests/worker.test.ts`・`tests/user-api.test.ts`・`tests/submissions-api.test.ts`・`tests/auth.test.ts`・`tests/limiter.test.ts`。`worker/index.ts` の `handleRequest` を、`migrations/` をすべて適用した D1 相当の DB（`tests/helpers/migratedD1.ts`。`scripts/node-d1.ts` が `node:sqlite` の上に D1 の API を再現）で呼ぶ。管理 API の 2MB の上限（413）もここで確かめる |
| Vitest 登録スクリプト | `tests/register-spots-d1.test.ts`・`tests/register-spots-d1-extra.test.ts`（`npm run data:register:d1` の差分・SQL・判定）                                                                                                                                                                                                                                                  |
| Vitest 点検           | `tests/live-check.test.ts`・`tests/live-check-extra.test.ts`（`npm run check:live`）                                                                                                                                                                                                                                                                                        |
| Vitest 旧構成         | `tests/database.test.ts` は旧構成（`api/`・`server/database.ts`）のテスト。旧サイト用のコードを消すまで残す                                                                                                                                                                                                                                                                 |
| Playwright            | `tests/e2e/*.spec.ts`。`playwright.config.ts` の3つの project（desktop、mobile＝iPhone 13 の大きさ、narrow＝320×740）。`npm run build` 済みの `dist/` を `vite preview`（127.0.0.1:4173）で配信する。Worker と D1 は動かさない                                                                                                                                              |

- E2E の `/api/spots` は、画面のテストが `page.route` で `data/bootstrap-spots.json` などを返す。ログイン済みの画面（`tests/e2e/signed-in.spec.ts`）は `/api/auth-providers`・`/api/auth/get-session` などを差し替える。地図のタイル（`https://tiles.openfreemap.org/**`）も差し替えるか止める。本物の Worker・D1・ログインを通したブラウザの確認は E2E に入っていない。
- `E2E_BASE_URL` を付けると、`vite preview` を立てずにそのURLへ向ける（`playwright.config.ts`）。
- 公開中のサイトの点検は `npm run check:live`（GET だけ。[OPERATIONS.md](OPERATIONS.md) の「定期点検」）。

## CI（2026-12-12、PR #54）

`.github/workflows/pr-check.yml` が main への PR ごとに動きます。

| ジョブ  | 内容                                                                                                                                                                                                                                                                                                              |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `guard` | `scripts/pr-guard.ts`。ファイルの削除・`data/` の件数の減少・巻き戻し・作業ブランチ・「Add files via upload」の確認（`allow-removal` ラベルで削除を許す）                                                                                                                                                         |
| `check` | `npm ci` → `npm run spots:check` → `npm run check`                                                                                                                                                                                                                                                                |
| `e2e`   | `npm ci` → `npx playwright install --with-deps chromium` → `npm run build` → `npx playwright test --reporter=line --shard=N/4`。4つのシャード（`E2E（Playwright） 1/4`〜`4/4`）を同時に流す（2026-12-13、改善案 D2）。失敗したときは `test-results/` をシャードごとに `playwright-test-results-N` の名前で7日残す |

## 前からの記述

| 層                        | 検証内容                                                                           |
| ------------------------- | ---------------------------------------------------------------------------------- |
| TypeScript                | strict、未使用、配列境界、全src/scripts/tests                                      |
| ESLint / Prettier         | TSとHooksの静的解析、整形統一                                                      |
| Vitest core               | Haversine既知値、距離境界/同距離順、AND検索、無料/不明/期限切れ、URL構築           |
| Vitest boundary           | JSON未知版/重複/座標逆転/不正URL/日付/fixture/非公開拒否、CSV引用符/BOM/非公開除外 |
| Vitest React              | フィルター操作、リセット、0件、GPS拒否、読込失敗→再試行                            |
| CLI                       | 不正CSVで前回JSONが変化しないこと                                                  |
| Playwright PC/390px/320px | 本番previewの検索→カード→地図ピン→一覧、外部リンク、拒否、再試行、キーボード、axe  |
| ブラウザ                  | 320/390px・PCの視覚確認、タイル表示、リンク・focus                                 |
| 公開前実機                | iOS Safari/Android Chromeの実GPS/外部アプリ、読み上げ、施設位置照合                |

Playwrightのネットワークfixtureはtestsからの合成データのみ。本番public/へコピーしない。テスト合格は施設情報の真偽やStreet View撮影範囲を証明しない。

published.spec.tsはspots.jsonを差し替えず、初期実データの読込（2026-12-12 注：いまは `/api/spots` を `page.route` で `data/bootstrap-spots.json` の内容に差し替えている）・検索・ピン到達・カードfocus・出典展開・axe・横幅を確認する。タイル失敗は意図的に再現する。Vitestは実データのCSV書出し→再取込一致と数式セル拒否も検証する。

地図単体テスト（`tests/roadMapStyle.test.ts`）では、自前のスタイル `public/map-style.json` に motorway〜path の道路線があること、駐車場・バス停・バスターミナル（`class: bus`）を全施設レイヤーで外し駅は残すこと、参照先がOpenFreeMapだけであること、帰属表示と生成元・取得日があることを確認する（2026-12-06 オーナー決定）。`tests/map.test.tsx` はスタイルURL・customAttribution・状態（ok／unavailable／tilesFailed）と「地図を再読み込み」、地図マーカーのクリック・キーボードと拡大縮小操作を確認する。`tests/e2e/map-degraded.spec.ts`（PC/390px/320px）はタイルやスタイルを止めた状態で警告・再読み込み・帰属表示・一覧・スポット選択・外部地図リンク・axeを確認し、タイルが戻った後の再読み込みで警告が消えることも確かめる。

個別スポットの共有URL（I-22）は、`tests/spotLink.test.ts`（`spot` の読み取り・不正な値の区別・`spot` だけの入れ替え・共有用URL）、`tests/spot-link-ui.test.tsx`（`/?spot=<ID>` で詳細を開く、無い・不正なIDで通常の画面へ戻る、読み込み失敗→再試行、開閉のURLへの反映と履歴を増やさないこと、戻る・進む、ページ内リンクの `popstate` で展開・起点が変わらないこと、ページ内リンクの後も ×・スポットの切り替え・戻る進むと現在地の追従（ピンから開いた詳細は起点が動く、共有URLの詳細は閉じない）がふだんどおりであること、絞り込みで結果に無いスポットを開かないこと（一覧は開いたまま）と絞り込みを外した後は開けること、遠い現在地でも詳細が閉じないこと、「共有」ボタンの3通りと二度押し、利用者の投稿では付けないこと）、`tests/e2e/spot-link.spec.ts`（PC/390px/320px。本番ビルドで同じ流れ、規約ページからの「戻る」、「地図へスキップ」を押しても展開が保たれること、その後の ×・スポットの切り替えと、展開した共有URLの詳細が現在地の更新で閉じないこと、ブラウザの「戻る」「進む」で履歴の間を移ったときの開閉、絞り込みで結果に無いスポットを「戻る」で開かず絞り込みを外すと開けること、共有シートを開いている間の二度押しで何も出ないこと、URLとストレージに現在地が入らないこと、axe・横幅）で確認する。E2Eのクリップボードと共有シートは差し替えで、実物は確認していない。

`npm run check` はE2Eを含まない。`npm run release:check` は実データ0件/期限切れを拒否した後、checkとE2Eを順に実行する。実績はVERIFICATION。（2026-12-12 注：E2E は CI の `e2e` ジョブでも PR ごとに動く。上の「CI」。）
