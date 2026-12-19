# 改善案 C6：App.tsx から現在地ボタンと知らせの位置計算を出す（挙動は変えない）

日付：2026-12-13　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

## やったこと

- `src/lib/sheetTopPlacement.ts`（新規）：知らせをシートの上端の帯に重ねない置き場所を求める `SheetTopPlaces`・`liftClearOfSheetTop`（DOM の箱を測る）・`chooseClearOfSheetTop`（純粋）と、使う定数 `NOTICE_DEFAULT_INSET`・`NOTICE_DEFAULT_RAISE`・`NOTICE_BAND_GAP`・`NOTICE_BOTTOM_CLEARANCE` を移した。3つの名前に `export` を付けただけで、中身・コメントは同じ。
- `src/hooks/useLocateLift.ts`（新規）：現在地ボタンの持ち上げ（`locateLift`・`locateCovered` の state と ResizeObserver の layout effect、`liftable`・`appliedLocateLift`）と、ピンとの重なり（`locateOverPin` の state と layout effect）、定数 `LOCATE_LIFT_GAP`・`LOCATE_LIFT_CLEARANCE`。入力は `panelRef`・`listButtonRef`・`renderedPanel`・`expanded`・`mapCenter`・`results`・`submissions`。返すのは `appliedLocateLift`・`locateCovered`・`locateOverPin`（現在地ボタンの `locateCovered` の式は App の JSX に今のまま残した。JSX を変えないため）。
- `src/hooks/useNoticeLift.ts`（新規）：知らせの位置（`noticeLift` の state と ResizeObserver・MutationObserver の layout effect）と、定数 `NOTICE_PANEL_GAP`・`NOTICE_LOCATE_GAP`・`NOTICE_TOP_CLEARANCE`・`NOTICE_MAP_CENTER_HALF`。入力は `panelRef`・`listButtonRef`・`searchHereRef`・`safeAreaRef`・`noticeId`・`renderedPanel`・`appliedLocateLift`・`searchHereShown`・`resumeShown`。`noticeLift` の説明コメントは関数の説明（JSDoc）にした（字下げだけ変わった）。
- `src/app/App.tsx`：上の部分を消し、呼び出しを **`useLocateLift` → `useSheetCover`（今の場所のまま）→ `useNoticeLift`** の順に置いた（layout effect の順は変わらない）。`searchHereRef`・`safeAreaRef`・`noticeId`・`searchHereShown`・`resumeShown`・`fullSheetCovers` は App に残した。`boxesOverlap` の import を外した。
- 移しただけでない変更は次の2つだけ：
  - 2つのフックの effect の依存配列の末尾に、引数で受けた ref（`panelRef`・`listButtonRef`、知らせではさらに `searchHereRef`・`safeAreaRef`）を足した。App の中では `useRef` の値なので lint（`react-hooks/exhaustive-deps`）が要らないとしていたが、引数で受けると警告になるため（`useSheetCover` と同じ書き方）。ref は描画ごとに変わらないので、測り直しの回数は変わらない。
  - App.tsx に残る `useSheetCover` の説明コメントの「フックの ResizeObserver」を「フック（useSheetCover）の大きさの監視」に言い換えた（完了条件 C6-1 の grep を 0 にするため。意味は同じ）。
- `tests/sheetTopPlacement.test.ts`（新規、16件）：`liftClearOfSheetTop` は `getBoundingClientRect`・`clientHeight`・`scrollTop` を差し替えて、帯が無い／既定の位置が帯に重ならない（帯より下、シートが既定の位置より下）／帯の下に 8px 残して置ける／下の間を 0px にすれば置ける／置けない／安全域で結果が変わる／入れ物の上端と scrollTop の扱い／シートの直下でない見出しは帯に入れない。`chooseClearOfSheetTop` は defaultClear・below・above・belowTight・どれも無いの5つの分岐と、lift 0 を使うこと、引数を書き換えないこと。
- 行数（`wc -l`、前 → 後）：

| ファイル                                  |    前 |    後 |
| ----------------------------------------- | ----: | ----: |
| `src/app/App.tsx`                         | 1,785 | 1,467 |
| `src/lib/sheetTopPlacement.ts`（新規）    |     — |    85 |
| `src/hooks/useLocateLift.ts`（新規）      |     — |   157 |
| `src/hooks/useNoticeLift.ts`（新規）      |     — |   192 |
| `tests/sheetTopPlacement.test.ts`（新規） |     — |   271 |

- App.tsx の `useState`：33 → 29。
- 挙動：変えていない。

## 確かめたこと

