# 2026-12-12 持ち上げた現在地ボタンがピンを覆わないようにする（ざき／Claude）

目的：スマホ幅（799px 以下）でシート（一覧、詳細の小さい表示、投稿の詳細）の上へ持ち上げた現在地ボタンが、その場所のピンを覆い、ピンを押すつもりで現在地の取得が動いていた（NEXT_WORK.md 候補13 の (a)）。ボタンの下にピンがある間はボタンを隠し、ピンを押せるようにする。PC 幅は変えない。

計画の「要確認」1・3・4 は既定の案で進めた（指揮役の指示）：隠す案（C）、対象はスポットと利用者の投稿のピンのアイコンの見た目の箱（押せる 44×44px の範囲ではない。現在地の青い丸・投稿の確認の目印は対象外）、キーボードのフォーカス（`:focus-visible`）がある間は隠さない。隠す案でよいかはオーナー確認待ち（`docs/DECISIONS.md` 2026-12-12 の節）。

## 実測（変更前）

`npm run build` の後、一時的な spec（消した）で、持ち上げたボタンの箱と重なるピンを測った。

- 390×664（mobile）の `/?spot=osm-bench-6344772940`：ボタン (276,298,58,68)、`shirakawa-science-museum-bench` のアイコン (263,295,34,40) が重なり、その中心の `elementFromPoint` は現在地ボタン。
- 320×740（narrow）の `/?spot=shimozono-park-bench-northwest`：ボタン (206,346,58,68)、`shimozono-park-bench-east` のアイコン (204,348,34,40) が重なり、その中心の `elementFromPoint` は現在地ボタン。計画の推定どおり。
- どちらも、選んだスポットのピンは覆われていない。

## やったこと

- `src/lib/boxOverlap.ts`（新規）：箱が重なるかの純粋関数 `boxesOverlap`（辺で接するだけは重ならない）。単体テスト `tests/boxOverlap.test.ts`（重なる・中に入る・辺で接する・離れる）。
- `src/app/App.tsx`：持ち上げている間（`appliedLocateLift !== null`）だけ、ボタンの箱と `#spot-map` の中のピンのアイコン（`[data-spot-id] svg`・`[data-submission-id] > span`）の箱を比べる `useLayoutEffect` と `locateOverPin` を足した。重なれば `WhooBottomDock` に `locateCovered` を渡す（今までの「一覧で場所が無い」と同じ `.locateCovered`）。持ち上げる位置（`locateLift`）は変えない。測り直すのは、持ち上げる高さの変化、地図の移動の終わり（`mapCenter`）、ピンの作り直し（`results`・`submissions`。ピンは地図の子の effect で作り直されるので、次の描画の前にも `requestAnimationFrame` で1回測る）、ボタンのフォーカスの出入り（`focusin`・`focusout`）。ボタンがフォーカスを持ち `:focus-visible` の間は隠さない。後片付けで rAF とイベントを外す。持ち上げていないときに残った値は、渡すときの `appliedLocateLift !== null` で外れる（持ち上げていない状態では隠さない）。`appliedLocateLift` の宣言を、この effect より前へ動かした（中身は同じ）。
- `src/components/dock/WhooBottomDock.tsx`・`.module.css`：`locateCovered` の説明コメントだけ直した。CSS の値は変えていない（`.locateButton.locateCovered` は `.locateLifted` の中でも効く）。
- `tests/e2e/locate-button-over-pin.spec.ts`（新規、6件。各テストは決まった幅だけで動き、ほかはスキップ）：報告の2例でピンが押せる・選んだピンも押せる・ボタンが隠れる（Tab で当たらない、ロールで見つからない、吹き出しは残る）。詳細のシート（mobile・narrow）と一覧の peek（mobile）で、マウスで地図をドラッグしてピンをボタンの中心へ動かすと隠れてピンが押せ、戻すとボタンが同じ位置（1px 以内）に戻って押せる。Tab でフォーカスしたボタンは、指のドラッグでピンが下に来ても隠れず、Shift+Tab で外すと隠れる。PC（desktop）では2例とも、ボタンが見えていて位置が動かない。
- `design.md`：Known limits の「the lifted button covers a pin…」を、新しい動き（ピンが下にある間は隠す、地図を動かすか「現在地から探す」を使う、キーボードのフォーカス中は隠さない）に置き換えた。
- `docs/DECISIONS.md`：2026-12-12 の節を1つ足し（案 C を既定で採ったこと、別案を採らない理由、オーナー確認待ち）、一覧の節の既知の制限の文に「次の節で変更」と足した。
- `NEXT_WORK.md`：候補13 の (a) の行だけ。
- `src/lib/initialView.ts`・`src/components/map/MapView.tsx` は変えていない（`git diff -- src/lib/initialView.ts src/components/map/MapView.tsx` は空）。既存の E2E も変えていない。

## 検証結果

- RED（変更前のコード、build 済み）：新しい spec で、2例（完了条件1・2）は「ピンの中心でいちばん上が現在地ボタン」で失敗。一覧の peek のドラッグは「ボタンが隠れない」で失敗。
- `npm ci`：成功。
- `npm run typecheck`：成功。`npm run lint`：成功。
- `npx prettier --check . '!.claude/**'`：成功。
- `npm test`：40ファイル・2040件 成功。
- `npm run build`：成功。
- `npm run check`：手元では format:check で FAIL（Git に入らない `.claude/` の計画ファイルなど 24件が整形されていないため。CI では対象のファイルが無い）。中の各コマンドは上のとおり別々に実行して成功。
- 新しい spec を `--repeat-each=3`：24件成功・30件スキップ・失敗0。
- E2E 全体（build の後、`E2E_CHROMIUM_PATH` に手元の chromium headless shell）：590件成功・451件スキップ・失敗0。既存の E2E（`expectLifted` を含む）で、持ち上げた位置にたまたまピンがあって落ちたものは無い。

