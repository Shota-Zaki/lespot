# 2026-12-12 スマホ幅で、シートに完全に覆われた部品を描かず・フォーカスさせない

担当：ざき（Claude）。ブランチ `suzaki`（`origin/main` `ff53b62` と同じ所から）。

## 背景

スマホの作り（幅 799px 以下）で、一覧・詳細・投稿の詳細・情報のシートの下に完全に入った部品（右上の一覧ボタン、下のバー、現在地ボタンなど）が、見えないのに Tab でフォーカスでき、読み上げにも出ていた（WCAG 2.4.11。`2026-12-12-zaki-landscape-sheet-top.md` の「残り」と `NEXT_WORK.md` のオーナー待ち）。PR #53 の `coveredByFullSheet` は一覧 full だけが対象だった。

## やったこと

- `src/lib/boxOverlap.ts`：`boxInside(outer, inner, tolerance = 1)`（箱が内側に収まるか。±1px は内側）を足した。`tests/boxOverlap.test.ts` に単体テスト6件。
- `src/hooks/useSheetCover.ts`（新規）：描いているパネル（`panelRef`）と、印 `data-sheet-coverable` の付いた部品の箱・層を測り、完全に覆われたもの（箱がシートの内側＋層がシートより後ろ）に `data-sheet-covered` を付ける。
  - 層は「`.shell` 直下の祖先の computed `z-index`（auto は 0）」。同じ値なら DOM で先にある方が後ろ。
  - 799px 以下だけ（`matchMedia`）。PC の幅では印を付けない。
  - 覆われる部品にフォーカスがあれば、先にシートの見出し（`h2[tabindex="-1"]`）へ移す。
  - 後片付け（layout effect）で印を全部外すので、シートを閉じた同じ描画で隠すのが解ける。`dismissPanel` の `flushSync(closePanel)` の後の `focus()` は見えている戻り先に効く。
  - 測り直し：呼び出し側の `layout`（パネルの種類・`expanded`・`sheetExtent`・「このエリアを検索」「投稿の続きを書く」の有無・現在地ボタンを持ち上げるか）が変わったとき、シートの `ResizeObserver`、`resize`、`matchMedia` の change、`#spot-map` の childList（地図の警告の出し入れ。地図の移動では DOM の追加・削除が無いので測らない）。毎フレームは測らない。React の state を使わないので setState のループは起きない。
- `src/app/App.tsx`：フックを呼ぶ（`layout` の文字列を渡すだけ）。アカウント・使い方・情報・一覧ボタン・「このエリアを検索」・「投稿の続きを書く」に `data-sheet-coverable=""`。
- `src/components/dock/WhooBottomDock.tsx`（投稿・保存済みの場所・現在地）、`src/components/map/MapView.tsx`（地図を再読み込み）、`src/components/map/SlideZoomControl.tsx`（`role="slider"`）に `data-sheet-coverable=""`。見た目・ほかの props は変えていない。
- `src/app/App.module.css`：799px 以下のメディアクエリの中に `[data-sheet-covered] { visibility: hidden; }`。
- 既存の `coveredByFullSheet`・`locateCovered`・`locateOverPin` は残した。
- `tests/e2e/covered-controls.spec.ts`（新規。desktop プロジェクトだけ）：
  - E1：10の大きさ × 8状態（詳細の小さい表示、「詳細を見る」、一覧 peek・half・full、投稿の短い・長い、情報）で判定の規則を確かめる。部品は aria-label・文字で探し、アプリの印には頼らない。シートと部品の箱・層をその場で測って「覆われているか」を決めるので、文字の幅（Linux の CI）に左右されない。
  - E2：「このエリアを検索」（360×380 の一覧 half で隠れる、横向き4種の half では見えている）。地図を引くと背の低い画面ではピンと地図の警告に当たるので、地図の canvas に Minus キー（縮小）を送って出す（矢印キーの移動は dragstart・zoomstart が来ず、利用者の移動として扱われない）。
  - E3：完了条件1・2（固定の期待）。E4：568×320 の「詳細を見る」で i は見えている。
  - E5：シートの見出しから Tab を最大100回。隠れた部品・見えない要素に止まらず、body はページの最後の要素の後だけ。
  - E6・E7：フォーカス中に覆われると見出しへ。Escape で一覧ボタンへ戻る。568×320 の長い投稿を × で閉じると見えている要素へ。
  - E8：390×664 で「保存済みの場所」から開く。E9：axe 0件・横スクロールなし、PC（1280×800・844×390）は全部見えている（844×390 の「投稿」はフォーカスできる）。
