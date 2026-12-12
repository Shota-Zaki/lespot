# 改善案 C8：App.tsx の起点・カメラ・選択・パネルの状態を useReducer にまとめる（挙動と DOM は変えない）

日付：2026-12-13　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

## やったこと

- `src/app/viewState.ts`（新規）：状態の型 `ViewState`（`area`・`originSpotId`・`origin`・`selected`・`panel`・`expanded`・`sheetExtent`・`mapBounds`・`pendingViewport`・`cameraKey`・`cameraFit`・`anchoredId` の12個。App にあった state のコメントもここへ移した）、初期値 `initialViewState`（今までの `useState` の初期値と同じ。`origin` は `areas[0]` そのもの）、名前付きの action `ViewAction`（19種）、純粋な `viewReducer`。`react`・`window`・`document` を使わない。
  - 変える値が今と同じなら、同じ state のオブジェクトを返す（`useState` の setter に同じ値を渡したときと同じく、画面を更新しない）。違えば新しいオブジェクトを返し、渡された state は書き換えない。
  - 「どの値でも上書きする」汎用の action は作っていない。
- `src/lib/panel.ts`（新規）：`Panel` 型（`'closed' | 'results' | 'place' | 'info' | 'submission'`）。`src/hooks/` はこれまで `src/app/` を import しておらず、向きを変えないよう、型だけを `src/lib/` に置いた（`viewState.ts`・App・2つのフックがここから import する。循環は無い）。
- `src/app/App.tsx`：12個の `useState` を1つの `useReducer` にした。5か所（`applySpotLink`・`chooseSuggestion`・`chooseArea`・`handleLocated`・`handleLocateReturn`）→ 残りの setter の順に置き換えた。
  - 判断は今の場所に残した：`handleLocated` の「起点として開いた詳細なら何もしない」「継続更新は起点が現在地のときだけ」（`anchoredOpenRef`・`areaRef`）、`chooseArea` の `matchMedia` と `activePanel`（結果を `peek` で渡す）、`updateFilters` の `panel === 'place'`（`closePlace` で渡す）、`reduceResults` の分岐（`shrinkSheet` に大きさを渡す）、`reducePlace` の `expanded`、情報ボタンの `activePanel`（`setInfoOpen` に開くかを渡す）。reducer は前の値を見て判断しない（例外は、元のコードも前の値から求めていた `cameraKey` の +1 と、シートを1段大きくする `extendSheet`）。
  - 描画中の `setAnchoredId(null)` は、同じ条件で描画中の `dispatch({ type: 'clearAnchor' })` にした。描画中の共有URLの処理はそのまま（中で呼ぶ `applySpotLink`・`openResults` が dispatch する）。
  - 子へ渡していた setter（`setPendingViewport`→地図の `onViewportChange`、`setExpanded`→`PlacePanel`、`setSelected`→`ResultsPanel`）は、`useCallback(…, [])` で dispatch を包み、描画ごとに変わらない関数にした（`MapView` は `onViewportChange` を effect の依存に入れているため）。
  - `userLocation`・`filters`・`submissionId`・知らせ・シートの開閉は reducer に入れていない。
- `src/app/ResultsPanel.tsx`：`onSelectedChange: (id: string | null) => void`（「絞り込みをリセット」で `null` を渡すだけ）を `onClearSelection: () => void` にした。DOM は同じ。
- `src/hooks/useLocateLift.ts`・`src/hooks/useNoticeLift.ts`：C6 のレビューの NIT。`renderedPanel` の型を `string | null` から `Exclude<Panel, 'closed'> | null` に戻した（App 側と同じ）。中身は変えていない。
- `tests/viewState.test.ts`（新規、158件）：下の対応表の25通りについて、元の setter の組を同じ順で当てた結果と reducer の結果が等しいこと（3つの開始 state：初期値・値の入った state・一覧を peek で開いた state）／どの action でも渡した state を書き換えないこと（凍結したコピーで例外が出ない、`structuredClone` と比べて変わらない）／完了条件 C8-3 の個別の確認／現在地の座標以外（精度など）を state に入れないこと／変わらないときは同じオブジェクトを返すこと／`cameraKey` が移動ごとに +1 されること。

### 元の setter の組と action の対応