## 残り・気づいたこと

- オーナー確認待ち：隠す案でよいか（別案：別の場所へ逃がす、選んだときの移動に padding）。
- 完了条件7（見えている間はどのピンもボタンに重ならない）は、新しい spec の各段階で確かめた。既存 E2E の `expectLifted` の後には足していない（既存のテストは変えていない）。
- 地図を動かしている途中（`moveend` の前）は測らない。ドラッグ中にピンがボタンの下を通っても、その間はボタンのまま。慣性で動いている間も同じ。
- タップで付いたフォーカス（`:focus-visible` でない）の間にピンが下に来ると隠れ、フォーカスは body に落ちる（計画どおり）。
- 手での確認（実機・ブラウザで覆われていたピンを押して詳細が変わること）は NOT_RUN（E2E の `elementFromPoint` で代わりに確かめた）。
- E2E を書くときの注意：画面の外でマウスを離すと地図にドラッグの終わりが届かない。Tab で地図のピンを順に通ると地図の入れ物が動くことがあるので、フォーカスのテストは直前の「保存済みの場所」から Tab で入る。
- 候補13 の (b) 320×568 で持ち上がらない件、(c)「投稿の続きを書く」との重なりは今回扱っていない。
- 地図の外の理由でピンが作り直されたとき（投稿を読み込み終えたときなど）の測り直しは、`results`・`submissions` の変化での1回と rAF の1回だけ。地図の子の effect（ピンの作り直し）と rAF の順番の保証は無いので、実機で確かめる。
- 新しい spec の `emptyMapPoint` は、ドラッグの終点が画面の中にあるかは確かめるが、地図の上にあるか（シートや部品の上でないか）は確かめていない。
- PR・本番への反映はまだ。

## レビュー・テストの結果と手直し（1周目）

- テスト役：FAIL 1件（SHOULD）。投稿のピンの判定が中の 12×12 の点（`[data-submission-id] > span`）で、ピンの本体（30×30）の縁だけがボタンにかかってもボタンが隠れなかった。レビュー役：MUST なし。
- 直したこと：
  - `src/app/App.tsx`：投稿のピンは、見えている本体（`[data-submission-id]` のボタン自身、30×30）の箱で判定するようにした。スポットは今までどおり svg（34×40）。
  - `src/app/App.tsx`（NIT）：PC の幅（`matchMedia('(max-width: 799px)')` に合わない）では測らず、隠さない。幅が変わったら（`change`）測り直す。
  - `tests/e2e/locate-button-over-pin.spec.ts` の `pinsUnderButton` と、テスト役が足した `tests/e2e/locate-button-over-pin-extra.spec.ts` の `snapshot` のセレクタを同じ判定にそろえた。
  - `tests/e2e/locate-button-over-pin-extra.spec.ts` の「user post pins: the visible 30×30 pin body …」：マウスを離した直後に1回だけ状態を読んでいて、地図の移動の終わり（moveend）の後の描画より先に読むため、直した後も毎回落ちた（50ms 待てば通ることを確かめた）。結果の確かめ（見えていない・ピンが上）を `expect.poll` で待つ形にした。期待する値は変えていない。
  - `NEXT_WORK.md` の「オーナー待ち」に、隠す案の1行と、読み上げソフトなどで押した後に隠れるとフォーカスが body に落ちる件を足した。
  - `design.md` の地図のスタイルの行（「Remove parking and bus stops (bus terminals stay).」）を、`docs/DECISIONS.md` 2026-12-06 の追加決定（`class: bus` のバスターミナルも消す）に合わせて直した。オーナーの了承（2026-12-12）を得て、ついでに直した。
- 手直し後の検証：typecheck・lint・`npx prettier --check . '!.claude/**'`・`npm test`（40ファイル・2040件）・`npm run build` 成功。2つの spec を `--repeat-each=3`：72件成功・63件スキップ・失敗0。E2E 全体：606件成功・462件スキップ・失敗0。
- 2つの spec を何度も並べて流すと（`--repeat-each=5` などで負荷が高いとき）、extra の spec でまれに失敗した（それぞれ約120件に1件）。テストは緩めていない。
  - 「dragging the map again and again…」：ピンはボタンの下にあるのに、ボタンが見えたまま。一時的な計測では、そのドラッグの後に地図の `moveend` が1回も来ていなかった（測り直しは最後の `moveend` の後に正しく「重なりなし」）。マウスで動かしたドラッグが地図の中で終わっていないと見ている。計画のリスク5（移動の終わりでだけ測る）の範囲。
  - 「results half on a 390×844 screen…」：`pickPin` で動かせるピンが見つからない（`動かすピン` が null）。ピンの位置を読むのが、地図の合わせ込みより先になったと見ている。この変更とは関係しない前提の部分で落ちている。

## 本番への反映（2026-12-12）

- PR #56 をマージ（CI 緑。E2E を含む）。`npm run build && npx wrangler deploy`、Version ID `4fba42ff-3b93-4bb3-8406-4c189401945b`。`npm run check:live`：OK 18・WARN 0・FAIL 0。
- 公開URLを 390×664 で `/?spot=osm-bench-6344772940` を開き、持ち上げた現在地ボタン（276,298,58,68）の下にある `shirakawa-science-museum-bench` のピンの中心の `elementFromPoint` がそのピンを返し、ボタンは `visibility: hidden` であることを確かめた。
