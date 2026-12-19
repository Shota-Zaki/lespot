# 改善案 D1：通知のテストの揺れ（notices-extra.spec.ts の「通知を閉じる」の tap）

日付：2026-12-13　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

## 結論

- **再現なし**。手元で揺れ（「通知を閉じる」の tap が地図の canvas に遮られて 30秒で時間切れ）は一度も出なかった（下の回数）。
- 測った事実から、**H1 の経路はある**（起動時の知らせが `ready` の後に 228px 動くことがある）。H2（知らせと現在地ボタンが互いに測り合って動き続ける）を示すものは無かった。H3（知らせが作り直される）も見ていない。
- 起こりうる経路（H1）を塞ぐ条件待ちを、テストだけに入れた（`src/` の変更なし）。
- 30秒ずっと遮られた点は、H1 の「1回動く」だけでは説明しきれない（Playwright は遮られると測り直してやり直すため）。トレースが残っていないので、ここは分からないまま。

## 調べたこと

### 再現の試み（修正前、`npm run build` の後）

- `npx playwright test tests/e2e/notices-extra.spec.ts:133 --project=desktop --repeat-each=50 --workers=24`：50 passed・0 failed。
- 同じく `--repeat-each=300 --workers=24`：300 passed・0 failed（1.0分）。
- 全件 `npx playwright test --reporter=line` を続けて3回：3回とも 897 passed・1,026 skipped・0 failed（各4.3分）。
- 環境：Windows 11、24 論理コア、`playwright.config.ts` の `trace: 'retain-on-failure'`。落ちなかったのでトレースは無い。

### 知らせの箱の測定（scratchpad の一時 spec。commit しない）

- 条件：このテストと同じ準備（390×664・hasTouch・時計の install・`/?spot=noritake-garden`・タイルを止める・`/api/spots` を fixture で返す）。`addInitScript` で、時計を入れる前の `requestAnimationFrame` を使い、読み込みから6秒の間、毎フレームの知らせの箱・「通知を閉じる」の箱・その中心の一番上の要素（`elementFromPoint`）・地図の部品（`slide-zoom-control`）の有無を記録し、`ready`（一覧のボタンに件数が出た時点）に印を入れた。
- 6回（workers 6）：知らせは約 210〜230ms に `12,463,322x55`（既定の位置）で出て、約 320〜350ms に `12,235,322x55`（詳細のシートの上）へ1回だけ動き、その後は動かない。全回で `ready` より前に動き終わっていた。
- 96回（workers 24。負荷が高い状態）：
  - 動き方は 95回が `12,463 → 12,235` の1回だけ、1回は最初から `12,235`。行ったり来たりは0回（H2 なし）。
  - **3回は `ready` の後に動いた**（例：249ms に 463 で出る → `ready` → 442ms に地図の部品が出る → 484ms に 235 へ動く）。この3回はどれも `ready` の時点で地図の部品がまだ無かった。
  - 知らせが 235 へ動くのは、いつも地図の部品が出た後で、その差は 0〜150ms（中央値 0ms）。地図の部品が出る前に動いた回は0回。
  - 「通知を閉じる」の中心の一番上の要素は、全フレームで「通知を閉じる」自身（canvas に覆われたフレームは0）。
- 読み取り：負荷が高いと、テストが `ready` の後に知らせの箱を測った直後に知らせが上へ 228px 動き、測った位置（元の位置）を押すと、そこにあるのは地図の canvas になる（H1）。
- コード：`useLocateLift` は知らせを測らず、`useNoticeLift` は `appliedLocateLift` を読むだけなので、互いに測り合う輪は無い（H2 の経路が無い）。

## 直したこと

- `tests/e2e/notices-extra.spec.ts`：`noticeSettled(page)` を足し、起動時の知らせを閉じる前に呼ぶ（1つ目のテストの `click()` の前と、タッチのテストの `tap()` の前）。
  - 「通知を閉じる」が見える → 地図を作れる環境では `slide-zoom-control` が見えるまで待つ（地図を作れない環境では待たない）→ `expect.poll`（間隔 250ms）で知らせの箱が2回続けて同じになるまで待つ。250ms は、地図の部品が出てから知らせが動くまでの最大（150ms）より長くした。
  - `waitForTimeout` は使っていない。テストの確かめる内容（8秒で消える等）は変えていない。テストの数は同じ。
- 行番号：タッチのテストは 133 行目 → 157 行目、1つ目のテストは 81 行目 → 104 行目に動いた。

## 確かめたこと（修正後）

