# 2026-12-12 スマホ幅の一覧の full の上端を、検索欄・右上の列と重ねない（ざき・Claude）

ブランチ：`suzaki`。決定は `docs/DECISIONS.md` の 2026-12-12「スマホ幅の一覧の full の上端を、検索欄・右上の列と重ねない」。

## 何が困っていたか

スマホ幅（799px 以下）で一覧（`#results`）を full にすると、シートの上端（つまみ・見出し・×）が検索欄・ワンタップの列・右上の列の下に入り、右上の一覧ボタンが × に重なって押せなかった。320×740・390×600 では Escape でしか閉じられなかった（`docs/worklog/2026-12-12-zaki-locate-button-over-results.md` の「残り」）。

## 実測（変更前。`npm run build` 後、Chromium のヘッドレスで測った）

| 画面    | 検索欄  | 右上の列（アカウント／i／一覧） | half の上端 | full の上端 | ×        |
| ------- | ------- | ------------------------------- | ----------- | ----------- | -------- |
| 390×844 | 12〜114 | 12〜58／68〜114／124〜170       | 270         | 101         | 149〜185 |
| 390×664 | 12〜114 | 同じ                            | 212         | 80          | 128〜164 |
| 320×740 | 12〜114 | 同じ                            | 237         | 89          | 137〜173 |
| 390×600 | 12〜114 | 同じ                            | 192         | 80          | 128〜164 |

計画の計算値と合った（390×664 の half だけ 213 → 212、差 1px 未満）。つまみはシートの上端から 38px の高さ（上端に接している）。

## やったこと

- `src/app/App.module.css`（799px 以下のメディアクエリの中だけ）
  - `.resultsPanel.sheetFull` の上限を `calc(100dvh - max(122px, calc(env(safe-area-inset-top) + 110px)))` にし、z-index を 1110（右上の列 1100 より手前、検索欄 1120 より奥）にした。高さ `min(88dvh, 820px)` は変えていない。
  - full の間にシートに覆われる部品を隠す `.coveredByFullSheet`（`visibility: hidden`）を足した。
- `src/app/App.tsx`
  - 一覧を full で描いているとき（`renderedPanel === 'results' && sheetExtent === 'full'`）、一覧ボタンと「このエリアを検索」に `.coveredByFullSheet` を付ける。アカウントと「使い方・情報」には付けない。
  - `dismissPanel` で `closePanel` を `flushSync` で先に反映してからフォーカスを戻すようにした（隠れたままの一覧ボタンへの `focus()` が効かず body に落ちるのを防ぐ）。戻り先の決め方は変えていない。
- `tests/e2e/full-sheet-top.spec.ts`（新規）：計画の完了条件 1〜11。スマホの4つの大きさ（390×844・390×664・320×740・390×600）は mobile プロジェクトで、1280×800 は desktop プロジェクトで確かめる。
- `tests/e2e/locate-button-over-results.spec.ts`：背の低い画面の full を Escape で閉じていた回避を、× で閉じる形に直した。
- `design.md`（Mobile bottom sheets）・`docs/DECISIONS.md`・`NEXT_WORK.md`（候補21 の行の「残り」だけ）を直した。

変更後の full の上端は4つの大きさすべてで 122px、高さは 390×844 で 722px（half 574px）、390×664 で 542px（half 452px）、320×740 で 618px（half 503px）、390×600 で 478px（half 408px）。

## 検証

| コマンド                                                                                                       | 結果                                                                                                           |
| -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `npm ci`                                                                                                       | 成功                                                                                                           |
| `npm run typecheck`                                                                                            | 成功                                                                                                           |
| `npm run lint`                                                                                                 | 成功                                                                                                           |
| `npx prettier --check . '!.claude/**'`                                                                         | 成功                                                                                                           |
| `npm test`                                                                                                     | 39 ファイル・2036 件 成功                                                                                      |
| `npm run build`                                                                                                | 成功                                                                                                           |
| `npm run check`                                                                                                | format:check が、コミットしない `.claude/` の未整形（22 ファイル）で失敗。中の各コマンドは上のとおり別々に成功 |
| `npx playwright test tests/e2e/full-sheet-top.spec.ts --repeat-each=3`（手元の Chromium、`E2E_CHROMIUM_PATH`） | 45 件成功・90 件スキップ（スマホ幅だけ・PC だけの確認）                                                        |
| `npx playwright test`（全体、同上）                                                                            | 563 件成功・403 件スキップ・失敗 0                                                                             |
| `git diff --stat origin/main -- src/lib/initialView.ts src/components`                                         | 空                                                                                                             |