- 文書：`design.md`（Mobile bottom sheets に決まり）、`docs/DECISIONS.md`（2026-12-12 の節）、`NEXT_WORK.md`（候補4・候補13 の自分の行とオーナー待ちの1行）。

## 変更前のビルドで新しい spec を流した結果（完了条件12）

`ff53b62` を別の作業ツリーで `vite build` し、`vite preview`（4174番）に対して流した（Chromium headless shell 1243、desktop）：99 failed・17 passed。

E1 で「覆われているのに描いている部品」（判定の規則の前半。変更後はすべて隠れる）：

| 大きさ  | 詳細（小）     | 詳細を見る           | peek   | half       | full           | 投稿（短）       | 投稿（長）           | 情報         |
| ------- | -------------- | -------------------- | ------ | ---------- | -------------- | ---------------- | -------------------- | ------------ |
| 664×390 | 投・保・現     | 投・保・現           | 投・保 | 投・保     | 投・保         | 投・保・現       | 一覧・投・保・現     | 保           |
| 740×360 | 投・保・現     | 一覧・投・保・現・再 | 投・保 | 投・保     | 投・保         | 投・保・現       | 一覧・投・保・現     | なし（通る） |
| 667×375 | 投・保・現     | 一覧・投・保・現・再 | 投・保 | 投・保     | 投・保         | 投・保・現       | 一覧・投・保・現     | 保           |
| 568×320 | 投・保・現     | 一覧・投・保・現・再 | 投・保 | 投・保     | 投・保         | 一覧・投・保・現 | 一覧・投・保・現     | 保           |
| 360×380 | 投・保・現・再 | 一覧・投・保・現・再 | 投・保 | 投・保・再 | 投・保・再     | 投・保・現       | 一覧・投・保・現・再 | 投・保       |
| 320×568 | 投・保・現     | 投・保・現           | 投・保 | 投・保     | 投・保・再・ズ | 投・保           | 投・保・現           | 投・保       |
| 390×844 | 投・保         | 投・保・現・ズ       | 投・保 | 投・保     | 投・保・ズ     | 投・保           | 投・保               | 投・保       |
| 390×664 | 投・保         | 投・保・現・ズ       | 投・保 | 投・保     | 投・保・ズ     | 投・保           | 投・保               | 投・保       |
| 320×740 | 投・保         | 投・保・現・ズ       | 投・保 | 投・保     | 投・保・再・ズ | 投・保           | 投・保               | 投・保       |
| 390×600 | 投・保         | 投・保・現           | 投・保 | 投・保     | 投・保・ズ     | 投・保           | 投・保・現           | 投・保       |

（略号：一覧＝一覧ボタン、投・保＝下のバーの「投稿」「保存済みの場所」、現＝現在地ボタン、再＝地図を再読み込み、ズ＝ズームのつまみ。）

ほか：E2 の5件、E3 の4件（一覧ボタンが 1 件見つかる）、E5 の3件（740×360「詳細を見る」は 40 回目に「地図を再読み込み」、320×568「詳細を見る」は 57 回目、390×664 詳細（小）は 49 回目に「投稿」に止まる）、E6（フォーカスが一覧ボタンに残る）、E7 の前半、E8、E9 の5件が落ちた。

完了条件12 との差（計画の表と規則の食い違い。規則を正とした。指揮役が受け入れた）：「320×568 の『詳細を見る』のズームのつまみ」は落ちない。実測でつまみの箱は (272,124)–(316,444)、シートの上端は 147.7px で、つまみの上 24px がシートの外に出ている（当たり範囲も細い線も見えて押せる）ため、決めたこと1（箱が内側に収まるときだけ隠す）では「部分的に見える」になる。計画の表は 5×5 点の `elementFromPoint` で、上の点がピンに当たっていたため「完全に覆われた」と数えていた。ズームが隠れることは 320×740・390×844・390×664 の「詳細を見る」と full で確かめている。ほかの完了条件12 の判定（740×360・667×375・568×320・360×380 の一覧ボタン、390×664 詳細（小）の「投稿」、完了条件6）は落ちた。