| 元の場所（App.tsx）                              | 元の setter の組（この順）                                                                                                                                                       | action                               |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `applySpotLink`・`chooseSuggestion`              | origin={lat,lon}・area='spot'・originSpotId=id・mapBounds=null・pendingViewport=null・cameraKey+1・cameraFit=false・selected=id・expanded=false・panel='place'・anchoredId=id    | `openSpotAsOrigin { spot }`          |
| `chooseArea`                                     | area=id・origin=地域・mapBounds=null・pendingViewport=null・cameraKey+1・cameraFit=true・selected=null・（スマホ幅で一覧が開いていなければ sheetExtent='peek'）・panel='results' | `chooseArea { id, origin, peek }`    |
| `handleLocated`（カメラを合わせる）              | origin={lat,lon}・area='current'・cameraKey+1・cameraFit=true・mapBounds=null・pendingViewport=null・selected=null                                                               | `focusLocation { point }`            |
| `handleLocated`（継続更新）                      | origin={lat,lon}・area='current'                                                                                                                                                 | `followLocation { point }`           |
| `handleLocateReturn`                             | anchoredId=null・（現在地があれば origin={lat,lon}・cameraKey+1・cameraFit=true・area='current'・mapBounds=null・pendingViewport=null）                                          | `returnToLocation { point \| null }` |
| `selectSpot`                                     | pendingViewport=null・selected=id・expanded=false・panel='place'                                                                                                                 | `selectSpot { id }`                  |
| `selectSubmission`                               | pendingViewport=null・selected=null・expanded=false・（submissionId は別の state のまま）・panel='submission'                                                                    | `selectSubmission`                   |
| `openResults`                                    | sheetExtent='half'・panel='results'・expanded=false                                                                                                                              | `openResults`                        |
| `closePanel`（`dismissPanel` の `flushSync` も） | panel='closed'・selected=null・expanded=false                                                                                                                                    | `closePanel`                         |
| `searchHere`                                     | origin=範囲の中心・area='map'・mapBounds=範囲・pendingViewport=null・selected=null・openResults の3つ                                                                            | `searchHere { viewport }`            |
| `updateFilters`                                  | mapBounds=null・pendingViewport=null・（詳細を出していれば selected=null・panel='closed'）                                                                                       | `filtersChanged { closePlace }`      |
| `extendResults`                                  | sheetExtent=(peek→half、ほか→full)（関数で更新）                                                                                                                                 | `extendSheet`                        |
| `reduceResults`（full・half のとき）             | sheetExtent='half' または 'peek'（peek のときは closePanel）                                                                                                                     | `shrinkSheet { extent }`             |
| `reducePlace`・`PlacePanel` の詳細の開閉         | expanded=true/false                                                                                                                                                              | `setExpanded { expanded }`           |
| 情報ボタン                                       | panel=('info' を描いていれば 'closed'、でなければ 'info')                                                                                                                        | `setInfoOpen { open }`               |
| `retrySpots`                                     | panel='results'                                                                                                                                                                  | `retrySpots`                         |
| 地図の `onViewportChange`                        | pendingViewport=範囲                                                                                                                                                             | `viewportChanged { viewport }`       |
| 一覧の「絞り込みをリセット」                     | selected=null                                                                                                                                                                    | `clearSelection`                     |
| 描画中の起点の印の解除                           | anchoredId=null                                                                                                                                                                  | `clearAnchor`                        |

### 行数（`wc -l`、前 → 後）

| ファイル                          |    前 |    後 |
| --------------------------------- | ----: | ----: |
| `src/app/App.tsx`                 | 1,167 | 1,120 |
| `src/app/viewState.ts`（新規）    |     — |   228 |
| `src/lib/panel.ts`（新規）        |     — |     6 |
| `src/app/ResultsPanel.tsx`        |   139 |   140 |
| `src/hooks/useLocateLift.ts`      |   157 |   158 |
| `src/hooks/useNoticeLift.ts`      |   192 |   193 |
| `tests/viewState.test.ts`（新規） |     — |   415 |

- App.tsx の `useState`（`grep -c`、import の行を含む）：29 → 17。`useReducer` は呼び出し1か所（`grep -c` は import の行を含めて 2）。
- 挙動：変えていない。

### 更新の回数・順序と effect について