390×844・390×664・320×740・390×600 の full のスクリーンショットを撮り、つまみ・見出し・× が検索欄・右上の列に隠れず、一覧ボタンが描かれていないことを目で確かめた（変更前は 390×600 で × の位置に一覧ボタンが重なっていた）。実機の iOS Safari・Android Chrome は NOT_RUN。

## レビュー・テストの結果と手直し

テスト役は PASS（`tests/e2e/full-sheet-top-extra.spec.ts` を追加）、レビュー役は APPROVE。マージ前に次を直した。

- SHOULD：背の低い横向きでは full の上限（`100dvh - 122px`）が half の上限（`100dvh - 118px`）を下回り、full が half より低くなった（740×360 で full 238px・half 242px）。full の `max-height` を `max(上の上限, min(68dvh, 620px, calc(100dvh - 118px)))` にし、half の高さを下限にした（740×360 では full も 242px、上端 118px）。縦向きの4つの大きさは変わらない（上端 122px）。extra の spec に、740×360 と 664×390 で full の高さが half 以上になる確かめを足した。
- NIT2：読み込みに失敗している間は × で閉じても一覧が残り、full なら一覧ボタンも隠れたままなので、フォーカスが body に落ちた。`dismissPanel` で戻り先が見えないとき（`checkVisibility({ visibilityProperty: true })` が false）は、残っている一覧の見出しへフォーカスを移すようにした。extra の spec に `/api/spots` を失敗させる確かめを1件足した。
- `design.md`・`docs/DECISIONS.md` を上の2つに合わせた。

手直しの後の検証：

| コマンド                                                                      | 結果                               |
| ----------------------------------------------------------------------------- | ---------------------------------- |
| `npm run typecheck`・`npm run lint`・`npx prettier --check . '!.claude/**'`   | 成功                               |
| `npm test`                                                                    | 39 ファイル・2036 件 成功          |
| `npm run build`                                                               | 成功                               |
| `npx playwright test`（全体）                                                 | 582 件成功・441 件スキップ・失敗 0 |
| `full-sheet-top.spec.ts`・`full-sheet-top-extra.spec.ts` を `--repeat-each=3` | 102 件成功・204 件スキップ・失敗 0 |

## 残り

- 390×600 の peek では、位置情報の知らせがつまみに重なる（以前から。今回の対象外）。
- full の見出しのあたりに地図のピンが透けて見える（シートの背景が `rgba(255, 255, 255, 0.98)` のため。以前から）。
- テスト役の確認で `npm test` が1回だけ失敗した（再実行では再現せず、こちらの実行では2回とも 2036 件成功）。
- 横向き（664×390 など）の half の上端（約122〜125px）が右上の一覧ボタン（124〜170）と重なる（以前から。今回の対象外）。
- 文字を大きくした端末（200%）では検索欄・ワンタップの列が高くなり、122px の上端がワンタップの列の下に入る恐れがある（未計測）。
- 画面の幅を 800px 以上から 799px 以下へ変えた瞬間に一覧ボタンにフォーカスがあり、一覧が full だと、隠れてフォーカスが落ちる（つまみ・× の操作ではフォーカスはシートの中にあるので起きない。既知の制限）。
- PR・本番への反映はまだ。

## 本番への反映（2026-12-12）

- PR #53 をマージ（CI 緑）。`npm run build && npx wrangler deploy`、Version ID `127480f8-f384-459c-bff5-f2f3b0961b6b`。`npm run check:live`：OK 18・WARN 0・FAIL 0。
- 公開URLを 390×844 で開き、一覧を full にすると上端 122px・高さ 722px、× の中心で × が押せ、右上の一覧ボタンは隠れていることを確かめた。