## 検証（変更後）

- `npm ci`：成功。
- `npm run typecheck`・`npm run lint`：成功。
- `npx prettier --check . '!.claude/**'`：成功。`npm run check` の format:check は、commit しない `.claude/` の手元ファイル（27件）だけで落ちる（前回と同じ）。
- `npm test`：40 files・2046 tests passed。
- `npm run build`：成功。
- `npx playwright test tests/e2e/covered-controls.spec.ts --repeat-each=3`：348 passed・696 skipped（mobile・narrow は skip する作り）。
- E2E 全体（1回目。下の4件の出発点を変える前）：855 passed・964 skipped・5 failed。
  - `locate-button-over-results.spec.ts:333`（mobile）「keyboard: Tab reaches the lifted button over peek…」と `:404`（mobile）「Enter on the lifted button starts locating」、`locate-button-over-pin.spec.ts:344`（mobile・narrow）「the lifted locate button stays while it has keyboard focus…」：どれも、一覧 peek・詳細の小さい表示の下に入った「保存済みの場所」にフォーカスしてから Tab で持ち上げた現在地ボタンへ進む。今回の決まり（下のバーも隠す）で「保存済みの場所」が隠れてフォーカスできないので落ちた（単独でも再現）。
  - `chosen-spot-and-locate-button-extra.spec.ts:74`（mobile）：開いた直後に一覧ボタンの件数が5秒で出なかった。単独で流し直すと通った（全体を並列で流したときの遅れ）。

### 既存の E2E 4件の出発点を変えた理由

上の4件は、見えていない「保存済みの場所」を `.focus()` で出発点にしていただけで、利用者の操作ではない。確かめたい期待は「持ち上げた現在地ボタンにキーボードで届く」ことなので、出発点だけを、見えているシートのつまみ（シートで最初にフォーカスできる部品。DOM で現在地ボタンのすぐ後）に変え、Shift+Tab でボタンへ進むようにした（案 A。既存の E2E 2ファイル `locate-button-over-results.spec.ts`・`locate-button-over-pin.spec.ts` の出発点の変更は、指揮役が承認した）。期待（ボタンにフォーカスが当たる、枠がシートに隠れない、full では届かない、Enter で現在地の取得が動く、フォーカスがある間は隠れない、外れると隠れる）は1つも変えていない。`locate-button-over-results.spec.ts` の full の確かめも、同じくつまみから Shift+Tab にした（この変更の後は、隠れた「保存済みの場所」の `.focus()` が効かず、body からの Tab になっていた）。

- 2つの spec（`--repeat-each=3`）：48 passed・78 skipped。
- E2E 全体（2回目。`npx playwright test --trace off --reporter=line`）：860 passed・964 skipped・0 failed（`chosen-spot-and-locate-button-extra.spec.ts:74` も通った）。

### テスト役・レビュー役の指摘への対応（修正1周目）