- 元のコードでも、1つのイベント・描画の中の複数の setter は React 19 の自動のまとめ（batching）で1回の描画になっていた。今は1回の dispatch で同じ組を変えるので、描画の回数は同じ。描画中の dispatch（`clearAnchor`・共有URLの処理）は、描画中の setState と同じく React がその場で描画し直す。
- 個々の state を依存にしている effect（`[renderedPanel, panel]`・`useLocateLift` の `expanded`・`useSheetCover` の文字列・`MapView` の `cameraKey`・`origin` など）は、分割代入した値で比べる。変えない値は前と同じ値・同じオブジェクトのまま（`{ ...state, ...changes }`）なので、発火する時は前と同じ。`origin` は前と同じく、スポット・現在地のときは毎回新しいオブジェクト、地域と「このエリアを検索」は渡したオブジェクトそのもの。
- 何も変わらない action は同じ state を返すので、前と同じく画面を更新しない（`useState` は同じ値なら描画自体を省くことがあり、`useReducer` は描画関数を1回呼んでから省く。どちらも DOM の反映・effect は起きない）。
- `MapView` の `onViewportChange` は前（setter）と同じく描画ごとに変わらない関数。

## 確かめたこと

- 開始時の確認：`git fetch origin` の後、`git diff --name-only origin/main...origin/noda` は空。`gh pr list` で開いている PR は #74（suzaki 自身。`README.md`・`docs/`・`package.json`・`scripts/register-prepared-spots.ts`）だけで、今回のファイルは触っていない。ローカルの未 push の commit（C1〜C7、HEAD 775cd91）の上に積む指示のため、ブランチの切り替え・`git merge origin/main` は行っていない（PR を作る前に行う）。
- `npx vitest run tests/viewState.test.ts`：158件 通過。
- `npm ci`：成功（終了コード 0）。
- `npm run check`：終了コード 0。64ファイル・3,023件 通過（`npm ci` の前と後の2回）。
- DOM の比べ方（一時スクリプト、commit しない）：変更前と変更後でそれぞれ `npm run build` → `npx vite preview --port 4173` を立て、同じ Playwright のスクリプト（`/api/spots` は `data/bootstrap-spots.json`、`/api/submissions` は架空の投稿1件、地図のタイルは止める、日付を固定）で、`main` の outerHTML（`#spot-map` の中身は空にしてから）と、その時のパス・クエリを保存した。
  - 状態（1280×800 と 390×844 のそれぞれ）：起動直後／一覧を開く（390px はつまみを押した後も）→ 閉じる／「屋内」で絞った一覧／`/?spot=<公開データの最初のID>` の詳細 → 「詳細を見る」→ 閉じる → 戻る（`history.back()` で `?spot=` へ）→ 進む／存在しないスポットの共有URL／検索欄の候補 → 候補を選ぶ（起点がスポット）→ 一覧 → 地域を「矢場町」に変える／情報パネルを開く → 閉じる／読み込みの失敗（`/api/spots` が 500）／現在地を許可した起動（起点が現在地）→ 一覧 → 共有URLの詳細 → 現在地ボタン／保存済み・投稿のシート。計47個（読み込みの失敗の流れは1個ずつ）。
  - 変更前に2回回して47個すべて同じ（揺れ0）。変更後も47個すべて変更前と**完全に同じ**（URL の行も同じ）。
- `npm run build` の後 `npx playwright test`（全件）：897 passed / 1,026 skipped / 0 failed（4.2分、1回目で全件通過。C7 の時と同じ件数）。計画の個別の E2E（`origin-and-filters`・`spot-link`・`chosen-spot-and-locate-button*`・`initial-view*`・`search`・`covered-controls*`）も先に回して 317 passed / 283 skipped / 0 failed。既知の揺れ（`live-check-extra.test.ts` の時間待ち、`tests/e2e/notices-extra.spec.ts:133`）は今回は出なかった。
  - 地図のカメラの動き（`cameraKey`・`cameraFit`）は DOM に出ないため、E2E（`initial-view*`・`chosen-spot-and-locate-button*`・`origin-and-filters`・`spot-link`）で確かめた。
- 束の大きさ（`npm run build`、前 → 後、バイト。かっこ内は `gzip -9`）：
  - main の JS：135,056（41,541）→ 137,158（42,038）。+2,102 バイト（gzip +497）。reducer と action の分。
  - main の CSS：42,704（9,195）→ 同じ（同じファイル名）。
  - global の JS：308,452（92,994）→ 同じ（同じファイル名）。
  - global の CSS：1,949（1,025）→ 同じ。
  - MapView の JS：14,764 → 14,764（参照する main のファイル名だけ変わった）。
