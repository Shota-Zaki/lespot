# 改善案 C2：`src/lib/search.ts` を4つのファイルに分ける（挙動は変えない）

日付：2026-12-12　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

## やったこと

- `search.ts` の設備の文の読み取り・項目ごとの判定・検索条件の述語を、新しい4つのファイルへ移した。関数の中身・正規表現・コメントは1文字も変えていない（分割前の `search.ts` の行範囲をそのまま切り出し、各ファイルの先頭の説明・`import` と、末尾の `export { … }` だけを書き足した。宣言の行に `export` を付けないことで、移した行を変えずに済ませた）。

| ファイル                    | 移したもの（分割前の行）                                                                                                                                                                                                                          | 行数 |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---: |
| `src/lib/facilityForms.ts`  | 51–384：`ITEM_TERMS`・`normalizeFacility`・`HAS`/`NONE`・`ROOF_FORMS`・`POWER_FORMS`・`ALL_FORMS`・`DENIALS`・`NEUTRAL_FORMS`・`PAREN_FORMS`・`everyClause`・`isNeutral`・`SPACED_ENDING` など                                                    |  373 |
| `src/lib/facilityText.ts`   | 386–453（`cached`・`readFacilities`・`readRoofText`）、484–491（`readPowerText`）、543–878（`readLooseClauses`・`readItemLines`・`readItemText`・`OTHER_TERMS`・`readOtherText` など）。控えの WeakMap 4つはこのファイルに1つずつ                 |  454 |
| `src/lib/facilityLevels.ts` | 455–482（`resolveRoofLevel`・`PowerState`）、493–541（`explicitPowerLevels`・`resolvePowerState`）、880–1079（`resolveItemState`・`decideItem`・`resolveDeskLevel`・`resolveSmokingState`・`resolveAcLevel`・`resolveWifiLevel`・席の種類の判定） |  316 |
| `src/lib/spotPredicates.ts` | 1081–1272：`hasAmenity`・`hasFreeAccess`・`hasSmokingSpace`・`hasSeatingType`・`matches*`・`toggleMultiFilterOption`・`matchesSpotQuery`                                                                                                          |  227 |
| `src/lib/search.ts`         | 残したもの：`Filters`・`SearchResult`・`distanceMeters`・`searchSpots`・`format*`・`calcWalkingMinutes`・`WALKING_METERS_PER_MINUTE`・設備タグ・バッジ。述語は `spotPredicates` から import し、`export { … }` で出し直す                         |  348 |

- 行数：`search.ts` 1,532 → 348（`wc -l`）。
- 依存の向き：`search` → `spotPredicates` → `facilityLevels` → `facilityText` → `facilityForms`。ほかに `search` → `facilityLevels`（バッジの `resolveRoofLevel`・`resolvePowerState`）、`spotPredicates` → `facilityText`（`readOtherText`・`readPowerText`）、`spotPredicates` → `facilityForms`（型 `AmenityKey`）。どれも同じ向きで、循環は無い。新しい4ファイルは `./search` を import しない。
- `search.ts` の外から見える名前（値26個、型 `Filters`・`SearchResult`・`KeyBadge`・`KeyBadgeKind`・`KeyBadgeTone`）は増減なし。新しい4ファイルの中の名前は、使う側のために export したが、`search.ts` からは出し直していない。
- 挙動：変えていない。`search.ts` を import している `src/`・`tests/` のファイルは変えていない。

## 確かめたこと

- 開始時の確認：指揮役の指示で、ブランチの切り替え・merge はしていない（`suzaki` の HEAD `a35ad37` の上に作った）。`git diff --name-only origin/main...origin/noda`：0件。開いている PR は #72（suzaki。`worker/`・`docs/`・`tests/admin-auth-*`）だけで、`src/lib/` を触っていない。
- 移しただけかの機械的な確認（スクラッチの一時スクリプト。commit しない）：TypeScript の構文木で、分割前の `search.ts` の最上位の宣言（関数・定数・型。前のコメントを含む本文）136件が、分割後の5ファイルのどれか1つに同じ名前で1回だけあり、本文が1文字も違わないことを確かめた（NG 0件。分割後にだけある宣言も0件）。差は `facilityForms.ts` の先頭の `ITEM_TERMS` の前にファイルの説明のコメントが付いたことだけ。
- `npm ci`：成功。
- `npm run check`：終了コード 0（typecheck・lint・format:check・test 58 files / 2,774 passed・build）。
- `npx vitest run tests/core.test.ts tests/negation-extra.test.ts tests/other-negation-extra.test.ts tests/other-negation.test.ts tests/seating-conditions.test.ts tests/seating-conditions-extra.test.ts tests/published-data.test.ts`：7 files / 1,594 passed。
- `npm run build` のあと `npx playwright test --reporter=line`（desktop・mobile・narrow の全件）：897 passed・1,026 skipped・0 failed（4.3分）。skipped は幅ごとの意図した skip。分割前の同じ全件の実行はしていない（skip の数の比較は NOT_RUN。skip は spec の中の幅の条件で決まり、このファイルとは関係しない）。
- メインのページの JS の大きさ（`npm run build` の前後、`dist/assets` のバイト数）：`main` 132,368 → 132,372（+4）、`global` 308,452 → 308,452（同じ）。`admin`・`MapView`・`maplibre` も同じバイト数。
- 完了条件：
  - C2-1：`wc -l`：`search.ts` 348（450以下）、`facilityForms.ts` 373・`facilityText.ts` 454・`facilityLevels.ts` 316・`spotPredicates.ts` 227（どれも800未満。G7 も同じ）。
  - C2-2：`node --import tsx -e "import('./src/lib/search.ts').then(m => console.log(Object.keys(m).sort().join('\n')))"` の出力が、分割前と `diff` で一致（26件）。
  - C2-3：`grep -n "from './search'" src/lib/facility*.ts src/lib/spotPredicates.ts`：0件。
  - C2-4：この変更で `src/components`・`src/app`・`tests` は変えていない（`git diff HEAD~1 HEAD -- src/components src/app tests` が0行）。`origin/main...HEAD` では、push 前の E3 の commit（`SubmitSheet.tsx`・tests の5ファイル）の差分が出るため、そちらは C2 の差分ではない。
  - G3〜G5：この commit の変更は `src/lib/` の5ファイルとこの作業記録だけ（削除なし、既存テストの変更なし、`api/`・`worker/`・`package*.json`・`data/` などなし）。`origin/main...HEAD` 全体には push 前の E5・E6 の削除（`allow-removal` が要るもの）が含まれる。

## 残り

- push・PR の作成（push 前の E3・E5・E6 と同じブランチに積んでいる。PR の分け方は指揮役・オーナーの判断）。
- 次の PR（C3：`Admin.tsx` の分割）。
- 気づいたが直していないこと：なし。
