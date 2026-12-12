# 改善案 D5：e2e の `waitForTimeout` を条件待ちに（7か所）、残す8か所に理由のコメント

日付：2026-12-13　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

## やったこと

- 開始時に数え直した：`tests/e2e` の `waitForTimeout` は 15か所・7ファイルで、計画の表と同じ（D3a・D3b の後なので行番号だけずれていた）。分類も前後のコードを読み直して計画どおり（置き換え 7、残す 8）。
- `tests/e2e/helpers.ts` に `waitUntilSteady(read, message, intervals?)` を足した。`read` の値（JSON にして比べる）が2回続けて同じになるまで `expect.poll` で待つ。4ファイルで使うので helpers に置いた。既存の各ファイルの `settle`・`settleList` は変えていない（この PR の目的の外）。
- `pin-visual-extra.spec.ts` だけで使う2つの関数をそのファイルに足した：`pinTransitionsDone`（ピンのボタンの中の `getAnimations({ subtree: true })` の `finished` をすべて待つ。hover が外れて transition が取り消されたときも止まらないよう `allSettled`）、`settleHover`（`:hover` が付いた／外れたのを待ってから `pinTransitionsDone`）。ピンの hover・選択の見た目は `.pinIcon` の 150ms の transition（`src/components/map/MapView.module.css`）。
- テストの確かめる内容（何を測り、何を期待するか）は変えていない。`src/` は変えていない。

### 置き換えた7か所

| 場所（前の行）                          | 前                                                              | 後                                                                                                                                           | 理由                                                                                                                                                         |
| --------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pin-hit-area.spec.ts:56`（`openMap`）  | 知らせを閉じた後 `waitForTimeout(300)`                          | `waitUntilSteady`（`data-zoom` と全部のピンの svg の箱が2回続けて同じ）                                                                      | 「ピンが出て地図が止まるまで待つ」が目的なので、止まったことを値で待つ                                                                                       |
| `pin-visual-extra.spec.ts:38`（`open`） | 知らせを閉じた後 `waitForTimeout(600)`                          | `expect(close).toHaveCount(0)` → `waitUntilSteady(measure(page, 'e2e-vis-1'))`                                                               | 同上。測る値そのもの（箱・ズーム・隣のピンとの差）が止まるのを待つ                                                                                           |
| `pin-visual-extra.spec.ts:77`           | hover の後 `waitForTimeout(400)`                                | `settleHover(page, id, true)`（`:hover` が付く → transition がすべて終わる）                                                                 | hover の見た目（CSS の transition）が終わってから測る                                                                                                        |
| `pin-visual-extra.spec.ts:80`           | hover を外した後 `waitForTimeout(400)`                          | `settleHover(page, id, false)`                                                                                                               | hover が外れた見た目に戻り切ってから次へ                                                                                                                     |
| `pin-visual-extra.spec.ts:88`           | 選んだ後 `waitForTimeout(600)`                                  | `pinTransitionsDone` → `waitUntilSteady(measure(page, id))`                                                                                  | 選択中の見た目の transition と、選んだことによる地図の動きが終わってから測る                                                                                 |
| `initial-view-extra.spec.ts:485`        | 一覧を開いた（full ならつまみを押した）後 `waitForTimeout(400)` | 一覧の高さが `waitUntilSteady`。full のときは、つまみを押す前の高さより大きくなるのを `expect.poll` で待ってから、もう一度 `waitUntilSteady` | 「大きさが落ち着いた後の高さ」を `before` として測るため。full で押す前の高さのまま止まって見える取り違えを防ぐ                                              |
| `covered-controls-extra.spec.ts:734`    | キーで拡大縮小した後 `waitForTimeout(1000)`                     | `waitUntilSteady`（`data-zoom` と `__measures` が、間を 500ms 空けて2回続けて同じ。`intervals: [500]`）                                      | 拡大縮小の動きと、その後の測り直しが終わってから数える。後から来る測り直しを数え漏らさないよう、既定（100ms）より長い 500ms の間隔で「変わらない」ことを見る |

### 残した8か所（直前の行に `// waitForTimeout のまま：` で始まる理由のコメントを足した）