- 【FAIL】「投稿の続きを書く」（`data-submit-resume`。`.shell` 直下で z-index 5）も対象にした（`data-sheet-coverable=""`）。`.shell` 直下なので、層は 5 とシートの 1050／1110 の比較になり「後ろ」と判定される。シートを出している間に書きかけが現れても測り直すよう、`layout` に `resumeShown` を足した。`tests/e2e/covered-controls.spec.ts` の候補にも足した。
- テスト役の `tests/e2e/covered-controls-extra.spec.ts`（「書きかけの投稿」のテスト）は、隠れた後に `getByRole` で探すとアクセシビリティツリーに出ず `evaluate` が待ち続けて落ちた（隠したことで起きる、テストの探し方の問題）。そのロケーターだけ `includeHidden: true` にした。期待（覆われているのに描いて Tab で止まれる、が無い、閉じたら見えている）は変えていない。
- 【SHOULD】E1 の判定に、フックと別のやり方を足した：覆われたと判定した部品は、箱の四隅から 2px 内側の4点と中心で `elementFromPoint` がシートの中の要素を返すこと。ただし、シートの丸い角（border-radius）の透けた所に入った点は数えない（情報パネルの左下の角に「投稿」の角が、「詳細を見る」・full の右上の角にズームの角が入る。計画のリスクのとおり、角の透けた所に端があっても「内側」とみなして隠す）。
- 【SHOULD】既存の仕組みで隠れる部品を状態で決めて外すのをやめ、部品に既存の印（CSS Modules のクラス名に残る `coveredByFullSheet`・`locateCovered`）が付いているときだけ外すようにした。「現在地」も、`locateCovered`・`locateOverPin` が立っていなければ確かめる。
- 【SHOULD】`layout` に入れる持ち上げの値を px から `appliedLocateLift !== null` にしたところ、既存の E2E 5件（`chosen-spot-and-locate-button-extra.spec.ts:405` mobile・narrow、`locate-button-over-pin-extra.spec.ts:311` mobile・narrow、`locate-button-over-results-extra.spec.ts:231` mobile）が単独でも落ちた。シートの大きさが変わると、フックの ResizeObserver が先に測り（現在地ボタンはまだ古い位置でシートの下）、その後で現在地ボタンが新しい高さへ動くため、高さの変化で測り直さないと古い判定（隠す）が残る。px に戻すと5件とも通ったので、px のまま残した（理由を `App.tsx` のコメントに書いた）。
- 【NIT】`useSheetCover.ts`：`.shell` に届かない部品は「後ろでない」（隠さない）にした。シートの箱と層は `measure` の中で1回だけ測る。
- 検証（修正1周目の後）：typecheck・lint・`npx prettier --check . '!.claude/**'`・`npm test`・`npm run build` は成功。covered-controls と extra を `--repeat-each=3`：402 passed・804 skipped（px に戻す前に流した。戻した後は流していない）。E2E 全体（px に戻した後）：877 passed・1000 skipped・**1 failed**。
  - `notice-over-sheet-top-extra.spec.ts:424`（desktop、390×600）「the notice keeps the top of the list pressable and does not cover 「投稿の続きを書く」」：一覧 half で「投稿の続きを書く」がシートに完全に覆われて隠れるようになったため、`getByRole('button', { name: '投稿の続きを書く' })` がそのボタンを見つけられず、`evaluate` がタイムアウトする（単独でも再現）。期待（知らせがこのボタンの中心を覆わない）そのものは変わらない。→ ロケーターに `includeHidden: true` を付けた（指揮役が承認）。理由：シートに完全に覆われた「投稿の続きを書く」は、今回の決まりで隠れるのが正しい動き。テストの期待（知らせがボタンの中心を覆わない）は変えていない。指摘3 を px のままにしたことも、指揮役が理由に納得して承認した。
- 修正1周目の最後（px に戻し、上の1件を直した後）：covered-controls と extra を `--repeat-each=3`：402 passed・804 skipped。E2E 全体：878 passed・1000 skipped・0 failed。

## 残り

- `docs/DECISIONS.md` の同日の節の (1)〜(5) はオーナー確認待ち。
- 地図のピンはシートの下でもフォーカスできる（対象外。別の作業）。
- 文字を大きくした端末、安全域のある実機（iOS Safari・Android Chrome）は未確認。
- PR・本番への反映はまだ。

## 本番への反映（2026-12-12）

- PR #60 をマージ（CI 緑。E2E を含む）。`npm run build && npx wrangler deploy`、Version ID `83054a59-ee1a-4aeb-90c1-84fe5584c74a`。`npm run check:live`：OK 18・WARN 0・FAIL 0。
- 公開URLを 740×360 で `/?spot=noritake-garden` を開いて「詳細を見る」にすると、「スポット一覧を開く」「投稿」「保存済みの場所」「現在地から探す」に `data-sheet-covered` が付き、詳細を閉じると0件に戻り、一覧ボタンが `visible` に戻ることを確かめた。
