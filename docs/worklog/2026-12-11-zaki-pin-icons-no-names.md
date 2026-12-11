# 2026-12-11 地図のピンからスポット名を外し、種類の記号と色で区別する（ざき／Claude）

オーナーの要望（2026-12-11）：「地図上にスポット名は出さないで、アイコンとか色で区別つくようにして」。計画の「オーナー判断が要る点」（ホバーの表示を残す、凡例は「使い方・情報」の中だけ、色と記号の割り当て、期限切れは灰色の「？」、選択中は種類の色のまま、名前の切り替えは消す）はすべて既定の案で実装した。違えば直す。

## やったこと

- 地図のピンからスポット名のラベルを消した。名前の左右・隠す処理（`choosePinLabelSide` ほか）、「名前：自動／すべて／なし」の切り替えボタン（`PinNameToggle`）、スマホ幅で警告とボタンを縦に並べる入れ物（`.topLeftStack`）を消した。警告はスマホ・PC とも今までの位置（上 84px）のまま。
- ピンのボタンの読み上げ名「<スポット名>を選択」、`aria-pressed`、`data-spot-id`、`data-pin-genre`、ホバーの `title`（「<スポット名>（<種類>）」）は残した。
- 種類ごとに内側の丸を色で塗り、白い記号を置いた（24×24 の座標の SVG パス。`src/lib/pinTheme.ts` の `PIN_THEMES[*].glyph`）。ベンチ（背もたれの板・座面・脚。線だけで描くと鳥居に見えたので塗りにした）、たばこ（棒・先端・煙）、トイレ（人の形2つと仕切り）、充電（稲妻）、カフェ（カップと湯気）、確認期限切れ（「？」）。
- 色は `src/styles/tokens.css` の `--pin-rest` ほか6つを正本にし、`PinShape.module.css` が `[data-pin-genre]` ごとに内側の丸の塗りを決める（レビュー後の手直しで tokens.css から移した）。TypeScript 側の色（使われていなかった `color`）は消した。
- 白い外形に `--text`（#20282b）の縁取り 1.3（36×42 の座標）を付けた。選択中は種類の色のまま、今までの拡大（`scale(1.13)`）に加えて縁取りを 2.6 にした。hover の赤への色替えはやめた。
- ピンの形の指定（外形・内側の丸・記号）は `src/components/map/PinShape.module.css` に分け、地図のピンと凡例が同じ指定を使う。
- 凡例 `src/components/map/PinLegend.tsx`（＋ `.module.css`）を「使い方・情報」の「使い方（3ステップ）」の次に「地図のピンの見方」として置いた。6種類の見本（地図と同じデータ・同じ形の指定）と表示名、利用者の投稿のピン・現在地の印の見本と説明。見本は `aria-hidden`、意味は文字で書いた。
- 知らせの置き場所の計算（`src/app/App.tsx`）から「ピンの名前」ボタンを外した。
- `design.md`：Place experience の名前の行を書き換え、Notices から「the pin name button」を外し、Design tokens にピンの6色とコントラスト比を足した。

計画と違う点：

- `PinShape.module.css` を足した（計画に無いファイル）。凡例から `MapView.module.css` を読むと、地図より先に読まれる本体の CSS に `.map` などが入り、`maplibre-gl.css` の `.maplibregl-map { position: relative }` が後から勝って、地図の高さが 300px になった（E2E でピンが警告の下に隠れて見つかった）。形だけを別のファイルに分けて直した。利用者の投稿のピンと現在地の印の見本は、凡例の CSS に同じ見た目を書いた（色の値が `MapView.module.css` と二重）。
- `tests/ui-copy.test.tsx` と `tests/e2e/ui-copy.spec.ts` も直した（情報パネルの見出しの一覧に「地図のピンの見方」が入ったため）。変更ファイルは計画の20に、この2つと `PinShape.module.css` を足して23（うち削除3）。
- 選択中の縁取りは `[aria-pressed='true']` で太くする（`MapView` の `.active` と同時に付く属性。凡例は `aria-pressed` を持たない）。

## コントラスト（WCAG の相対輝度の式で計算）

