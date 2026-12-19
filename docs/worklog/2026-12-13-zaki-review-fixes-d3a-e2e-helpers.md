# 改善案 D3a：e2e の中身が同じヘルパーを tests/e2e/helpers.ts に寄せる（前半16ファイル）

日付：2026-12-13　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

## やったこと

- `tests/e2e/helpers.ts` を新しく作り、2つ以上の spec で中身が同じだった定義を、今の中身のまま export した：`type Box`・`listButton`・`results`・`resultsGrip`・`placeSheet`・`bar`・`closeNotice`・`sheetHeight`・`hasWebGl`・`intersects`・`expectAccessible`（axe ＋ 横にはみ出さない）・`expectNoAxeViolations`（axe だけ）。
  - axe だけの関数の名前は `expectNoAxeViolations` にした。`covered-controls.spec.ts`・`keyboard-sheets.spec.ts` に、同じ名前・同じ中身のローカル定義がすでにあるため。
  - ファイル名が `*.spec.ts`／`*.test.ts` ではないので、Playwright・vitest のテストとしては走らない。
- 前半の16ファイル（`chosen-spot-and-locate-button-extra`・`chosen-spot-and-locate-button`・`covered-controls-extra`・`covered-controls`・`features`・`full-sheet-top-extra`・`full-sheet-top`・`initial-view-extra`・`initial-view`・`landscape-sheet-top`・`locate-button-over-pin-extra`・`locate-button-over-pin`・`locate-button-over-results-extra`・`locate-button-over-results`・`map-degraded`・`map-load`）から上の定義を消し（計63個）、`./helpers` から import した。
  - `initial-view.spec.ts` は axe だけの `expectAccessible` だったので、呼び出し2か所を `expectNoAxeViolations` に変えた（はみ出しの確認つきは呼ばない。挙動は同じ）。
  - 使わなくなった `AxeBuilder` の import を6ファイルで外した（`chosen-spot-and-locate-button`・`features`・`full-sheet-top`・`initial-view`・`locate-button-over-results-extra`・`locate-button-over-results`）。
  - 定義の上の JSDoc（`intersects` の「2つの箱が重なるか…」）は `helpers.ts` へ移した。区切りのコメント（`// ---- … ----`）は残した。
- `tests/e2e/notices-extra.spec.ts`（D1 で変えたばかり）を含む後半の15ファイルは、この commit では触っていない（D3b）。
- 寄せないもの（計画どおり）：`locateButton`（2種類）・`heading`（2種類）・`settle`・`openExpanded`・`boxOf`・`locateOnTop`。
- 挙動：テストの中身（何を確かめるか）は変えていない。画面のコード（`src/`）は変えていない。

## 確かめたこと

### 開始時の確認

- `git fetch origin` → `git diff --name-only origin/main...origin/noda`：0件。
- `gh pr list --state open`：#78（suzaki 自身）だけ。相手のブランチ・PR で同じファイルを触っているものは無い。
- ブランチの切り替え・`git merge origin/main` は指揮役の指示で行っていない（HEAD `1a7f166` の上に1つ commit）。

### 定義の本文の機械的な比べ（一時スクリプト。scratchpad に置き、commit しない）

- 寄せる前：TypeScript の構文木で `tests/e2e/*.ts` の最上位の定義を取り出し、空白を詰めた本文ごとにまとめた。計画の表と同じ（`listButton` 18・1種類、`hasWebGl` 14・2種類、`expectAccessible` 13・2種類（9／4）、`placeSheet` 12、`results` 11、`sheetHeight` 9、`bar` 8、`closeNotice` 7、`intersects` 7、`Box` 13、`resultsGrip` 5。いずれも1種類）。
- 寄せた後：16ファイルの HEAD の定義と、作業ツリーの `helpers.ts` の定義を1つずつ比べた → **同じ 62、変数名だけ違う 1、違う 0**。
  - 変数名だけ違う1つは `initial-view-extra.spec.ts` の `hasWebGl`（`const c = …` を `canvas` に読み替えると完全に同じ）。計画の表で「1つは変数名 `c` だけが違う（動きは同じ）→ 寄せる」としたもの。
  - `initial-view.spec.ts` の `expectAccessible`（axe だけ）は `expectNoAxeViolations` と、名前を除いて同じ。ほかの5ファイルの `expectAccessible` は `helpers.ts` の `expectAccessible` と同じ。
