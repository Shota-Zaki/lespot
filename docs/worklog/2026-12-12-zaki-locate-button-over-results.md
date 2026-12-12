# 2026-12-12 一覧のシートを開いていても現在地ボタンを押せるようにする（ざき／Claude）

目的：スマホ幅（799px 以下）で一覧（`#results`）のシートを開いていると、右下の現在地ボタンがシートの下に隠れて押せず、見えないままフォーカスも当たっていた（NEXT_WORK.md 候補21）。詳細のシートにある持ち上げを一覧にも広げ、持ち上げる場所が無いときはボタンを隠す。PC 幅は変えない。

計画の「要確認」1〜4 は、オーナーの指示（自律的に進める）で既定の案にした：場所の無い half は隠す、full も隠す、合わせ込みは持ち上げたボタンを避けない（既知の制限として design.md に書いた）、「詳細を見る」の間などへは広げない。

## やったこと

- `src/app/App.tsx`：持ち上げの対象（`liftable`）に一覧（`renderedPanel === 'results'`）を足した。測り方（シートの `offsetHeight` + 12px、右上の列と 8px 以上離れるか）は変えていない。一覧を描いていて、測れたうえで場所が無いときだけ立つ `locateCovered` を足し、`WhooBottomDock` に渡す。測れない環境（`ResizeObserver` 無し、フレーム・ボタンが無い）、ほかのパネル、閉じた後は立たない。
- `src/components/dock/WhooBottomDock.tsx`・`.module.css`：`locateCovered` の prop を足し、現在地ボタンだけに `.locateCovered`（799px 以下の中だけ、`visibility: hidden`）を付ける。描かない・フォーカスできない・アクセシビリティツリーに出ない。位置情報の吹き出し（`role="status"`）と `.locateDock` には当てない。`disabled`・`aria-busy` は変えていない。
- 結果（390×844）：peek（170px）と half はシートの上端の 12px 上に持ち上がる。full は隠れる。390×664・320×740・390×600 の half と full は隠れる。知らせは今までの仕組みで、持ち上げたボタンの上に置かれる。
- `tests/e2e/chosen-spot-and-locate-button.spec.ts`：最後の「一覧のシートでは持ち上げない」の確かめを、「mobile・narrow の一覧ボタンで開く half では、位置を動かさずに隠す」に直した。
- `tests/e2e/locate-button-over-results.spec.ts`（新規、8件。画面の大きさを各テストで変えるので mobile の設定で1回だけ、PC は desktop だけ）：計画の完了条件1〜11 を確かめる。390×844 の half・peek の持ち上げと full の隠し、full → peek で戻る、× で元の位置。320×740・390×600 の peek の持ち上げと half・full の隠し、× で元の位置。390×664 の一覧ボタンの half で隠す。ほかの部品と重ならない、axe 0件、横のはみ出し無し、吹き出しが DOM に1つ残る。キーボード（peek では Tab で入りフォーカスの枠がシートに隠れない・Enter で現在地の取得、full では Tab で通らない）。現在地あり（34.95, 137.17）で持ち上げたボタンを押すと、一覧は peek のまま「現在地から近い順」になり、URL・ストレージに座標が無い。1280×800 では位置が動かない。
- `design.md`（Mobile の現在地ボタンの行）・`docs/DECISIONS.md`（2026-12-12 の節）・`NEXT_WORK.md`（候補21 の行だけ）を直した。
- `src/lib/initialView.ts` は変えていない（`git diff --stat origin/main -- src/lib/initialView.ts` は空）。

## 検証結果

- `npm ci`：成功。
- `npm run typecheck`：成功。`npm run lint`：成功。
- `npx prettier --check . '!.claude/**'`：成功。
- `npm test`：39ファイル・2036件 成功。
- `npm run build`：成功。
- `npm run check`：手元では format:check で FAIL（Git に入らない `.claude/` の計画ファイルが整形されていないため。CI では対象のファイルが無い）。中の各コマンドは上のとおり別々に実行して成功。
- E2E 全体（build の後、`E2E_CHROMIUM_PATH` に手元の chromium headless shell）：545件成功・367件スキップ・失敗0。
- 新しい spec を `--repeat-each=3`：24件成功・48件スキップ・失敗0。
- 390×844 の peek・half・full のスクリーンショットを撮って目で確かめた（peek・half はシートの上に持ち上がり、full ではボタンが描かれない）。

## 残り・気づいたこと

- 保存済み・投稿の下のシート（`.dockSheet`）と、詳細のシートの「詳細を見る」の間・場所の無いときは、今までどおりシートの下に隠れ、フォーカスできる（今回の対象外）。
- 背の低い画面（320×740・390×600）とスクリーンショットの 390×844 で、一覧を full にするとシートの上端（つまみ・×）が検索欄・右上の列の下に入り、押せない（以前から。この変更とは別）。E2E では Escape で閉じている。
- 地域の選択（検索条件）は位置情報の知らせを消す（`geo.cancel()`、以前から）ので、吹き出しの確かめは一覧ボタンで開いた状態で行った。
- PR・本番への反映はまだ。
- 既知の制限（レビューの SHOULD）：持ち上げた現在地ボタンにフォーカスがある状態で、回転や画面の高さの変化で「場所なし」になると、ボタンが隠れてフォーカスが body に落ちる。つまみの操作ではフォーカスがシートの中にあるので起きない。直すなら一覧の見出しへフォーカスを移す。
- 一覧を広げた直後の1フレームだけ、ボタンが前の位置のままシートの後ろに残る（画面には出ない。テストで確認）。詳細のシートの持ち上げも同じ仕組み。
- 一覧を full にすると、シートの上端（つまみ・×）が検索欄と右上の列の下に入り、右上の一覧ボタンが × に重なって押せない（以前から）。次に直す。

## レビュー・テストの結果

- レビュー：APPROVE（MUST なし）。テスト：PASS（完了条件1〜15）。E2E 全体 548 passed・373 skipped・0 failed。テスト役が `tests/e2e/locate-button-over-results-extra.spec.ts`（回転・行き来・詳細への切り替え）を足した。

## 本番への反映（2026-12-12）

- PR #52 をマージ（CI 緑）。`npm run build && npx wrangler deploy`、Version ID `7f0eccd3-b9e7-40d1-80e5-62a17c949b5e`。`npm run check:live`：OK 18・WARN 0・FAIL 0。
- 公開URLを 390×844 で開き、一覧ボタンで half を開くと、現在地ボタンの下端（258px）がシートの上端（270px）の12px上にあり、ボタンの中心を押せることを確かめた。