- `npx playwright test tests/e2e/notices-extra.spec.ts:157 --project=desktop --repeat-each=50 --workers=24`（タッチのテスト。計画の `:133` と同じテスト）：50 passed・0 failed。
- 同じく `--repeat-each=300 --workers=24`：300 passed・0 failed（1.1分）。
- `npx playwright test tests/e2e/notices-extra.spec.ts:104 --project=desktop --repeat-each=50 --workers=24`（1つ目のテスト）：50 passed・0 failed。
- `npx playwright test tests/e2e/notices-extra.spec.ts --project=desktop --repeat-each=10 --workers=24`：120 passed・0 failed。
- `npm ci`：終了コード 0。
- `npm run check`：終了コード 0（vitest 65ファイル 3,106件 通る）。
- `npx playwright test --list`：`Total: 1923 tests in 45 files`（前と同じ）。
- `npm run build`：成功。
- 全件 `npx playwright test --reporter=line` を6回（各4.2〜4.3分）。**`notices-extra.spec.ts` は6回とも落ちなかった**。ただし、ほかの spec が1件ずつ落ちた回が3回あり、「3回続けて失敗 0」（完了条件 D1-4）は満たしていない：
  1. 897 passed・1,026 skipped・0 failed
  2. 896 passed・1 failed：`covered-controls.spec.ts`（667×375 の info、desktop）の `page.goto: net::ERR_NO_BUFFER_SPACE`。Windows のソケットの不足（環境）で、テストの中身ではない。
  3. 896 passed・1 failed：`spot-link.spec.ts:62`（narrow）の axe で `aria-prohibited-attr`（`<div class="_map_…" aria-label="休憩スポットの地図">` に role が無い）。地図の入れ物に一時的に role が無い瞬間を測った揺れとみられる（未調査）。
  4. 897 passed・0 failed
  5. 896 passed・1 failed：`notices.spec.ts:725`（narrow）「a notice that dismisses itself goes away after eight seconds, but not while its close button has focus」で `toContainText` が `element(s) not found`（知らせが早く消えた）。次の回が `test-results/` を消したため、トレースは残っていない（未調査）。
  6. 897 passed・0 failed
- 修正前の全件3回（上の「再現の試み」）は3回とも 0 failed だったので、2・3・5 の失敗が今回の変更で増えたとは言えない（変えたのは `notices-extra.spec.ts` だけで、落ちた spec はどれも別のファイル）。
- 完了条件：
  - D1-1：上の「結論」「調べたこと」（再現なし。H1 の経路の測定値）。
  - D1-2：`src/` の変更なし（この commit の変更は `tests/e2e/notices-extra.spec.ts` と作業記録だけ）。
  - D1-3：50 passed・0 failed（上）。
  - D1-4：**満たしていない**（6回のうち 0 failed は1・4・6回目。2・3・5回目にほかの spec が1件ずつ落ちた）。
  - D1-5：NOT_RUN（PR 未作成）。
  - G1：終了コード 0。G2：0 failed の回は 897 passed・1,026 skipped（前と同じ）。G5：vitest 3,106件・`--list` 1,923件（前と同じ）。G7：追加行に `waitForTimeout` なし（`git diff | grep "^+" | grep -c waitForTimeout` → 0）。
  - G3・G4（この commit の分）：削除なし、変更2ファイル（`M` spec、`A` 作業記録）。`origin/main...HEAD` 全体には、まだ push していない前の commit（改善案 C）が入っているため、PR の単位で改めて判定する。

## 残り

- 揺れそのものは再現していない。CI でまた落ちたら、`playwright-test-results` のトレースで「intercepts pointer events」の行と、各回の知らせの箱を見る（30秒ずっと遮られた理由は未解明）。
- 新しく見つけた揺れの候補（今回は直さない。1PR1目的）：`spot-link.spec.ts:62` の axe の `aria-prohibited-attr`（地図の入れ物の `aria-label` に role が無い瞬間）と、`notices.spec.ts:725` の「8秒で消える」（知らせが早く消えた）。どちらも全件の実行で1回ずつ。
- 同じファイルの、ほかの「通知を閉じる」（レビュー時点の 198・223・591 行。追記後は 212・237・605 行）には待ちを入れていない。どれも `?spot=does-not-exist` か `/` で開き、選んだスポットの詳細のシートが無いので、知らせが ready の後にシートの上へ動く道（H1）に当たらない。

## レビュー後の追記（SHOULD・NIT への対応）

- 起動時の知らせは自動で消える（時計を差し替えても実時間で8秒）ので、`noticeSettled` の待ちが長いと、待っている間に知らせが消えて時間切れになりうる（レビューの SHOULD）。待ちに明示の上限を入れた：「通知を閉じる」が見える 1秒、`slide-zoom-control` が見える 1.5秒、箱が止まる `expect.poll` 1.5秒（合計 約4秒）。箱は `evaluateAll` で、要素を待たずに読む（はじめ `boundingBox({ timeout: 250 })` にしたところ、負荷の高い100回の1回で、見えている知らせの測定が 250ms を超えて落ちたため）。
- `expect.poll` の中で知らせの数が0なら「知らせが先に消えた（待ちの間に自動で消えた）」を返し、失敗の文で分かるようにした。
- コメントに、250ms の根拠（測定96回の最大 150ms）と、PC 幅（800px 以上）では知らせは持ち上がらないが同じ待ちを入れていることを書いた。
- 確かめたこと（`npm run build` の後）：`npx playwright test tests/e2e/notices-extra.spec.ts --repeat-each=20` → 240 passed・480 skipped・0 failed。タッチのテスト（171 行目）`--project=desktop --repeat-each=300 --workers=24` → 300 passed。1つ目のテスト（118 行目）`--repeat-each=100 --workers=24` → 100 passed。`npm run check` 終了コード 0（vitest 65ファイル 3,106件）。`npx playwright test --list` 1,923件。全件の E2E はこの追記の後は回していない（NOT_RUN）。
- 候補（今回は直さない。計画の Q2）：`tests/live-check-extra.test.ts` の「ずっと 503 なら、5秒・10秒待って…」が、手元でまとめて流したときに1回揺れた記録がある（C3 の作業記録）。今回の `npm run check` では落ちなかった。
