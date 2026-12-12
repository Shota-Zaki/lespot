# 改善案 C4：`SearchControls.tsx` を履歴・絞り込みの選択肢・検索条件・検索パネルに分ける（挙動は変えない）

日付：2026-12-13　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

## やったこと

- 検索バーの部品 `src/components/search/SearchControls.tsx` を、新しい4つのファイルに分けた。状態（`open`・`suggestionsOpen`・`mobileSearchOpen`・`searchHistory`）とキーボード操作・検索バー・ワンタップのチップは `SearchControls` に残し、新しい部品には値と関数を props で渡す（新しい部品は状態を持たない）。

| ファイル                                      | 移したもの（分割前の行）                                                                                                                                                                                                                                                | 行数 |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---: |
| `src/components/search/searchHistory.ts`      | 48–86（`SearchHistoryItem`・`SEARCH_HISTORY_KEY`・`loadSearchHistory`・`saveSearchHistory`）。`recordHistory` の中の「先頭に置き、同じ id を除き、12件まで」（370–373）を純粋関数 `addSearchHistoryItem` にした                                                         |   48 |
| `src/components/search/filterOptions.ts`      | 39–47（`QuickChipKey`）、102–218（`QUICK_AMENITY_CHIPS` と11個の `*_OPTIONS`）                                                                                                                                                                                          |  153 |
| `src/components/search/FilterPanel.tsx`       | 220–254（`MultiChoiceSection`）、800–1083（`{open && (…)}` の中の `div`。こだわり条件メニュー）。339–349 の `filters.x ?? []` の11行は、`SearchControls` の `activeConditionCount` も使うので、両方に置いた（同じ式の写し）。`./SearchControls.module.css` を import    |  391 |
| `src/components/search/SearchSuggestions.tsx` | 615–796（`{searchPanelActive && !open && (…)}` の中の `div`。検索候補・検索履歴・ほかのスポット）。`./SearchControls.module.css` を import                                                                                                                              |  219 |
| `src/components/search/SearchControls.tsx`    | 残したもの：`isMobilePortraitViewport`、props、状態と ref、2つの effect、`activeConditionCount`、`recordHistory`・`clearHistory`・`closeSearchPanel`・`choose`・`submitKeywordSearch`・`selectHistoryItem`・`toggleQuickChip`・`keyboard`、検索バーとワンタップのチップ |  426 |
| `tests/searchHistory.test.ts`                 | 新規。15件（キーと保存する形、分割前の形の JSON を読める、壊れた値、8件まで読む、12件まで足す、重複の id、引数を書き換えない、localStorage の例外）                                                                                                                     |  160 |

- 行数：`src/components/search/SearchControls.tsx` 1,087 → 426（`wc -l`）。
- `section[aria-label="スポット検索"]` の直下は今までどおり `topBarRow` の div → 検索パネルの div（同じ条件）→ 検索条件の div（同じ条件）。新しい部品は直下の `div` そのものを返す（余分な包みなし）。
- 新しい部品の props は、元の JSX が使う名前（`setOpen`・`setSuggestionsOpen`・`choose`・`inputRef` など）のまま受けたので、JSX の本文は変えていない。prettier が字下げの変化に合わせて、`{area === 'spot' && (<option …>)}` の括弧を外して1行にした（中身は同じ）。
- import の向き：`SearchControls → FilterPanel → filterOptions`、`SearchControls → SearchSuggestions → searchHistory（型だけ）`、`SearchControls → filterOptions・searchHistory`。新しいファイルはどれも `./SearchControls` を import しない（循環なし。`grep -n "from './SearchControls'" src/components/search/*` が0件）。
- 挙動：変えていない。

## 確かめたこと

