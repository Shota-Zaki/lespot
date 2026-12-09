# 2026-12-09 検索条件の select の名前を aria-labelledby でラベルの文字だけにする（ざき／Claude）

`NEXT_WORK.md` 候補18 の続き。検索条件の select 3つ（検索する地域・カテゴリ・直線距離）は `<label>文字<select/></label>` の形で、Chrome 本体（CDP `Accessibility.getFullAXTree`）ではラベルの文字だけが名前になるが、アプリ内ブラウザのアクセシビリティ表示では選んでいる値（「選んだスポット」「すべて」「3km以内」）が名前になっていた。管理画面（`src/admin/Admin.tsx` の `SELECT_LABEL_ID`、PR #37）と同じやり方にそろえた。

## やったこと

- `src/components/search/SearchControls.tsx`：3つのラベルの文字を `<span id>` で包み、select に `aria-labelledby` を付けた。`<label>` で包む構造（文字を押すと select にフォーカスする）と CSS は変えていない。
  - id は `useId()` から作った（`${useId()}-area`・`-category`・`-radius`）。`SearchControls` を描くのはいまは `src/app/App.tsx` の1か所だけだが、単体テストで複数描いたり将来2つ出したりしても id が重ならないようにするため。
  - ラベル（`global.css` の `label`）は縦並びの flex なので、文字が匿名の flex 項目から `span` の flex 項目に変わるだけで、並びは同じ。`label span` などに当たる CSS は無い。E2E の `E2E_SELECT_BOXES=1` で測ったラベルの文字と select の位置・大きさは、変更前後で desktop・mobile とも同じ（例：desktop のカテゴリの文字 x32 y229.3 幅48.6 高16、select x32 y251.5 幅212 高44）。
- `tests/e2e/search-select-names.spec.ts`：`page.getByLabel(ラベル, { exact: true })` がそれぞれ1件で、`getByRole('combobox', { name, exact: true })` と同じ要素であることを足した（変更前は exact で0件）。既存の CDP での名前・ラベルの文字を押したときのフォーカス・id の重複なし・axe 違反0の確認は残した。

## 検証

| コマンド                                                                                                                                        | 結果                                    |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `npm run typecheck`                                                                                                                             | 成功                                    |
| `npm run lint`                                                                                                                                  | 成功                                    |
| `npx prettier --check . '!.claude/**'`                                                                                                          | 成功                                    |
| `npm test`                                                                                                                                      | 36ファイル・2005件 成功                 |
| `npm run build`                                                                                                                                 | 成功                                    |
| `npx playwright test tests/e2e/search-select-names.spec.ts`（`E2E_SELECT_BOXES=1`）                                                             | 10 passed・5 skipped（narrow は対象外） |
| E2E 全体 `npx playwright test --trace off --reporter=line`（Playwright が求める 1248 ではなく、ローカルの chromium headless shell 1243 で実行） | 451 passed・341 skipped                 |

名前で select を探している既存のテスト（`tests/app.test.tsx` などの単体、`search.spec.ts`・`origin-and-filters.spec.ts` などの E2E）は変えずに通った。

NOT_RUN：アプリ内ブラウザのアクセシビリティ表示での再確認、実機の読み上げ（VoiceOver・TalkBack）、本番への反映。

## 残り

- アプリ内ブラウザで名前がラベルの文字だけになったかの確認。
- 投稿のシートの select 2つの名前は未確認（候補18 の残りのまま）。

## 検証役の確認（2026-12-09）

- 変更前（origin/main をビルド）は、Playwright の `getByLabel(label, { exact: true })` が3つとも0件、変更後は1件で `getByRole` と同じ要素。Chrome の名前（CDP）は変更前・変更後ともラベルの文字だけ。ラベル・select の位置と大きさの差は 1280×800・390×844 とも 0px。
- `tests/search-select-labelledby-extra.test.tsx`（検証役、1件）：SearchControls を2つ描いても id が重ならず、名前がラベルの文字だけ。
- E2E 全体：1回目は `[narrow] pin-overlap.spec.ts:238` が地図（WebGL）を作れずに1件失敗（今回の変更と関係なし）。単独 `--repeat-each=3` と全体の2回目は通過（451 passed・341 skipped）。
- `npm test`：37ファイル・2006件。レビュー役は APPROVE。