- GPS：現在地は reducer の中で `{ lat, lon }` だけを state に入れ（今までと同じ）、URL・ログ・ストレージには書いていない。
- 完了条件：
  - C8-1：`grep -c "useState" src/app/App.tsx` → 17。`useReducer(` の呼び出しは1か所（`grep -c "useReducer"` は import の行を含めて 2）。
  - C8-2：`grep -nE "react|window|document" src/app/viewState.ts` → 0件。
  - C8-3：`tests/viewState.test.ts` が通る（158件。計画に書かれた確認をすべて含む）。
  - C8-4：`wc -l src/app/App.tsx` → 1,120。**1,080 以下を満たさない**。12個の state のコメントと setter の組は減った（−115行）が、分割代入（14行）・子へ渡す3つの `useCallback`（12行）・dispatch の呼び出しで増えた分がある。行数のために判断を reducer へ移す（計画が避けるとしている形）や、範囲外の部分を動かすことはしていない。
  - C8-5：上の DOM の比べ方で47個すべて同じ。
  - G1：`npm run check` 終了コード 0。G2：E2E の失敗 0（`origin/main` での skip の数は測っていない）。
  - G3〜G5（この commit の分）：削除なし。変更8ファイル（`M` App.tsx・ResultsPanel.tsx・useLocateLift.ts・useNoticeLift.ts、`A` viewState.ts・panel.ts・テスト・作業記録）。既存のテストの変更なし（`tests/viewState.test.ts` の追加だけ）。`api/`・`server/`・`worker/`・`design.md`・`package*.json`・`data/` なし。`origin/main...HEAD` 全体には、まだ push していない前の commit（C1〜C7）が入っているため、G3〜G5 の判定は PR の単位で改めて行う。
  - G7：新しいソースファイルは 228・6 行。
- できなかったもの：`origin/main` での E2E の skip の数は測っていない（G2 の skip の比較は NOT_RUN）。

## レビューの指摘への対応（2つ目の commit）

- SHOULD（テストが `toEqual` だけで参照を見ていない）：`tests/viewState.test.ts` に次を足した（158件 → 234件、+76件）。
  - 対応表の25通り × 3つの開始 state のそれぞれで、元の setter の組が触らないキーは、reducer の結果でも `toBe(start[key])`（同じ値・同じ参照）であること（75件）。
  - `chooseArea` の `origin` が渡した `areas` の要素そのもの（`toBe`）であること（既存のケースに追加）。`searchHere` の `origin` が `viewport.center`、`mapBounds` が `viewport` そのものであること（1件）。
  - 「値が変わらなければ同じ state を返す」確認を、`openResults`（half・results・expanded=false で開いている state から）、`setExpanded(false)`（閉じている state から）、`shrinkSheet`（half→half、peek→peek）に広げた（既存のケースに追加）。
  - 実装の側は、足したテストがすべてそのまま通ったので変えていない（参照の扱いは元の setter と同じだった）。
- NIT：`src/app/viewState.ts` の `chooseArea` に「元の chooseArea と同じく、expanded・originSpotId は変えない」のコメントを足した。
- (a) C8-4 の行数：App.tsx は 1,120 行で、1,080 行以下は未達。減らさなかった理由は、残りの行の多くが App 側に残した判断（`anchoredOpenRef`・`areaRef`・`matchMedia`・`activePanel`・`panel === 'place'`・シートの大きさの分岐）と、それを action に渡す dispatch の呼び出しだから。計画は「判断は App に残し、reducer は描画時の値で判断し直さない」としており（同じ描画で積まれた更新があると結果が変わりうるため）、行数のために判断を reducer へ移すことはしなかった。分割代入（14行）と、子へ渡す関数を描画ごとに変わらないものにする `useCallback`（12行）も、挙動を変えないために要る。
- (b) 同じ値のときの描画：`useState` の setter は、同じ値なら描画そのものを省くことがある（eager bail-out）。`useReducer` は reducer を描画の中で呼ぶので、同じ state が返っても App の描画関数をいったん走らせ、その結果を捨てる（子の描画・DOM の反映・effect は起きない）。描画関数が1回余分に呼ばれることはあるが、見た目と effect の発火は変わらない（DOM の比べ方47個と E2E 全件で確かめた）。
- `npm run check`：終了コード 0（64ファイル・3,099件 通過）。

## 残り

- 次の PR（C9：`useAuth()`。挙動が変わる）。
- C8-4（App.tsx を 1,080 行以下）は未達。続けて減らすなら、計画の Q3 の候補（右上のボタンの列の JSX、フォーカスの戻り先を探す関数、共有）を別の PR で。
- 気づいたが直していないこと：`PlacePanel` は `onExpandedChange` に、`ResultsPanel` は `onFiltersChange`（`setFilters` そのもの）を受けたまま。`TASKS.md`・`NEXT_WORK.md`・`AI_WORK_STATE.md` には C 系の行が無いため更新していない（C7 までと同じ）。
