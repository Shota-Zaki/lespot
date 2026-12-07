# 2026-12-07 ざき：仮ボタン・近日公開の案内・LINE の案内・押した回数の計測を消す

オーナーの決定（2026-12-07：「仮ボタンは全部消していい」「プライバシーポリシーも直していい」）による削除です。本物の機能の動き・API・データ・依存は変えていません。代わりのボタンや文は足していません。commit・push・PR・本番への反映は、この記録の時点ではしていません。台帳（`TASKS.md`）に番号は無く、`NEXT_WORK.md` 先頭の節の「オーナー待ち・番号なし：検索画面の仮ボタンを残すか」への回答にあたります。決定の内容は `docs/DECISIONS.md` の「2026-12-07 仮ボタンをすべて消す」。

## やったこと

画面から消したもの：

- 検索パネル（領域「全画面検索」。スマホ縦の全画面と、PC の検索欄の下のパネル）：先頭のボタンの行（保存済みスポット／お気に入り／マイリスト）とその下の区切り、履歴が0件のときの「i」ボタン（検索履歴について）、「ログインしてスポットを保存」の行。パネルは「検索履歴」または「検索候補」の見出しから始まる。
- スポットの詳細：「みんなの滞在しやすさ評価／★★★★★ 5段階評価（準備中）／評価する」のカードと、末尾の「次回もすぐ開くなら → LINEで常備」。口コミを包む枠（上の余白と区切り線）は残し、クラス名を `fakeDoorSection` から `reviewBlock` に変えた（中身の CSS は同じ）。
- スポットの peek：「次回もすぐ開くなら → LINEで常備」。peek は1行ぶん低くなる。
- 情報パネル：LINE 公式アカウントのカード、「近日公開機能の需要計測（テスト集計）」（回数の一覧と「集計をリセット」）。見出し（h3）は「使い方（3ステップ）」「スマホのホーム画面に追加する手順」「このアプリについて」の3つ。
- 近日公開の案内のシート（どこからも開かれなくなった）。
- 管理画面：「フェイクドア需要計測ログ（この端末のクリック集計）」の節。上部の帯の文は「LeSpot 管理（30スポット登録対応）」（「・需要計測」だけを外した）。

コードから消したもの：

- `App.tsx`：`FakeDoorModalState`、state `fakeDoorModal`・`telemetry`、`openFakeDoor`・`closeFakeDoor`・`handleLineAction`・`fakeDoorFallback`、`handleDockTab` の先頭の `closeFakeDoor()`、`<FakeDoorSheet>`、`telemetry`・`FakeDoorSheet`・`LINE_OFFICIAL_URL` の import、`SearchControls`・`SpotCard` へ渡していた `onOpenFakeDoor`・`onLineAction`。情報パネルのコメントの番号を 1〜3 に詰めた。
- `SearchControls.tsx`・`SpotCard.tsx`：props `onOpenFakeDoor`（と `onLineAction`）、`TelemetryEventId` の import。
- `src/lib/config.ts`：`LINE_OFFICIAL_URL`。
- `src/admin/Admin.tsx`：state `telemetry`、`telemetry` の import。
- CSS：`App.module.css` の `.peekLineBar`・`.peekLineBtn`・`.lineCard`・`.lineCardBadge`・`.infoCardText`・`.lineCtaButton`・`.telemetryDetails`・`.telemetryList`・`.telemetryReset`、`SearchControls.module.css` の `.mobileSavedRow`・`.mobileSavedItem`・`.mobileSavedIcon`・`.mobileSavedIconAccent`・`.mobileSavedText`・`.mobileSectionDivider`・`.mobileHistoryInfo`、`SpotCard.module.css` の `.fakeDoorCard`・`.fakeDoorHeader`・`.fakeDoorTitle`・`.starsRow`・`.stars`・`.starsSub`・`.fakeDoorSub`・`.fakeDoorBtnGroup`・`.fakeDoorBtn`・`.fakeDoorBtnSecondary`・`.lineInlineBanner`・`.lineInlineBtn`、`Admin.module.css` の `.telemetryCount`。
- 残したもの：`SearchControls.module.css` の `.mobileLoginPrompt`（「『○○』で検索」のボタンが使う）、`Admin.module.css` の `.telemetrySection`・`.telemetryGrid`・`.telemetryCard`・`.telemetryLabel`・`.telemetryMeta`（口コミ・投稿の管理が使う。名前の付け替えは今回しない）。

端末に残っている値：以前の版が保存した `lespot.telemetry.v1`（押した回数・最後に押した日時・押した対象の名前）は、読み書きをやめただけで、消すためのコードは入れていません（オーナーの決定）。ブラウザのサイトデータを消すと消えます。

