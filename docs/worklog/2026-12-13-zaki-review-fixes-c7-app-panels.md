# 改善案 C7：App.tsx の4つのパネルの JSX を部品に出す（挙動と DOM は変えない）

日付：2026-12-13　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

## やったこと

- `src/app/ResultsPanel.tsx`（新規）：結果一覧のシート（`section#results`。つまみ・見出し・「絞り込みをリセット」・読み込み中／失敗／一覧／見つからない）。
- `src/app/PlacePanel.tsx`（新規）：スポットの詳細パネル（つまみ・見出し・徒歩ルート・詳細を見る・保存・共有・一覧で詳細を見る・開いた詳細の `SpotCard`）。
- `src/app/SubmissionPanel.tsx`（新規）：利用者の投稿の詳細パネル。
- `src/app/InfoPanel.tsx`（新規）：使い方・情報のパネル（文は1文字も変えていない）。
- 4つとも状態を持たず、`./App.module.css` をそのまま使う（クラス名とハッシュは変わらない）。モジュールの最上位で定義した関数の部品。`panelRef` と、`onKeyDown`（`handlePanelKeyDown`）・`onClose`（`dismissPanel`）を props で受け、`section`/`aside` に付ける。詳細の「詳細を見る」は `expanded` と `onExpandedChange` を受ける。ほかの関数も `on…` の名前の props で受け、部品の中で分割代入で App と同じ名前に付け替えた（JSX の本文を1文字も書き換えないため）。
- `src/app/App.tsx`：4つのパネルを、今と同じ条件（`activePanel === 'results'`／`activePanel === 'place' && selectedResult`／`selectedSubmission`／`activePanel === 'info'`）・同じ順で部品として描く。使わなくなった import（`KeyBadges`・`SpotList`・`SpotCard`・`SheetGrip`・`PinLegend`・`SubmissionDetail`・`categories`）を外した。`filtered` の22項目の式を `!isDefaultFilters(filters)` にした。
- `src/lib/search.ts`：`isDefaultFilters(filters: Filters): boolean` を足した。中身は App の22項目の式をそのまま否定したもの（検索語は trim しない。`freeOnly`・`smokingSpace`・配列が `undefined` なら既定として扱う）。
- `tests/isDefaultFilters.test.ts`（新規、41件）：既定で true／22項目のそれぞれを1つだけ変えると false（表の項目が `defaultFilters` のキーと同じ22個であることも確かめる）／`freeOnly`・`smokingSpace`・11個の配列のそれぞれが `undefined` で true、全部 `undefined` でも true／空の配列は true／検索語が空白1つなら false（trim しない）／引数を書き換えない。
- 行数（`wc -l`、前 → 後）：

| ファイル                                 |    前 |    後 |
| ---------------------------------------- | ----: | ----: |
| `src/app/App.tsx`                        | 1,467 | 1,167 |
| `src/app/ResultsPanel.tsx`（新規）       |     — |   139 |
| `src/app/PlacePanel.tsx`（新規）         |     — |   162 |
| `src/app/SubmissionPanel.tsx`（新規）    |     — |    64 |
| `src/app/InfoPanel.tsx`（新規）          |     — |   129 |
| `src/lib/search.ts`                      |   348 |   380 |
| `tests/isDefaultFilters.test.ts`（新規） |     — |    93 |

- App.tsx の `useState`：29 のまま。
- 挙動：変えていない。

## 確かめたこと

- 開始時の確認：`git fetch origin` の後、`git diff --name-only origin/main...origin/noda` は空。`gh pr list` で開いている PR は #74（suzaki 自身。`README.md`・`docs/`・`package.json`・`scripts/register-prepared-spots.ts`）だけで、`src/app/App.tsx` と今回の新しいファイルは触っていない。ローカルの未 push の commit（C1〜C6）の上に積む指示のため、ブランチの切り替え・`git merge origin/main` は行っていない（PR を作る前に行う）。
- 既存テストがソースを読んでいないか：`tests/`・`scripts/` で App.tsx や新しい部品のファイルを読むものは無い（`ui-copy.test.tsx` の `readFileSync` は `index.html` だけ）。既存テストは変えていない。
- 移しただけかの確認（一時スクリプト、commit しない）：切り出しは、App.tsx の4つの `<section>`/`<aside>` の範囲を機械的に切り取り、字下げを4つ減らして部品の `return (…)` に入れるスクリプトで行った（その後 prettier で整形）。別のスクリプトで、分割前の App.tsx の4つの範囲と部品の `return` の中身が、空白を除いて4つとも完全に同じこと、App.tsx の残り（import・`filtered`・4つのパネルを除く）が空白を除いて分割前と同じことを確かめた。
- DOM の比べ方（一時スクリプト、commit しない）：分割前と分割後でそれぞれ `npm run build` → `npx vite preview --port 4173` を立て、同じ Playwright のスクリプト（`/api/spots` は `data/bootstrap-spots.json`、`/api/submissions` は架空の投稿1件、地図のタイルは止める、現在地は許可しない、日付を固定）で `main` の outerHTML を保存した（`#spot-map` の中身は空にしてから）。
  - 状態：起動直後／一覧（desktop と 390px の既定＝half、390px の full（つまみを押す）と peek（つまみを 120px 下へ引く））／「屋内」で絞って一覧（「絞り込みをリセット」と「条件をクリア」が出る）／検索語で0件の一覧／読み込みの失敗（`/api/spots` が 500、「再試行」）／`/?spot=<公開データの最初のID>` の詳細（閉じた・「詳細を見る」で開いた）／投稿の詳細（投稿のピンを押す）／情報パネル。幅 1280×800 と 390×844 の計20通り（desktop にはつまみが無いので full・peek は 390px だけ）。
  - 分割前に2回回して20通りすべて同じ（揺れ0）。分割後も20通りすべて分割前と**完全に同じ**（CSS Module のハッシュも同じ `8h15a`。正規化なし）。
  - 計算済みスタイル：main.css の中身は同じ規則（422 個）で、並び順だけ変わった（`App.module.css` が、`KeyBadges`・`SpotCard`・写真・口コミ・`SubmissionDetail` の CSS Module より前に来る。パネルの部品が先に `App.module.css` を import するため）。`App.module.css` にそれらのモジュールの要素へ同じ詳細度でかかる規則は無く、それらのモジュールに `:global` や要素だけのセレクタも無い。念のため、分割前と分割後のビルドで上の20通りの `main` の全要素（地図の中を除く）の計算済みスタイル（全プロパティ）と `getBoundingClientRect` を比べ、20通りすべて同じだった（Chrome がカスタムプロパティを返す順が揺れるので、要素ごとにプロパティを並べ替えて比べた）。
