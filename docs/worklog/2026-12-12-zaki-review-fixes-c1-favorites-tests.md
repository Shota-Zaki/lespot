# 改善案 C1：`useFavorites` の今の挙動をテストで固定する

日付：2026-12-12　担当：ざき（Claude）　ブランチ：suzaki　PR：#70

## やったこと

- `tests/useFavorites.test.tsx`（新規、14件）を足した。`renderHook(useFavorites)` で、`fetch` は `vi.stubGlobal` で `/api/favorites` の GET・PUT を差し替え、`localStorage` は毎回 clear する。応答の順を決めたいケースは、手で解決できる Promise を使う。想定外の呼び出し（URL・メソッド違い、用意した数より多い呼び出し）は配列に記録し、`afterEach` で空であることを確かめる（fetch の中で throw しても `request()` が通信失敗として受け止めるだけでテストが落ちないため）。
- 既存の `tests/user-content-rules-ui-extra.test.tsx` にある2件（ログインしていない間の200件の上限、ログイン時の引き継ぎの上限）と同じケースは重ねていない。
- ソース（`src/`・`worker/`）は変えていない。挙動：変えていない。

| 完了条件 | テスト                               | 確かめること                                                                                                                                |
| -------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| (a)      | ログインしていない間の保存・解除     | `lespot.favorites.v1` に順に書かれ、API を呼ばない                                                                                          |
| (b)      | 端末の一覧が空になる                 | キーごと消える（`getItem` が null）                                                                                                         |
| (c)      | 読み込み前に押した保存               | GET の応答前は PUT を送らず、応答後に `{ add: ['spot-x'] }` を送り、ids は PUT の応答（押した直後の一覧と違うもの）と同じ。端末には書かない |
| (d)      | PUT が 500                           | 応答待ちの間は押した結果が見え、失敗で押す前の ids に戻り、サーバーの `error` の文を返す                                                    |
| (d)      | 解除の PUT が通信失敗                | PUT の body が `{ remove: ['server-1'] }`。ids が戻り、「通信できませんでした。電波の状態を確認してください」を返す                         |
| 追加     | ログイン中の解除が成功               | PUT の body が `{ remove: ['server-1'] }` で、ids は PUT の応答（外した直後の一覧と違うもの）と同じ                                         |
| 追加     | ログイン中に200件の上限              | 201件目は「保存できる件数の上限に達しています」を返し、PUT を送らず、ids も端末も変わらない                                                 |
| 追加     | 読み込み中にログアウト               | 後から届いた GET の応答を捨て、ids も端末のキーも端末の一覧のまま                                                                           |
| 追加     | 保存の待ち中にログアウトして入り直す | 最初の GET の応答では端末へ書かず PUT も送らない。新しい GET の応答の後に `{ add: ['spot-x'] }` を送る                                      |
| (e)      | `signedIn` が true → false           | ids が端末の一覧（上限で引き継がなかった1件）に戻る。その後の保存は端末に書き、API を呼ばない                                               |
| (f)      | GET が 500／通信失敗（2件）          | ids は端末の一覧のまま、保存は端末に書かれ、PUT を送らない                                                                                  |
| (g)      | 端末とアカウントで一部が重なる       | 端末にだけある ID だけを PUT で送り、引き継いだ後は端末のキーが消える                                                                       |
| (g)      | 端末の ID がすべてアカウントにある   | PUT を送らない                                                                                                                              |

## 確かめたこと

- 開始時の確認：指揮役の指示で、ブランチの切り替え・merge はしていない（`suzaki` の HEAD `87bae4b` のまま。PR #69 が CI 待ちのため）。PR を作る前に `git fetch origin`・`git merge origin/main` と、`origin/noda`・開いている PR の確認を行うこと。
- `npx vitest run tests/useFavorites.test.tsx`：1 file、14 passed。
- `npx vitest run tests/useFavorites.test.tsx --repeats 5`：passed。act の警告・エラーの出力なし。
- 壊したら落ちるか（スクラッチの git worktree で `src/hooks/useFavorites.ts` を壊して実行。確認後に `git worktree remove --force` で片付けた。手元の作業ツリーは変えていない）：
  - 解除も `{ add }` で送る：2 failed（解除の通信失敗、解除の成功）
  - PUT の応答を使わない（押した直後の一覧のまま）：2 failed（(c)、解除の成功）
  - 読み込みの `if (cancelled) return;` を消す：2 failed（読み込み中にログアウト、入り直し）
  - 読み込みを1回しか待たない（`while` を1回の `await` に）：1 failed（入り直し）
  - 同期時に、送る ID が無くても PUT を送る：9 failed（`afterEach` の想定外の呼び出しの確認で落ちる）
- `npm ci`：成功（allow-scripts の警告のみ）。
- `npm run check`：終了コード 0（typecheck・lint・format:check・test 53 files / 2659 passed・build）。
- 完了条件 C1-2：`git diff --stat -- src worker` が0行。
- G2（`npx playwright test`）：NOT_RUN。テストファイルを足しただけで、画面のコードを変えていないため。
- G3〜G5：未 commit のため、`origin/main...HEAD` での確認は PR を作るときに行う。足したファイルは `tests/useFavorites.test.tsx` とこの作業記録の2つ（どちらも新規）。

## 残り

- ~~commit・PR の作成~~：PR #70。
- 次の PR（C2：`search.ts` の分割）。
- 気づいた点（直していない）：なし。どのケースも今のコードで期待どおりに動いた。
- レビューの指摘（SHOULD 2件・NIT 2件）は、すべてこのテストに反映した。