- 開始時の確認：`git fetch origin` の後、`git diff --name-only origin/main...origin/noda` は空。開いている PR は #72（suzaki。`worker/`・docs・`tests/admin-auth-*`）だけで、`src/components/search/` を触っていない。ブランチの切り替え・`git merge origin/main` は、ローカルの未 push の commit の上に積む指示のため、この PR では行っていない（PR を作る前に行う）。
- 既存テストがソースの文字列を読んでいないか：`tests/` で `readFileSync` と `SearchControls`・`components/search` を grep。`SearchControls.tsx` を読むテストは無い（import して描くのは `tests/search-select-labelledby-extra.test.tsx` だけで、export の名前は変えていない）。
- 移動の機械的な確認：分割前の `SearchControls.tsx` を作業用の場所に保存し、一時スクリプト（commit しない）で、元の行範囲が移動先のファイルに、空白・`export` の付け足し・上の prettier の括弧だけを除いて、そのまま入っていることを比べた。11範囲（48–86、39–47、102–218、220–254、339–349、800–1083、615–796、88–100、256–369、374–613、1085–末尾）すべて一致。書き換えたのは 370–373（`addSearchHistoryItem` の呼び出しへ）と、2つの JSX の塊を部品の呼び出しに置き換えた所だけ。
- DOM の比べ方：分割前と分割後の `npm run build` → `npx vite preview --port 4173` で、同じ一時スクリプト（Playwright。`/api/spots` は `data/bootstrap-spots.json` を返し、地図のタイルは止める。現在地は許可しない）を回し、`section[aria-label="スポット検索"]` の outerHTML を保存して比べた。状態は8つ（検索パネル・履歴0件／検索パネル・履歴2件／候補あり／候補0件／検索条件を開いた／検索条件で選択肢・カテゴリ・クイック設備を選んだ／検索欄を開いてから検索条件を開いた／ワンタップのチップを押した）× 幅2つ（1280×800 と 390×844）の16通り。**16通りすべてバイト単位で同じ**。分割前に同じスクリプトを2回流して、結果が揺れないことも確かめた。
- `npm run typecheck`・`npx eslint src/components/search`：エラーなし。
- `npx vitest run tests/searchHistory.test.ts tests/search-select-labelledby-extra.test.tsx tests/app.test.tsx tests/ui-copy.test.tsx`：4ファイル・53件 通過。
- `npm ci`：成功。
- `npm run check`：終了コード 0。60ファイル・2,805件 通過（`live-check-extra.test.ts` も1回目で通った）。
- `npm run build`：成功。束の大きさ（前 → 後）：main の JS 132.37 → 133.59 kB（132,372 → 133,585 バイト、gzip 41.77 → 42.10 kB。部品の関数と props の受け渡しの分）。global の JS（308,452 バイト、`global-BdUTI2hl.js`）と、main・global の CSS（`main-D_h2gM91.css` 44,100 バイトなど）は、ハッシュも含めて変わらない（CSS の順も同じ）。
- `npx playwright test`（全件、`npm run check` のビルドの後）：897 passed / 1,026 skipped / 0 failed（4.3分）。C3 の時と同じ件数。
- 完了条件：
  - C4-1：`wc -l src/components/search/SearchControls.tsx` が 426（≤500）。
  - C4-2：上の DOM の比べ方で、検索パネル・検索条件・候補の状態（desktop と 390px）の outerHTML が分割前と同じ。
  - C4-3：`tests/searchHistory.test.ts` で、キーが `lespot.searchHistory.v1`、分割前の形の JSON をそのまま読め、書く JSON が `JSON.stringify(配列)` と同じ形であることを確かめた（通過）。
  - G1：`npm run check` 終了コード 0。G2：E2E の失敗 0（`origin/main` での skip の数は測っていない）。
  - G3〜G5（この commit の分、`git diff --name-status HEAD~1 HEAD`）：削除なし、変更7ファイル（作業記録を含む）、既存のテストの変更なし（`tests/searchHistory.test.ts` の追加だけ）、`api/`・`server/`・`worker/`・`design.md`・`package*.json`・`data/` なし。`origin/main...HEAD` 全体には、まだ push していない前の commit（C1〜C3・E 系など）の削除・`worker/`・`package.json` の変更が入っているため、G3〜G5 の判定は PR の単位で改めて行う。
  - G7：新しいファイルは 48・153・391・219 行（どれも800行未満）。
- できなかったもの：`origin/main` での E2E の skip の数は測っていない（G2 の skip の比較は NOT_RUN）。

## 残り

- 次の PR（C5：`ModalSheet`）。
- 気づいたが直していないこと：`filters.x ?? []` の11行が `SearchControls`（件数のバッジ）と `FilterPanel`（選択肢の表示）の両方にある。移動だけにするため写しのままにした。また、`loadSearchHistory` は8件まで読み、`addSearchHistoryItem` は12件まで残す（分割前と同じ。読み直すと8件になる）。