- `npx vitest run tests/app.test.tsx tests/spot-link-ui.test.tsx tests/ui-copy.test.tsx tests/notice-bar*.test.tsx tests/isDefaultFilters.test.ts`：6ファイル・193件 通過。
- `npm ci`：成功。
- `npm run check`：終了コード 0。63ファイル・2,865件 通過。
- `npm run build`：成功。束の大きさ（前 → 後、バイト。かっこ内は gzip -9）：
  - main の JS：133,546（41,901）→ 135,056（41,943）。+1,510 バイト（gzip +42）。4つの部品の関数と props の受け渡しの分。
  - main の CSS：42,704（9,182）→ 42,704（9,160）。同じ規則で並び順だけ変わった（上）。
  - global の JS：308,452（93,213）→ 308,452（93,214）。中身の大きさは同じ（gzip の1バイトは、参照する main のファイル名のハッシュが変わった分）。
  - global の CSS：1,949（1,007）→ 同じ。
- `npx playwright test`（全件、`npm run build` の後）：897 passed / 1,026 skipped / 0 failed（4.3分、1回目で全件通過）。C6 の時と同じ件数。既知の揺れ（`live-check-extra.test.ts` の時間待ち、`tests/e2e/notices-extra.spec.ts:133`）は今回は出なかった。
- 完了条件：
  - C7-1：`aria-labelledby="results-title"`・`"selected-place-title"`・`"selected-submission-title"`・`"info-title"` は App.tsx に0件。それぞれ `ResultsPanel.tsx`・`PlacePanel.tsx`・`SubmissionPanel.tsx`・`InfoPanel.tsx` にある。
  - C7-2：App.tsx に `defaultFilters.query` などの比較は0件。379 行目で `const filtered = !isDefaultFilters(filters);`。
  - C7-3：`tests/isDefaultFilters.test.ts` が通る（41件）。
  - C7-4：上の DOM の比べ方で20通りすべて同じ。
  - C7-5：`wc -l src/app/App.tsx` → 1,167（1,200 以下）。
  - G1：`npm run check` 終了コード 0。G2：E2E の失敗 0（`origin/main` での skip の数は測っていない）。
  - G3〜G5（この commit の分、`git diff --name-status HEAD~1 HEAD`）：削除なし。変更9ファイル（`M src/app/App.tsx`・`M src/lib/search.ts`、`A` の新しい4つの部品・テスト・作業記録）。既存のテストの変更なし（`tests/isDefaultFilters.test.ts` の追加だけ）。`api/`・`server/`・`worker/`・`design.md`・`package*.json`・`data/` なし。`origin/main...HEAD` 全体には、まだ push していない前の commit（C1〜C6）が入っているため、G3〜G5 の判定は PR の単位で改めて行う。
  - G7：新しいソースファイルは 139・162・64・129 行。
- 手順との違い：計画では Info → Submission → Results → Place の順に1つずつ移して各段で DOM を比べるとしていたが、切り出しを機械的なスクリプトで行ったので4つを一度に移し、最後に上の DOM と計算済みスタイルの比較をまとめて行った。
- できなかったもの：`origin/main` での E2E の skip の数は測っていない（G2 の skip の比較は NOT_RUN）。

## 残り

- 次の PR（C8：App.tsx の `useReducer`）。
- C6 のレビューの NIT（`useLocateLift`・`useNoticeLift` の `renderedPanel` の型が `string | null` で、App の `Exclude<Panel, 'closed'> | null` より広い）：C7 の部品は `Panel` 型を使わず、型を App.tsx から出す必要が出なかったので、C8（状態の型を `src/app/viewState.ts` へ出す）で合わせる。
- 気づいたが直していないこと：部品の props の一部は App の state の setter をそのまま受ける（`onFiltersChange`＝`setFilters`、`onSelectedChange`＝`setSelected`、`onSubmissionsChange`＝`setSubmissions`）。JSX の本文を変えないためで、意味の名前のコールバック（例：「絞り込みを既定に戻す」）にまとめるのは別の PR でよい。