- 開始時の確認：`git fetch origin` の後、`git diff --name-only origin/main...origin/noda` は空。`gh pr list` で開いている PR は #73（suzaki 自身。`worker/`・`docs/`・`src/admin/`・`SubmitSheet.tsx`・`userContentRules.ts` など）だけで、`src/app/App.tsx` と今回の新しいファイルは触っていない。ブランチの切り替え・`git merge origin/main` は、ローカルの未 push の commit（C1〜C5）の上に積む指示のため、この PR では行っていない（PR を作る前に行う）。
- 既存テストがソースを読んでいないか：`tests/` で `readFileSync` を使うファイルに App.tsx を読むものは無い（`landscape-sheet-top.spec.ts` はコメントで名前を出すだけ）。既存テストは変えていない。
- 移しただけかの確認（一時スクリプト、commit しない）：`git show HEAD:src/app/App.tsx` の行の範囲が、新しいファイルに同じ順で続けてあるかを機械的に比べた。定数（70〜73、74〜84、85〜92）、3つの関数と型（103〜175、`export ` を除いて）、持ち上げ（608〜661、663〜715）、知らせの effect（765〜880）は完全に一致、`noticeLift` の説明（717〜732）は行頭の空白を除いて一致、state（733）は一致。違うのは上の依存配列（元の項目は同じ順で残り、ref を末尾に足しただけ）。App.tsx は、元の行のうち移した範囲と `boxesOverlap` の import を除いた 1,446 行が同じ順で全部残り、足した行は import 2行と2つの呼び出しだけ。
- 位置の比べ方（一時スクリプト、commit しない）：分割前と分割後でそれぞれ `npm run build` → `npx vite preview --port 4173` を立て、同じ Playwright のスクリプト（`/api/spots` は `data/bootstrap-spots.json`、`/api/submissions` は空、地図のタイルは止める、現在地は許可しない＝起動時に「位置情報が許可されていません。…」の知らせが出る、日付を固定、知らせは「通知を閉じる」にフォーカスを置いて止める）で、現在地ボタン・知らせ・シートの `getBoundingClientRect`、現在地ボタンと知らせとその親の `style` 属性、現在地ボタンのクラスと `visibility`、`[data-sheet-coverable]` の全部品の `data-sheet-covered` と箱、右上の列の `style` を保存して比べた。
  - 画面の大きさ5つ（1280×800、390×844、390×600、320×568、740×360）× 状態8つ（起動直後／一覧 half／一覧 full（つまみを押す）／一覧 peek（つまみを 80px 下へ引く）／`/?spot=noritake-garden` の詳細／「詳細を見る」で開いた詳細／情報パネル／一覧を開いた後に画面の高さを 120px 縮める）の40通り（desktop の full・peek はつまみが無いので一覧を開く前の状態）。
  - 分割前に2回回して、40通りすべて同じ（揺れ0）。分割後も40通りすべて分割前と同じ（違い0件）。現在地ボタンを持ち上げる状態（390×844 の half・peek・詳細など）、一覧に覆われて隠す状態（full、320×568 の half など）、知らせを一覧の上へ上げる状態（peek）、帯の下へ置く状態（740×360）を含む。
- `npx vitest run tests/sheetTopPlacement.test.ts`：16件 通過。
- `npm ci`：成功。
- `npm run check`：終了コード 0。62ファイル・2,824件 通過。App.tsx のコメントの言い換えと作業記録の追加の後にもう一度実行して終了コード 0（同じ件数。束の大きさも変わらない）。
- `npm run build`：成功。束の大きさ（前 → 後、バイト。かっこ内は gzip -9）：
  - main の JS：132,932（41,771）→ 133,546（41,901）。+614 バイト（gzip +130）。2つのフックの関数と引数のオブジェクトの分。
  - main の CSS：42,704（9,182）→ 同じ（`main-Doz_ykhd.css`、ハッシュも同じ）
  - global の JS：308,452（93,213）→ 同じ（`global-BdUTI2hl.js`、ハッシュも同じ）
  - global の CSS：1,949（1,007）→ 同じ（`global-Cw9CIDzS.css`、ハッシュも同じ）
- `npx playwright test`（全件、`npm run build` の後）：897 passed / 1,026 skipped / 0 failed（4.2分、1回目で全件通過）。C5 の時と同じ件数。既知の揺れ（`live-check-extra.test.ts` の時間待ち、`tests/e2e/notices-extra.spec.ts:133`）は今回は出なかった。
- 完了条件：
  - C6-1：`grep -cE "ResizeObserver|MutationObserver" src/app/App.tsx` → 0。
  - C6-2：`grep -c "useState" src/app/App.tsx` → 29。
  - C6-3：`grep -nE "function (liftClearOfSheetTop|chooseClearOfSheetTop)" src/app/App.tsx` → 0件。`src/lib/sheetTopPlacement.ts` の 30 行目と 79 行目にある。
  - C6-4：`tests/sheetTopPlacement.test.ts` が通る（上）。
  - C6-5：App.tsx の `useLocateLift(` が 512 行目、`useSheetCover(` が 540 行目、`useNoticeLift(` が 553 行目。
  - C6-6：`wc -l src/app/App.tsx` → 1,467（1,500 以下）。
  - G1：`npm run check` 終了コード 0。G2：E2E の失敗 0（`origin/main` での skip の数は測っていない）。
  - G3〜G5（この commit の分、`git diff --name-status HEAD~1 HEAD`）：削除なし。変更6ファイル（`M src/app/App.tsx`、`A` の新しい3ファイル・テスト・作業記録）。既存のテストの変更なし（`tests/sheetTopPlacement.test.ts` の追加だけ）。`api/`・`server/`・`worker/`・`design.md`・`package*.json`・`data/` なし。`origin/main...HEAD` 全体には、まだ push していない前の commit（C1〜C5）が入っているため、G3〜G5 の判定は PR の単位で改めて行う。
  - G7：新しいソースファイルは 85・157・192 行。
- できなかったもの：`origin/main` での E2E の skip の数は測っていない（G2 の skip の比較は NOT_RUN）。

## 残り

- 次の PR（C7：App.tsx の4つのパネルの JSX と `isDefaultFilters`）。
- 気づいたが直していないこと：2つのフックの `renderedPanel` の型は `string | null`（App の `Panel` 型は App.tsx の中にあり、フックから import すると循環するため）。C7・C8 で型を `src/app/` の別ファイルへ出すときに合わせられる。