プライバシーポリシー（`public/privacy.html`。計画への追加、オーナー承認済み）：

- 4章「端末の中に保存する情報」の一覧の「検索の履歴、準備中の機能を押した回数」を「検索の履歴」にした。
- 同じ章に1段落を足した：「以前の版では、準備中の機能を押した回数も端末の中に保存していました。いまは保存していませんが、以前の版が保存した記録（押した回数、最後に押した日時、押した対象の名前）が端末に残っている場合があります。ブラウザの設定からサイトのデータを消すと削除できます。」
- 最終更新を 2026年12月7日（案）にした。ほかの章と `public/terms.html` は変えていない。

## 削除したファイルと理由（PR の本文に書き、`allow-removal` ラベルを付ける）

| ファイル                                         | 理由                                                                                                                                                           |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/components/sheets/FakeDoorSheet.tsx`        | 近日公開の案内のシート。開くボタン（仮ボタン）をすべて消したので、どこからも使われない（オーナー決定 2026-12-07）                                              |
| `src/components/sheets/FakeDoorSheet.module.css` | 上のシートだけが使う CSS                                                                                                                                       |
| `src/lib/telemetry.ts`                           | 仮ボタンと LINE のボタンを押した回数を端末の localStorage に数える処理。数える対象と、回数を出す画面（情報パネル・管理画面）を消したので、どこからも使われない |

テストのファイルは削除していません。`data/` は変えていません。

変更ファイルは23個（削除3、変更19、新規1）で、目安の20を超えます。目的は1つ（仮ボタンの削除）で、コードとテストを分けると CI が通らず、文書を分けると記録の無い PR になるため、1つの PR にまとめます（オーナー了承済み）。計画の21個から増えた2個は、`public/privacy.html`（計画への追加）と `docs/worklog/2026-12-07-zaki-ui-copy-facts.md`（PR #27 の本番反映の記録の追記）です。

| 種類 | ファイル                                                                                                                                                                                                                                                                                              |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 削除 | `src/components/sheets/FakeDoorSheet.tsx`、`src/components/sheets/FakeDoorSheet.module.css`、`src/lib/telemetry.ts`                                                                                                                                                                                   |
| 変更 | `src/app/App.tsx`、`src/app/App.module.css`、`src/components/search/SearchControls.tsx`、`src/components/search/SearchControls.module.css`、`src/components/spots/SpotCard.tsx`、`src/components/spots/SpotCard.module.css`、`src/lib/config.ts`、`src/admin/Admin.tsx`、`src/admin/Admin.module.css` |
| 変更 | `tests/app.test.tsx`、`tests/ui-copy.test.tsx`、`tests/e2e/ui-copy.spec.ts`、`tests/e2e/keyboard-sheets.spec.ts`                                                                                                                                                                                      |
| 変更 | `public/privacy.html`、`docs/DECISIONS.md`、`docs/REQUIREMENTS.md`、`TASKS.md`、`NEXT_WORK.md`、`docs/worklog/2026-12-07-zaki-ui-copy-facts.md`                                                                                                                                                       |
| 新規 | `docs/worklog/2026-12-07-zaki-remove-fake-doors.md`（この記録）                                                                                                                                                                                                                                       |

## 変えた既存テスト

「ある」ことの確認を「無い」ことの確認に反転しました（確認そのものは消していません）。消したテストは2件です。

| ID  | テスト                                                                                                     | 変更                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | `tests/app.test.tsx`「renders whoo-style bottom dock, spot detail photo gallery, and the usage guide」     | 名前から fake doors・telemetry・LINE を外した。詳細に「評価する」ボタンと「近日公開」の文が無い、情報パネルに LINE のボタンが無い、に変えた。ドック・投稿のシート・写真の枠・席の詳細・「使い方（3ステップ）」の確認はそのまま                                                                                                                                                                                   |
| T2  | 同「opens full-screen search view on mobile portrait focus …」                                             | 「保存済みスポット」「ログインしてスポットを保存」が無い、に変えた                                                                                                                                                                                                                                                                                                                                               |
| T3  | 同「shows search history on PC search focus …」                                                            | 「保存済みスポット」が無い、に変えた                                                                                                                                                                                                                                                                                                                                                                             |
| T4  | 同「supports extended 30-spot fields in Admin, without a demand-count section」                            | 名前から telemetry を外した。ログイン前・ログイン後（登録の後）の両方で、「需要計測」を含む見出しと「計測カウントをリセット」が無い、に変えた                                                                                                                                                                                                                                                                    |
| T5  | 同「ignores telemetry entries of removed features left in localStorage」                                   | 削除（対象の `loadTelemetryStore` が無くなった）。import も外した                                                                                                                                                                                                                                                                                                                                                |
| T6  | `tests/ui-copy.test.tsx`「has no provisional buttons, LINE card or demand telemetry (removed 2026-12-07)」 | 情報パネル：h3 が3つだけ、「LINE」「おすすめ再訪導線」「友だち追加」「需要計測」「近日公開」「集計をリセット」の語と `<details>` が無い、リンク3つがある。peek：「LINE」を含むボタンが無く、「詳細を見る」「保存」「共有」「一覧で詳細を見る」がある。詳細：「滞在しやすさ評価」「5段階評価」「評価する」「LINE」が無く、「口コミを見る」「出典・確認日」がある。操作の後 `lespot.telemetry.v1` が作られていない |
| T7  | 同「has no provisional buttons on the search screen (removed 2026-12-07)」                                 | 検索パネルに仮ボタンの語（8語）と「検索履歴について」のボタンが無い。パネルの最初の要素が「検索履歴」の見出しで、履歴0件でスポットの行が出る。`lespot.telemetry.v1` が作られていない                                                                                                                                                                                                                             |
| T8  | `tests/e2e/ui-copy.spec.ts`「information panel: …」                                                        | 末尾を、LINE のボタン・「集計をリセット」・`<details>`・語（LINE／需要計測／近日公開／友だち追加）が無い、h3 が3つ、リンク3つが見える、に変えた。前後の axe・横はみ出しの確認はそのまま                                                                                                                                                                                                                          |
| T9  | `tests/e2e/keyboard-sheets.spec.ts`「a toast shown while a sheet is open can be read and closed」          | 知らせの出し方を本物の機能に替えた：ログイン中（セッションの応答を差し替え）に保存済みの一覧を開き、「保存をやめる」の API（`PUT /api/favorites`）を 500 で失敗させて知らせを出す。知らせが inert でないこと、Tab がシートから出ないこと、知らせを閉じてもシートが残ること、Escape で閉じて inert が残らないことは、前と同じ確認。3幅で成功                                                                      |
| T10 | 同「the "マイリスト" notice returns the focus to the saved places button」                                 | 削除（近日公開の案内と、その戻り先の処理 `fakeDoorFallback` が無くなった）。開いた元が消えたときの戻り先は、`tests/useModalSheet.test.tsx` の `returns the focus to the fallback when the opener is gone` と、保存済み・投稿のシートの既存のテストが見ている                                                                                                                                                     |

ほかの既存テストの期待値は変えていません。

## 検証結果（2026-12-07、Windows・Git Bash）

`public/privacy.html` と文書を直した後に、すべて流し直した結果です。1つずつ順に実行しました。

| コマンド                                                              | 結果                                                                                                      |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`                                                   | PASS                                                                                                      |
| `npm run lint`                                                        | PASS                                                                                                      |
| `npx prettier --check . '!.claude/**'`                                | PASS                                                                                                      |
| `npm test`                                                            | PASS（26ファイル・329件。前回の326件から、T5 の1件が減り、テスト役が `ui-copy.test.tsx` に4件足した）     |
| `npm run build`                                                       | PASS（チャンクの大きさの警告は以前からのもの）                                                            |
| `E2E_CHROMIUM_PATH=… npx playwright test --trace off --reporter=line` | PASS（183件のうち 182件成功・1件 skip・失敗0件。desktop・390px・320px。テスト役が2回実行して2回とも同じ） |