| 色                       | 白との比 |
| ------------------------ | -------- |
| `--pin-rest` #08796f     | 5.28     |
| `--pin-smoking` #6d4c41  | 7.61     |
| `--pin-toilet` #1d4ed8   | 6.70     |
| `--pin-charging` #a21caf | 6.32     |
| `--pin-cafe` #b45309     | 5.02     |
| `--pin-stale` #5f6368    | 6.05     |

縁取り #20282b と地図の明るい色：白 15.00、背景 #f1f3f4 13.48、建物 #edeff2 13.02、公園 #ccebc5 11.61、水 #aadaff 10.13。

## 検証

| コマンド                                                                                                                                    | 結果                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `npm ci`                                                                                                                                    | 成功                                                                                        |
| `npm run check`                                                                                                                             | `format:check` が、コミットしない手元の `.claude/` の18ファイルで失敗。下の各段は個別に成功 |
| `npm run typecheck`                                                                                                                         | 成功                                                                                        |
| `npm run lint`                                                                                                                              | 成功                                                                                        |
| `npx prettier --check . '!.claude/**'`                                                                                                      | 成功                                                                                        |
| `npm test`                                                                                                                                  | 36ファイル・1978件 成功                                                                     |
| `npm run build`                                                                                                                             | 成功                                                                                        |
| E2E 全体 `npx playwright test --trace off --reporter=line`（ローカルの chromium headless shell 1243）                                       | 455 passed・340 skipped・0 failed                                                           |
| 書き換えた6つの spec（pin-overlap・notices・notices-extra・chosen-spot-and-locate-button(-extra)・search-select-names）を `--repeat-each=3` | 324 passed・198 skipped・0 failed                                                           |

- 単体：`tests/pinLabelSide.test.ts` は消した関数だけのテストなので削除。`tests/map.test.tsx` は、ピンに名前の文字が無い・`[data-pin-label]` が無い・`title` と `aria-pressed`、6種類の `data-pin-genre` と記号のパスがどれも違うこと、切り替えボタンが無いこと、投稿のピンと並んでも名前が出ないことに書き換えた。
- E2E `pin-overlap.spec.ts`：近い3件（ベンチ・トイレ・充電）がどれも押せて axe 違反0、地図に名前の文字が無い、切り替えボタンが無く読み上げ名は「〜を選択」、6種類（期限切れ1件）の内側の色がトークンの値でそれぞれ違い記号も違い外形に縁取りがある、キーボード（Tab・Enter）で選ぶと色はそのまま大きくなり縁取りが太くなる、「使い方・情報」の凡例に8つの名前と6色の見本があり axe 違反0、を desktop・mobile・narrow で確かめた。
- 「ピンの名前」ボタンを地図の準備の合図にしていた5つの spec は、ピン（`button[data-spot-id]`）かズームのつまみ（`slide-zoom-control`。同じく地図の部品ができた直後に出る）の待ち合わせに替えた。`notices.spec.ts` の「比べた部品の数」の下限は、ボタンの分だけ1つ減らした。
- 画面写真（リポジトリには入れていない）：1280×800・390×844・320×740 で、地図のピン、選択中、凡例を撮って目で確かめた。390×844（3倍）では6つの記号が見分けられる。1280×800（等倍）では、トイレの人の形が小さく細部はつぶれ気味だが、ほかと形と色で区別できる。「WC」の形には替えていない。

NOT_RUN：実機（iOS Safari・Android Chrome）、読み上げソフト、本番への反映。

## レビュー・テストの結果と手直し（2026-12-11）

