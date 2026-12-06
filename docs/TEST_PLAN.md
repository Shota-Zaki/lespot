# テスト方針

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

published.spec.tsはspots.jsonを差し替えず、初期実データの読込・検索・ピン到達・カードfocus・出典展開・axe・横幅を確認する。タイル失敗は意図的に再現する。Vitestは実データのCSV書出し→再取込一致と数式セル拒否も検証する。

地図単体テスト（`tests/roadMapStyle.test.ts`）では、自前のスタイル `public/map-style.json` に motorway〜path の道路線があること、駐車場・バス停・バスターミナル（`class: bus`）を全施設レイヤーで外し駅は残すこと、参照先がOpenFreeMapだけであること、帰属表示と生成元・取得日があることを確認する（2026-12-06 オーナー決定）。`tests/map.test.tsx` はスタイルURL・customAttribution・状態（ok／unavailable／tilesFailed）と「地図を再読み込み」、地図マーカーのクリック・キーボードと拡大縮小操作を確認する。`tests/e2e/map-degraded.spec.ts`（PC/390px/320px）はタイルやスタイルを止めた状態で警告・再読み込み・帰属表示・一覧・スポット選択・外部地図リンク・axeを確認し、タイルが戻った後の再読み込みで警告が消えることも確かめる。

`npm run check` はE2Eを含まない。`npm run release:check` は実データ0件/期限切れを拒否した後、checkとE2Eを順に実行する。実績はVERIFICATION。