- E2E の件数：前回は177件（174件成功・3件 skip）。T10 を消したので、desktop の成功1件と、390px・320px の skip 2件が減った。残る skip 1件は以前からのもの。そのあとテスト役が `ui-copy.spec.ts` に3テスト×3幅＝9件（検索パネル2つ、peek→保存→詳細）を足して、174件→183件になった。
- `pin-overlap.spec.ts`（peek が1行ぶん低くなる影響を見るため注意した）：3幅とも成功。期待値は変えていない。

語の検索（`src/`。grep）：

- `FakeDoor|fakeDoor|fake_door|fake-door|TELEMETRY|LINE_OFFICIAL|LineAction|lineCard|lineCta|lineInline|peekLine|mobileSaved|mobileSectionDivider|mobileHistoryInfo|infoCardText|starsRow|starsSub`：0件。
- `[Tt]elemetry`：`src/admin/` の共用クラス名（`telemetrySection`・`telemetryGrid`・`telemetryCard`・`telemetryLabel`・`telemetryMeta`）だけ。
- 「近日公開」「近日連携」「PROTOTYPE」「完全版」「需要計測」「フェイクドア」「LINE公式」「LINEで常備」「友だち追加」「再訪導線」「滞在しやすさ」「5段階評価」「評価する」「マイリスト」「よく行く」「ログインして保存」「ログインして作成」「ログインしてスポットを保存」「場所を設定」「集計をリセット」「計測カウント」「lespot.telemetry」：0件。
- 「準備中」：画面の文は3つだけ（`AccountSheet`・`SubmitSheet` の「ログインは準備中です。…」、`ReviewSection` の「口コミは準備中です。」）。ほかに `authClient.ts`・`userApi.ts` のコメントに2件（画面には出ない）。
- `tests/`：`FakeDoor`・`loadTelemetryStore`・`LINE_OFFICIAL`・「LINEで常備」・「近日公開予定」は0件（「無いこと」の確認に使う語は残る）。

