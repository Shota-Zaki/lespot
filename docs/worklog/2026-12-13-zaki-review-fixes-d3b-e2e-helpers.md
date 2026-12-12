# 改善案 D3b：e2e の中身が同じヘルパーを tests/e2e/helpers.ts に寄せる（後半15ファイル）

日付：2026-12-13　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

## やったこと

- D3a で作った `tests/e2e/helpers.ts` を、後半の15ファイル（`negation-filters-extra`・`notice-close-and-detail-overflow-extra`・`notice-close-and-detail-overflow`・`notice-over-sheet-top-extra`・`notice-over-sheet-top`・`notices-extra`・`notices`・`origin-and-filters`・`other-negation-filters-extra`・`pin-hit-area`・`pin-overlap`・`short-screen-details-extra`・`short-screen-details`・`signed-in`・`spot-link`（`.spec.ts`））から import するようにし、各ファイルの同じ中身の定義を消した。`helpers.ts` は変えていない（足りない物は無かった）。
- 指揮役の判断で、`covered-controls.spec.ts`・`keyboard-sheets.spec.ts` のローカルの `expectNoAxeViolations`（`helpers.ts` と本文が同じ）も寄せた。計画の表には無いが、同じ目的の範囲。
- 消した定義は計56個（ファイルごと：negation-filters-extra 1・notice-close-and-detail-overflow-extra 3・notice-close-and-detail-overflow 5・notice-over-sheet-top-extra 6・notice-over-sheet-top 8・notices-extra 6・notices 8・origin-and-filters 2・other-negation-filters-extra 1・pin-hit-area 2・pin-overlap 1・short-screen-details-extra 3・short-screen-details 6・signed-in 1・spot-link 1・covered-controls 1・keyboard-sheets 1）。`type Box` を含む。
  - axe だけの `expectAccessible` だった3ファイル（`notice-close-and-detail-overflow`・`pin-hit-area`・`short-screen-details`）は、呼び出し計11か所を `expectNoAxeViolations` に変えた（挙動は同じ）。
  - 使わなくなった `AxeBuilder` の import を9ファイルで外した（`covered-controls`・`keyboard-sheets`・`notice-close-and-detail-overflow`・`notices`・`origin-and-filters`・`pin-hit-area`・`short-screen-details`・`signed-in`・`spot-link`）。
  - `covered-controls.spec.ts` はすでに `./helpers` の import があるので、そこに `expectNoAxeViolations` を足した（import の行は1つのまま）。
  - `intersects` の JSDoc（`notices.spec.ts`）は `helpers.ts` にすでにあるので消した。
- `notices-extra.spec.ts`：寄せたのは `helpers.ts` と同じ定義（`Box`・`bar`・`closeNotice`・`listButton`・`intersects`・`hasWebGl`）だけ。D1 で直した `noticeSettled` と待ちの中身、ファイル固有の `settle` は変えていない。
- 変数名だけが違う定義：**0件**（D3b の対象には無かった）。
- 寄せないもの（計画どおり）：`locateButton`（2種類）・`heading`（2種類）・`settle`・`openExpanded`・`boxOf`・`locateOnTop`。
- テストの中身（何を確かめるか）は変えていない。`src/` は変えていない。

## 確かめたこと

### 開始時の確認

- `git fetch origin`：`origin/main` と HEAD の差は PR のマージ commit だけで、中身の差は無い。`git log origin/main..origin/noda`：0件。
- `gh pr list --state open`：#79（suzaki 自身）だけ。相手のブランチ・PR で同じファイルを触っているものは無い。
- ブランチの切り替え・`git merge origin/main` は指揮役の指示で行っていない（HEAD `9562638` の上に1つ commit）。

### 定義の本文の機械的な比べ（一時スクリプト。scratchpad に置き、commit しない。D3a のものを流用）

- 寄せる前：TypeScript の構文木で `tests/e2e/*.ts` の最上位の定義を取り出し、空白を詰めた本文ごとにまとめた。寄せる対象の名前は、`helpers.ts` を含めてすべて本文が1種類（`expectAccessible` だけ2種類：はみ出しの確認つき 4ファイル＋helpers、axe だけ 3ファイル）。
- 寄せた後：17ファイルの HEAD の定義と、作業ツリーの `helpers.ts` の定義を1つずつ比べた → **同じ 56、変数名だけ違う 0、違う 0**。
- 17ファイルの追加行（`git diff -U0` の `+` 行）は、`./helpers` の import の行と `await expectNoAxeViolations(page);` の行だけ。

### 完了条件

- D3-1：`tests/e2e/helpers.ts` が表の「寄せる」ヘルパーをすべて export（D3a のまま）→ 満たす。
- D3-2：`grep -nE "^const (listButton|placeSheet|results|bar|closeNotice|resultsGrip) = \(page: Page\)|^async function (hasWebGl|expectAccessible|sheetHeight)\(|^function intersects\(" tests/e2e/*.spec.ts` → **0件**。あわせて `^type Box`・`^async function expectNoAxeViolations` も spec に0件 → 満たす。
- D3-3：`grep -c "from './helpers'"` で D3b の15ファイルと `covered-controls`・`keyboard-sheets` がすべて 1 → 満たす。
- D3-4：axe だけの関数（`expectNoAxeViolations`）を使うのは `initial-view`・`notice-close-and-detail-overflow`・`pin-hit-area`・`short-screen-details`（と、もともと axe だけの `covered-controls`・`keyboard-sheets`）。はみ出しの確認つき `expectAccessible` を呼ぶのは9ファイル（`chosen-spot-and-locate-button`・`features`・`full-sheet-top`・`locate-button-over-results-extra`・`locate-button-over-results`・`notices`・`origin-and-filters`・`signed-in`・`spot-link`）→ 満たす。
- D3-5：定義の数 `heading` 7・`locateButton` 9・`boxOf` 7・`locateOnTop` 5・`openExpanded` 5・`settle` 3（前後とも同じ。本文の種類の数も同じ）→ 満たす。
- D3-6／G2・G5：下の「コマンドと結果」。
- G3：削除なし。変更18ファイル（spec 17・この記録）。
- G4：`src/`・`.github/`・`package.json`・`package-lock.json`・`data/` などは変えていない。
- G7：追加行に `waitForTimeout` なし。

### コマンドと結果

- `npx tsc --noEmit`・`npx eslint tests/e2e`・`npx prettier --write`（import の行の整形だけ）：通る。
- `npm ci`：終了コード 0。
- `npm run check`：終了コード 0（vitest 65ファイル 3,106件 通る、vite build 成功）。前と同じ件数。
- `npm run build`：終了コード 0。
- `npx playwright test --list`：`Total: 1923 tests in 45 files`（前と同じ）。
- `npx playwright test --reporter=line`（全件）：終了コード 0、**897 passed / 1,026 skipped / 0 failed**（4.2分。前と同じ数。flaky なし）。既知の揺れ（`live-check-extra.test.ts`・`spot-link.spec.ts:62`・`notices.spec.ts:725`）は今回出なかった。

## 残り

- `TASKS.md`・`NEXT_WORK.md`・`AI_WORK_STATE.md` は、この commit では変えていない（D3a と同じ扱い。PR を出すときにまとめて記録する）。
- D3 はこれで終わり。次は D5（条件待ち）以降。