- 16ファイルの追加行（`git diff -U0` の `+` 行）は、`./helpers` の import の行と `await expectNoAxeViolations(page);` の2行だけ。消した行は上の定義と `AxeBuilder` の import 6行だけ。

### 完了条件

- D3-1：`tests/e2e/helpers.ts` が表の「寄せる」ヘルパーをすべて export → 満たす。
- D3-2：`grep -nE "^const (listButton|placeSheet|results|bar|closeNotice|resultsGrip) = \(page: Page\)|^async function (hasWebGl|expectAccessible|sheetHeight)\(|^function intersects\(" tests/e2e/*.spec.ts` → 残るのは D3b の15ファイルだけ（negation-filters-extra 1・notice-close-and-detail-overflow-extra 3・notice-close-and-detail-overflow 4・notice-over-sheet-top-extra 6・notice-over-sheet-top 7・notices-extra 5・notices 7・origin-and-filters 2・other-negation-filters-extra 1・pin-hit-area 2・pin-overlap 1・short-screen-details-extra 3・short-screen-details 5・signed-in 1・spot-link 1）→ 満たす。
- D3-3：`grep -c "from './helpers'" tests/e2e/*.spec.ts` で D3a の16ファイルがすべて 1 → 満たす。
- D3-4（D3a の分）：axe だけの `initial-view` は `expectNoAxeViolations` を使い、`expectAccessible` を呼ばない。はみ出しの確認つきだった5ファイル（`chosen-spot-and-locate-button`・`features`・`full-sheet-top`・`locate-button-over-results-extra`・`locate-button-over-results`）は `helpers.ts` の `expectAccessible` を import → 満たす。残りの3＋4ファイルは D3b。
- D3-5：定義の数 `locateButton` 9・`heading` 7・`settle` 3・`openExpanded` 5・`boxOf` 7・`locateOnTop` 5（前後とも同じ）→ 満たす。
- D3-6／G2・G5：下の「コマンドと結果」。
- G3（この commit の分）：削除なし。変更18ファイル（`helpers.ts` 新規・spec 16・この記録）。
- G4：`src/`・`.github/`・`package.json`・`package-lock.json`・`data/` などは変えていない。
- G7：追加行に `waitForTimeout` なし。

### コマンドと結果

- `npx tsc --noEmit`・`npx eslint tests/e2e`・`npx prettier --check tests/e2e`：通る。
- `npm ci`：終了コード 0。
- `npm run check`：終了コード 0（vitest 65ファイル 3,106件 通る、vite build 成功）。前と同じ件数。
- `npm run build`：終了コード 0。
- `npx playwright test --list`：`Total: 1923 tests in 45 files`（前と同じ）。
- `npx playwright test --reporter=line`（全件）：終了コード 0、**897 passed / 1,026 skipped / 0 failed**（4.2分。前と同じ数。flaky なし）。既知の揺れ（`live-check-extra.test.ts`・`spot-link.spec.ts:62`・`notices.spec.ts:725`）は今回出なかった。

## 残り

- D3b：後半の15ファイル（`notices-extra.spec.ts` を含む）。
- 気づいたが直していないこと：`covered-controls.spec.ts`・`keyboard-sheets.spec.ts` のローカルの `expectNoAxeViolations` は `helpers.ts` と同じ中身。計画の表に無いのでこの commit では残した（D3b で寄せるかは指揮役の判断）。
- `TASKS.md`・`NEXT_WORK.md`・`AI_WORK_STATE.md` は、この commit では変えていない（改善案 C・D1・D2 の commit と同じ扱い。PR を出すときにまとめて記録する）。