### NOT_RUN

- `npm ci`（指示により実行していない。依存は変えていない）。
- `npm run check`（未追跡の `.claude/` の整形で `format:check` が止まるため、上のとおり段ごとに実行した）。
- `npm run pr:guard -- origin/main HEAD --branch suzaki`（commit の後に行う。削除3件を挙げて失敗し、`--allow-removal` を付けると成功するはず）。
- 実機（iOS Safari・Android Chrome）での表示（I-11）。
- 本番への反映と、公開URLでの確認（マージ後）。

## 残り

- テスト役の検証：PASS（完了条件14件のうち、commit 後に行う13と10の一部だけ NOT_RUN）。検索パネル・peek の E2E（消した語が無い・axe 違反0件・横はみ出しなし）と、先に `lespot.telemetry.v1` に値を入れても読まない・変えない・消さないことの単体を足した。390px・320px・1280px の画面も目で確かめ、崩れなし。履歴0件のときは「履歴を消去」ボタンが無いぶん、見出しの行が少し低い（崩れではない）。
- レビュー：APPROVE（MUST なし）。指摘を受けて、ポリシー4章の段落に、残りうる記録の中身（押した回数、最後に押した日時、押した対象の名前）を書いた。`NEXT_WORK.md` の「PR #27 まで」と候補7、PR #27 の反映記録の追記は、ついでの記録として PR の本文に書く。
- commit の後に `npm run pr:guard`。PR の本文に「削除したファイルと理由」の表と、ファイル数が20を超える理由を書き、`allow-removal` ラベルを付ける。
- マージ後の本番への反映（D1 のマイグレーションなし。`npm run build && npx wrangler deploy` → `npm run check:live` → 公開URLで検索パネル・peek・詳細・情報パネル・`/admin.html`・`/privacy.html` を確かめる）。結果をこの記録に追記する。
- 気づいた点（今回は直していない）：
  - `Admin.module.css` の `.telemetrySection` などは、口コミ・投稿の管理が使い回している名前で、需要計測が無くなったので名前と中身が合わない。
  - 管理画面の帯の「30スポット登録」は、いまの件数（25件）・上限と合っているか未確認。
  - `SearchControls.module.css` の `.mobileLoginPrompt` は、いまは「『○○』で検索」のボタンだけが使う（名前と中身が合わない）。
  - 検索パネルから保存済みの一覧へ行く入口は無い（もともと仮ボタンで、行けていなかった）。入口は下のドックだけ。
  - 管理画面の入力欄の名前「確認済み設備テキスト」は、利用者向けの表示（設備（出典の記載））と合っていない（`NEXT_WORK.md` の候補7に足した）。
  - `AI_WORK_STATE.md` は今回変えていない（計画の変更対象に無いため）。

## オーナー待ち

- LINE 公式アカウントを作って案内を出すか（出すなら URL が決まってから本物のリンクとして作る。今回消したコードは戻さない）。
- 検索パネルに、保存済みの一覧への入口を足すか。
- 写真が無いスポットで枠（2枚の空のスライド）を出すか（変わらず）。
- 規約・ポリシーの文面の確定と運営窓口の記載（I-29。4章の今回の変更は承認済み）。

## 本番への反映（2026-12-07）

- PR #28 を main へマージ（CI は `npm run check` と「削除・巻き戻し・ブランチの確認」の両方が成功。`allow-removal` ラベルあり）。
- `npm run build && npx wrangler deploy` で反映（D1 のマイグレーションなし）。Version ID：`80bf16ae-f6cc-4a42-a4a7-79961f435edd`。
- `npm run check:live`：OK 18件・WARN 0件・FAIL 0件。
- 公開URLで確認：情報パネルの見出しは「使い方（3ステップ）」「スマホのホーム画面に追加する手順」「このアプリについて」の3つだけで、「LINE」「近日公開」「需要計測」の文なし。操作後に `lespot.telemetry.v1` は作られない。`/privacy.html` は最終更新 2026年12月7日（案）で、4章に新しい段落あり。
- NOT_RUN：公開URLでの検索パネル・peek・詳細・`/admin.html` の目視（ローカルの E2E と目視で確認済み）、実機（I-11）。
