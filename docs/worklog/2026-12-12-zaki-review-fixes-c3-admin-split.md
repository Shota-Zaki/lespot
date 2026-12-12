# 改善案 C3：`src/admin/Admin.tsx` を編集フォームと下書きの操作に分ける（挙動は変えない）

日付：2026-12-12　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

## やったこと

- 管理画面の編集フォームと、下書き（編集中のスポット）を作る・変える処理を、新しい2つのファイルへ移した。状態（`draft`・`facilitiesText`・`busy` など）は `Admin` に残し、`SpotForm` には値と変更の関数を props で渡す。

| ファイル                  | 移したもの（分割前の行）                                                                                                                                                                                                                                                                                                                                                   | 行数 |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---: |
| `src/admin/spotDraft.ts`  | 26–27（`AmenityBooleanKey`）、56–60（`amenityChoiceValue`）、85–112（`blank`）、114–210（`normalizeDraftForSave`）。`setDraft` のコールバックの中身（260–263・269–281・287–298・304–310・316–320）を `withAmenityBoolean`・`withSeatingType`・`withPhotoRowAdded`・`withPhotoRowUpdated`・`withPhotoRowRemoved` に、`startEdit` の複製（326–332）を `draftFromSpot` にした |  227 |
| `src/admin/SpotForm.tsx`  | 498–876（`<section className={styles.editor}>` の編集フォーム）、29–54・62–83（`AMENITY_CHOICES`・`AMENITY_NOTE_ID`・`FACILITIES_HELP_ID`・`SELECT_LABEL_ID`・`SEATING_CHECKBOXES`・`PHOTO_ROLE_OPTIONS`）。`./Admin.module.css` を import。`useState` なし                                                                                                                |  460 |
| `src/admin/Admin.tsx`     | 残したもの：状態・`request`・`login`・`change`・`startEdit`・`startAdd`・`save`・`submit`・`remove`・`exportBackup`・ログイン画面・一覧・`ReviewModeration`/`SubmissionModeration`                                                                                                                                                                                         |  287 |
| `tests/spotDraft.test.ts` | 新規。純粋関数の16件（どれも引数を書き換えないことを `structuredClone` で確かめる）                                                                                                                                                                                                                                                                                        |    — |

- 行数：`src/admin/Admin.tsx` 893 → 287（`wc -l`）。
- `SpotForm` の props は `onFieldChange` などの名前で受け、分割代入で元の名前（`change`・`setAmenityBoolean` など）に付け直したので、JSX の本文は変えていない。
- import の向きは `Admin → SpotForm → spotDraft → lib/validation` の一方向（循環なし）。
- 挙動：変えていない。

### G4 の例外（既存テストの1行）

`tests/user-content-rules.test.ts` の「keeps the admin id field on the same rule as SPOT_ID_PATTERN」は、ソースの文字列を読んで ID の欄の `pattern="…"` を確かめるテスト。ID の欄が `SpotForm.tsx` へ移ったので、読むファイルだけを `src/admin/Admin.tsx` から `src/admin/SpotForm.tsx` に変えた（指揮役の判断で、G4・C3-4 の例外として承認）。テストの名前と、確かめる中身（`pattern` がちょうど1件で `SPOT_ID_PATTERN` と同じ）は変えていない。

## 確かめたこと

- 開始時の確認：`git diff --name-only origin/main...origin/noda` は空。開いている PR は #72（suzaki。`worker/`・docs・`tests/admin-auth-*`）だけで、`src/admin/` を触っていない。
- 移動の機械的な確認：分割前の `Admin.tsx` を作業用の場所に保存し、一時スクリプト（commit しない）で、元の行範囲と新しいファイルの対応する範囲を、空白と閉じ括弧の前のカンマ（prettier が付け外しするもの）を除いて比べた。JSX・定数・4つの関数・5つのコールバックの中身と `draftFromSpot`・Admin に残した3つの範囲の、17項目すべて一致。
- `npm run typecheck`：エラーなし。
- `npx vitest run tests/spotDraft.test.ts tests/admin-*.test.tsx tests/app.test.tsx tests/submissions-ui.test.tsx tests/ui-copy.test.tsx`：7ファイル・108件 通過。
- `npm ci`：成功。
- `npm run check`：
  - 1回目（テストの読むファイルを変える前）：失敗2件。`user-content-rules.test.ts` の上の1件（ID の欄の移動による）と、`tests/live-check-extra.test.ts` の「ずっと 503 なら…」（まとめて流したときの時間待ちの揺れ。単独では 10/10 通過）。
  - 2回目（テストの1行を変えた後）：終了コード 0。59ファイル・2,790件 通過。`live-check-extra.test.ts` も2回目で通った。
  - 3回目（この作業記録を書いた後、commit の前）：終了コード 0。59ファイル・2,790件 通過。
- `npm run build`：成功。束の大きさ（前 → 後）：admin の JS 24,049 → 24,602 バイト（gzip 7.66 → 7.87 kB、関数と props の受け渡しの分）。main（132,372）・global・MapView・maplibre の JS と、すべての CSS は、ハッシュも含めて変わらない。
- `npx playwright test tests/e2e/admin-*.spec.ts`：24 passed / 48 skipped / 0 failed。
- `npx playwright test`（全件）：897 passed / 1,026 skipped / 0 failed（4.3分）。
- 完了条件：C3-1 Admin.tsx 287行（≤400）・SpotForm.tsx 460行（<800）／C3-2 `grep -c useState src/admin/SpotForm.tsx` が 0／C3-3 `tests/spotDraft.test.ts` 16件通過／C3-4 `tests/admin-*.test.tsx` と `tests/e2e/admin-*.spec.ts` は中身を変えずに通過。
- できなかったもの：`origin/main` での E2E の skip の数は測っていない（G2 の skip の比較は NOT_RUN）。

## 残り

- 次の PR（C4：`SearchControls.tsx` の分割）。
- 気づいたが直していないこと：`Admin.tsx` の `request` が応答を `payload as Stored` で受けている（計画に記載済み。今回は移動だけ）。