| 場所（後の行）                                                 | 理由                                                                                               |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `initial-view-extra.spec.ts:174`（600ms）                      | 読み込み前にドラッグした後、一定時間たってもズームが変わらないことを確かめる（起きないことの確認） |
| `initial-view-extra.spec.ts:179`（1000ms）                     | データが届いた後、一定時間たっても合わせ込み（ズーム・中心の変化）が起きないことを確かめる         |
| `initial-view-extra.spec.ts:256`（1200ms）                     | 現在地ボタンの後、一定時間たっても「このエリアを検索」が出ないことを確かめる                       |
| `initial-view.spec.ts:478`（800ms）                            | データが届いた後、一定時間たってもズームが変わらないことを確かめる                                 |
| `initial-view.spec.ts:495`（500ms、`expectSameCamera`）        | 絞り込みを変えた後、一定時間たってもズームと中心が変わらないことを確かめる                         |
| `locate-button-over-pin.spec.ts:188`（300ms、`dragMap`）       | マウスを止めたまま時間を置いてから離し、慣性で地図が動かないようにする（待つ相手の状態が無い）     |
| `locate-button-over-pin.spec.ts:210`（300ms、`touchDragMap`）  | 指を止めたまま時間を置いてから離す（同上）                                                         |
| `locate-button-over-pin-extra.spec.ts:208`（300ms、`dragMap`） | マウスを止めたまま時間を置いてから離す（同上）                                                     |

## 確かめたこと

### 開始時の確認

- HEAD `3ef1d42`（指揮役の指示で、ブランチの切り替え・`git merge origin/main` はしていない）。
- `git log origin/main..origin/noda`：0件。`gh pr list --state open`：#79（suzaki 自身）だけ。相手のブランチ・PR で同じファイルを触っているものは無い。

### コマンドと結果

- `npx prettier --write`（変えた8ファイル）・`npm run typecheck`・`npx eslint tests/e2e`：エラー0。
- `npm run build` の後、変えた4ファイルを1回：60 passed / 39 skipped / 0 failed。
- くり返し（`--repeat-each=20`、置き換えた待ちを含むテスト）：
  - `pin-hit-area.spec.ts`・`pin-visual-extra.spec.ts`（全部のテストが `openMap`／`open` を通る）：**420 passed / 0 failed**（2.5分）。
  - `initial-view-extra.spec.ts` の「一覧が half／full で開いているときに地域を選ぶと…」と `covered-controls-extra.spec.ts` の「dragging and zooming the map does not re-measure every frame」（`-g`）：180件中 **100 passed / 80 skipped / 0 failed**（53秒）。
- 計画の D5-3（変えた4ファイル全体を `--repeat-each=10`）：990件中 **600 passed / 390 skipped / 0 failed**（3.5分）。
- `npm ci`：成功。`npm run check`：終了コード 0（vitest 65 ファイル・3,106 件すべて通過。前と同じ件数）。
- `npx playwright test`（全件、手元 12 workers）：**897 passed / 1,026 skipped / 0 failed**（4.4分）。前と同じ。
- `npx playwright test --list`：`Total: 1923 tests in 45 files`（前と同じ）。
- 既知の揺れ（`live-check-extra.test.ts`・`spot-link.spec.ts:62`・`notices.spec.ts:725`）：今回の実行では出なかった。

### 完了条件

- G1：`npm run check` 終了コード 0 → 満たす。
- G2：全件 897 / 1,026 / 0 → 満たす。
- G3：削除なし。変更ファイル9（e2e 8＋この作業記録）→ 満たす。
- G4：`src/`・`api/`・`server/`・`worker/`・`data/`・`package*.json`・`.github/`・`design.md` を触っていない → 満たす。
- G5：vitest 3,106 件・Playwright `--list` 1,923 件、前と同じ → 満たす。
- G6：この作業記録 → 満たす。
- G7：この commit の追加行の `waitForTimeout` は、残す所の `// waitForTimeout のまま：` のコメントの8行だけ（呼び出しの追加は0）→ 満たす。
- D5-1：`grep -c "waitForTimeout(" tests/e2e/*.ts` の合計が **8**（initial-view-extra 3・initial-view 2・locate-button-over-pin 2・locate-button-over-pin-extra 1）。なお計画の書き方 `grep -c "waitForTimeout"`（括弧なし）だと、D5-2 で求められている理由のコメント（`// waitForTimeout のまま：`）も数えるので 16 になる。D5-1 と D5-2 は字面どおりには両立しないため、呼び出しの数（括弧つき）で数えた。
- D5-2：`grep -B1 "waitForTimeout(" tests/e2e/*.ts` で、8か所すべての直前の行が `// waitForTimeout のまま：` で始まる → 満たす。
- D5-3：4ファイルを `--repeat-each=10` で 0 failed（上）→ 満たす。

### できなかったもの

- CI での確認：NOT_RUN（push・PR は指揮役の指示でしていない）。

## 残り

- 次の PR：D4（単体テストの `make`・`found`）。
- 気づいたが直していないこと：各 spec にある `settle`（`initial-view`・`initial-view-extra` など）・`settleList`（`covered-controls-extra`）は `waitUntilSteady` と同じ考え方の待ちだが、中身の違いがあり、この PR の目的の外なので寄せていない。