- レビュー役：APPROVE。テスト役：PASS。
- テスト役が `tests/e2e/pin-icons-extra.spec.ts` を足した（Space で選ぶと `aria-pressed` が追従、Tab でピンに届きフォーカスの枠が見える、hover で文字が出ず `title` が残り色も変わらない、凡例の見本の記号と色が地図のピンと同じ、近いピンが 1280×800・390×844・320×740 でどれも押せる）。
- コントラスト（テスト役も同じ値を確認）：6色と白は 5.02〜7.61（すべて 4.5 以上）。縁取り #20282b と地図の明るい色は 10.13〜15.00（すべて 3 以上）。
- 色覚の模擬（テスト役、Chromium の Emulate vision deficiencies）：2型（deuteranopia）では rest と stale、toilet と charging の色が近いが、記号の形（ベンチと「？」、人の形と稲妻）で見分けられる。
- 手直し（見た目と動きは変えていない）：
  1. 投稿のピンの紫と現在地の青を `tokens.css` の `--submission-pin`（#5b3fa8）・`--user-location`（#1a73e8）にし、`MapView.module.css` と `PinLegend.module.css` から `var()` で使う（色だけ共通にした。半透明の `rgba` の指定はそのまま）。`design.md` の Design tokens に足した。
  2. 種類ごとの色の切り替え（`[data-pin-genre]`）を `tokens.css` から `PinShape.module.css` の `[data-pin-genre='…'] .inner` に移した。`tokens.css` には色の値だけを残した。
  3. `PinShape.module.css` に、選択中は `.active`（大きさ）と `aria-pressed`（縁取り）が同時に付くことを書いた。
  4. `pin-icons-extra.spec.ts` に、6種類の塗りが手直し前と同じ rgb であること、凡例の投稿・現在地の見本の色を足した。
- 手直し後の検証：typecheck・lint・`npx prettier --check . '!.claude/**'`・build は成功。`npm test` は36ファイル・1978件 成功。E2E の `pin-overlap.spec.ts`・`pin-icons-extra.spec.ts`・`ui-copy.spec.ts` は 49 passed・8 skipped・0 failed（塗りの rgb は手直し前と同じ）。E2E 全体は手直し後には流していない（NOT_RUN）。

## 残り作業

- PR を作るときは、ファイルの削除（`src/components/map/PinNameToggle.tsx`・`src/components/map/PinNameToggle.module.css`・`tests/pinLabelSide.test.ts`）の理由を書き、**`allow-removal` ラベルを付ける**（付けないと `npm run pr:guard` が失敗する）。
- オーナーの確認（既定の案で実装済み）：ホバーの `title` を残すか、凡例の場所、色と記号の割り当て（トイレの濃い青・充電の赤紫）、期限切れは灰色の「？」、選択中は種類の色のまま、名前の切り替えを消すこと。
- 等倍の PC 画面でトイレの記号が細かい。見づらいという声があれば「WC」の形にする。
- ピンの押せる範囲は 34×40px のまま（`design.md` の 44px 未満。以前から）。近くに同じ種類が並ぶと、押すまでどれか分からない（要望どおりの結果）。まとまり（クラスタ）は作っていない。
- 以前から（今回の変更と関係なし。コードの比較による判断で、main での画面確認はしていない）：地図の警告（上 84px）が、スマホ幅ではワンタップの列に、PC では右上の列の「使い方・情報」「スポット一覧を開く」に重なる（警告の「地図を再読み込み」の右端が隠れる）。
- 以前から（テスト役の確認）：narrow（320×740）で詳細を開くと、持ち上げた現在地ボタンがその場所のピンに重なることがある（`NEXT_WORK.md` 候補13 の (a) と同じ）。
- 古いコメント「ほかのピンの名前が重なっていても開けるよう」が `tests/e2e/features.spec.ts`・`tests/e2e/short-screen-details.spec.ts` に残っている（動きには関係なし。1PR の変更ファイル数を抑えるため直していない）。

## 本番反映（2026-12-11）

- PR #43 をマージ（`allow-removal` ラベル付き。CI 緑：`npm run check`、削除・巻き戻し・ブランチの確認）。
- `npm run build && npx wrangler deploy`：Version ID `4e7112df-dba1-4a38-8a9d-1063ef088662`。D1 のマイグレーションはなし。
- `npm run check:live`：OK 18件、WARN 0件、FAIL 0件。
- 公開URL：ピン24件（公開データはすべて rest）に見える文字は0件、「ピンの名前」ボタンは0件、読み上げ名は「〜を選択」のまま。ノリタケの森（`?spot=noritake-garden`）では、実際の地図タイルの上に緑のベンチのピンが名前なしで出て、詳細に名前が出る。初期表示（栄中心・ズーム16）の範囲にはピンが入らないのは以前から。
