# 2026-12-06 ざき：個別スポットを共有できるURL（I-22）

## やったこと

`https://lespot.zakkolab.com/?spot=<スポットID>` を開くと、そのスポットの詳細が直接開くようにした。詳細の開閉をURLへ反映し、詳細パネルに「共有」ボタンを足した。URLをクエリにしたのは、`/` が静的ファイルとして返り、Worker の回数と D1 を使わないため。

オーナーが承認した既定の案：履歴は増やさない（`history.replaceState`）、利用者の投稿は対象外、「共有」は詳細パネルの「保存」の隣の文字のボタン（一覧のカードには置かない）、無いときの文は「共有されたスポットが見つかりませんでした」。

- `src/lib/spotLink.ts`（新規）：純粋関数。`readSpotParam`（クエリから `spot` を読み、「無い」「不正」「IDの形に合う」を区別する。不正のときは値を返さない。複数あれば最初の1つ）、`withSpotParam`（今のURLの `spot` だけを入れ替える・外す。ほかのクエリは文字列のまま、ハッシュも変えない）、`buildShareUrl`（origin と `/?spot=<id>` だけ）。
- `src/lib/validation.ts`：スポットIDの正規表現を `SPOT_ID_PATTERN` として export し、スキーマと `spotLink.ts` で同じものを使う（形は変えていない）。
- `src/app/App.tsx`
  - 起動時のURLの `spot` を state に持ち、スポットの読み込みが ready になったときに1回だけ処理する。あれば起点をそのスポットへ移し、カメラを動かし、詳細（peek）を開く。検索語と絞り込みは変えない。無い・形が不正なら開かず、トーストで知らせる（URLの値は描かない）。読み込み中・失敗の間は何もしないので、「再試行」で ready になったときに同じ処理になる。
  - URLへの反映：実際に描いている詳細パネルのスポットを `replaceState` で `spot` に書き、閉じたら外す。読み込みが終わるまでは触らない。利用者の投稿・一覧・情報パネルでは付けない。
  - `popstate` でURLを読み直す。`spot` があれば開き、無ければ詳細を閉じる。URLの `spot` がいま描いているスポットと同じなら何もしない（「地図へスキップ」のようなページ内リンクでも `popstate` が届くため）。いまの絞り込みで結果に入らないスポットは開かず、`spot` を外す。
  - 現在地との両立：共有URLから開いた詳細を出している間（`linkedId`）は、現在地が取れても現在地の印と徒歩の目安だけを更新し、起点・カメラ・選択は変えない。ほかのスポットを開く・閉じる・一覧へ移ると、ふだんの動きへ戻る。現在地ボタンを押したときは現在地を優先する。ピン・一覧・検索候補・保存済みから開いたときの動きは変えていない。
  - 現在地のコールバックは、いまの状態を `useLayoutEffect` で書く ref から読む。コールバックに閉じ込めた値だと、詳細を開いた直後に届いた現在地が古い値を見て詳細を閉じることがあった（単体テストで時々失敗して見つけた）。
  - 「共有」ボタン：`navigator.share` があればスポット名とURLで呼ぶ（やめたときは何も出さない。ほかの失敗はコピーを試す）。無ければ `navigator.clipboard.writeText` で「リンクをコピーしました」。どちらも使えなければ「リンクをコピーできませんでした。アドレスバーのURLを共有してください」。共有シートを開いている間の二度押し（`InvalidStateError`）は、やめたときと同じく何も出さない。
- `tests/setup.ts`：各テストの後にURLを `/` へ戻す（詳細を開くと `?spot=` が付き、同じファイルの次のテストへ持ち越すため）。既存テストの期待値は変えていない。
- テスト（新規）：`tests/spotLink.test.ts`、`tests/spot-link-ui.test.tsx`、`tests/e2e/spot-link.spec.ts`。
- `tests/e2e/search.spec.ts`：既存の「keyboard, location denial, empty and retry」で、Tab の前にスキップリンクが出るのを待つ1行を足した（下の「既存 E2E のぶれの調査」。期待値は変えていない）。
- 文書：`design.md`（Place experience に2行）、`docs/TEST_PLAN.md`、`TASKS.md`（I-22 の節だけ）。

変えていないもの：`worker/`・`migrations/`・`wrangler.jsonc`・`public/_headers`・`package.json`・`package-lock.json`・`data/`・`src/app/App.module.css`（「共有」は既存の `.placeActions button` の見た目で、320px でも横にはみ出さない）。D1 マイグレーションなし。ファイルの削除なし。

### 計画から外れた点

- `src/lib/validation.ts` と `tests/setup.ts` は計画の変更対象の表に無い。前者はIDの形を1か所で持つため、後者は既存テストを変えずに通すため。
- `popstate` で無い・不正なIDになったときも、起動時と同じく知らせて `spot` を外す。

### レビュー指摘への対応（2026-12-06）

- M1：詳細を開いたまま「地図へスキップ」を押すと `popstate` が届き、同じスポットを開き直していた（展開が peek へ戻る、起点とカメラがスポットへ動く、共有URLで開いた扱いになり現在地の追従が止まる）。`popstate` の処理の先頭で、URLの `spot` がいま描いているスポットと同じなら何もしないようにした。
- S1：絞り込み中に `popstate` で開こうとしたスポットが結果に入らないとき、選択と共有URLの印だけが残り、現在地が届いても起点が動かなかった。開く前に、いまの絞り込みで描けるかを確かめ、描けなければ開かずに（出ている詳細は今までどおり閉じる）`spot` を外すようにした。絞り込みは変えず、知らせも出さない。
- NIT：共有シートの二度押し（`InvalidStateError`）でシートの裏にコピーの知らせが出るのを止めた。E2E の固定待ち（`waitForTimeout(1500)`）を、現在地の更新が画面へ届いたことを見てから確かめる形に変えた（ブラウザの位置情報はそのまま使う）。
- テストの追加：`tests/spot-link-ui.test.tsx` に5件（ページ内リンクの `popstate` で展開・起点・現在地の追従が変わらない2件、絞り込み中の `popstate` 2件、二度押し1件）。`tests/e2e/spot-link.spec.ts` に2件（スキップリンクを Enter で押しても展開・URLの `spot`・件数がそのまま／ブラウザの「戻る」「進む」で履歴の間を移るとURLのとおりに開閉する。どちらも実ブラウザの `popstate` を通る）。
- テスト役の追加（指摘対応の後の再検証）：`tests/spot-link-ui.test.tsx` に7件（ページ内リンクの後もピンから開いた詳細は現在地で起点が動く／ページ内リンクの後の ×・切り替え・戻る進む／ページ内リンクの後も共有URLの詳細は現在地の更新で閉じない／絞り込みを外した後は同じスポットを開ける／絞り込みを外した後は戻る・進むで開ける／絞り込みで結果に無いスポットへ戻る・進むをしても一覧は開いたまま／共有シートを開いている間の二度押しと、ほかの失敗の後のコピー）。`tests/e2e/spot-link.spec.ts` に4件（スキップリンクの後の ×・切り替え／絞り込みで結果に無いスポットは「戻る」で開かず、絞り込みを外すと開ける／スキップリンクの後も展開した共有URLの詳細が現在地の更新で閉じない／共有シートを開いている間の二度押し）。

### 既存 E2E のぶれの調査（2026-12-06〜07）

テスト役の再検証で、E2E 全件を6回流したうち1回、既存の `[desktop] tests/e2e/search.spec.ts:46`（keyboard, location denial, empty and retry）が `toBeFocused()` で失敗した（`page.goto('/')` の直後に Tab を1回押し、「地図へスキップ」にフォーカスがあることを確かめる箇所）。プロダクトコードとテストは変えていない。

- 仕組み：`page.goto` は `load` までしか待たない。React の最初の描画は `load` の後に走るので、`load` の時点ではスキップリンクがまだ無い。Tab がその前に届くと、フォーカスできる要素が無く `body` のままになり、後から出たリンクにはフォーカスが移らない。テストは1回しか Tab を押さないので、5秒待っても変わらない。
- 確かめ方：起動時の `load`・`keydown`・`focusin`・`history.replaceState`・`pushState`・`focus()` を記録する調査用のスクリプト（リポジトリには入れていない）で、`/` を開いてすぐ Tab を押すことを繰り返した。変更前（`4f95511` を `git worktree` で別フォルダに出してビルド）と変更後で同じ条件。
  - `load` の時点でスキップリンクが無い：変更前 900回中900回、変更後 900回中900回
  - Tab の後にリンクへフォーカスが無い：変更前 900回中2回（12並列300回で1回、24並列600回で1回。2回とも Tab の時点でリンクが無く、`load` の1〜3ミリ秒後に Tab が届いていた）、変更後 900回中0回
  - `spot` の無いURLでの `replaceState`・`pushState`・`focus()` の呼び出し：変更前・変更後とも0回
- コードの確認：`spot` の無いURLでは、起動時の処理は何もせず（`applySpotLink` は `kind: 'none'` で戻る）、URLへの反映は今のURLと同じなので `replaceState` を呼ばない。`popstate` の処理は登録するだけで、フォーカスを動かす処理は足していない。
- E2E 全件の比較（順番に実行、同時には流していない）：変更前のビルド（全105件）8回中、失敗0回。変更後（全165件）は実装役が8回流して失敗0回、テスト役の6回と合わせて14回中1回。
- 結論：変更前のビルドでも起きる、既存テストの待ち方による競合。今回の変更は起動直後のフォーカス・URLに触れていない。全件実行での頻度が上がったかどうかは、この回数では判断できない（今回 E2E が60件増えて同時に動くテストが増えた分、Tab が遅れる機会は増えうる）。
- 対応（2026-12-07、今回の PR で1行の待ちを入れた）：`tests/e2e/search.spec.ts` の `page.goto('/')` と Tab の間に、スキップリンクが画面に付いたことを待つ `await expect(page.getByRole('link', { name: '地図へスキップ' })).toBeAttached();` を足した。今回 E2E が60件増えて同時に動くテストが増えるため、同じ PR で直すことにした。ほかの行と期待値は変えていない。
- 同じ競合の検索：`tests/e2e/` の全 spec で、`goto`・`reload`・`goBack`・`goForward` の直後に要素を待たずにキーやマウスを操作している箇所は、この1か所だけだった。ほかのキー操作は、対象の要素への `focus()`・`click()`・`fill()`（要素が出るまで待つ）の後にある。

## 検証

- `npm ci`：NOT_RUN（依存は変えていない。同じフォルダで別の開発サーバーが動いていて、`node_modules` を作り直すと壊すおそれがあるため）
- `npm run check`：FAIL（`format:check` で、未追跡の `.claude/launch.json` と `.claude/plans/20261206-spot-share-url.md` が整形の指摘になる。どちらも今回の変更ではなく、commit に入らない。触らない指示なので直していない）
  - 個別に実行した結果：`npm run typecheck` 成功、`npm run lint` 成功、上の2つを除いた `prettier --check .` 成功、`npm test` 成功（25ファイル 309件。追加は 2ファイル 47件：`spotLink.test.ts` 10件、`spot-link-ui.test.tsx` 37件）、`npm run build` 成功
- E2E（ローカルの Chromium headless shell、`E2E_CHROMIUM_PATH` 指定、`npx playwright test --trace off --reporter=line`）：全165件（うち3件は既存のスキップ）。追加は `spot-link.spec.ts` の20件×3プロジェクト＝60件。テスト役の追加の後、全件を14回実行（テスト役6回、実装役8回）。13回は162件成功・3件スキップ。1回（テスト役の2回目）は161件成功・3件スキップ・1件失敗で、失敗は既存の `[desktop] tests/e2e/search.spec.ts:46`（上の「既存 E2E のぶれの調査」）。`spot-link.spec.ts` の失敗は14回とも無い。これより前のレビュー時に1回だけ失敗した `[desktop] tests/e2e/signed-in.spec.ts:372`（ログイン名の表示とログアウト）は、この14回では失敗しなかった（原因は未特定のまま）
- ぶれの確認：追加 E2E（`spot-link.spec.ts`）を `--repeat-each=2` で実行し、120件すべて成功（テスト役の追加の後に、テスト役1回・実装役1回）。それより前は `--repeat-each=2` で2回（テスト役、指摘対応の前）、`--repeat-each=3` で1回（指摘対応の後、当時の16件で144件）実行し、どれも全件成功。`search.spec.ts` だけを `--repeat-each=30` で流すと180件すべて成功（テスト役）。単体の該当2ファイルは5回（テスト役）＋3回（指摘対応の後）実行し、ぶれなし
- `search.spec.ts` に待ちを入れた後（2026-12-07、実装役。`npm run build` をやり直してから実行）
  - `npm run typecheck` 成功、`npm run lint` 成功、`npx prettier --check . '!.claude/**'` 成功。`npx playwright test --list` は165件のまま
  - `tests/e2e/search.spec.ts` だけを `--repeat-each=20` で1回実行し、120件すべて成功
  - E2E 全件を順番に3回実行し、3回とも162件成功・3件スキップ・失敗0件
  - 最終の検証（テスト役、同じ状態で）：`npm run typecheck`・`npm run lint`・`npx prettier --check . '!.claude/**'`・`npm test`（25ファイル 309件）・`npm run build` が成功。`tests/e2e/search.spec.ts` の `--repeat-each=30` は180件すべて成功。E2E 全件を順番に4回実行し、4回とも162件成功・3件スキップ・失敗0件。元の失敗は全件14回中1回の頻度だったので、この回数で再発しないとまでは言えない
  - `npm run check` の一括実行は NOT_RUN（未追跡の `.claude/` の整形で止まるため、各段を個別に実行した）
- 対応を外すと失敗することの確認（確認の後、元に戻した）
  - テスト役：`App.tsx` の `if (linkedOpenRef.current) return;` を外すと6件失敗。ref を閉じ込めた値に変えると `...arrives between the commit that opens them and the deferred effects` の1件が失敗
  - 指摘対応：M1 の「同じスポットなら何もしない」を外すと、単体2件と E2E 6件（追加した2件×3プロジェクト）が失敗。S1 の「描けないスポットは開かない」を外すと単体1件が失敗。`InvalidStateError` の扱いを外すと単体1件が失敗
- `git diff --stat origin/main`：`worker/`・`migrations/`・`wrangler.jsonc`・`public/_headers`・`package.json`・`package-lock.json`・`data/` に差分なし。削除なし
- NOT_RUN
  - 実物のクリップボードと共有シート（E2E は `navigator.clipboard`・`navigator.share` を差し替えて確かめた）
  - iOS Safari・Android Chrome の実機（I-11 でまとめて確認）
  - 本番（`https://lespot.zakkolab.com/?spot=tsuruma-park`）での確認。commit・push・PR・本番反映はしていない

## 残り作業

- commit・push・PR、マージ後の本番反映（D1 マイグレーションなし。`npm run build && npx wrangler deploy` → `npm run check:live` → 公開URLで確認）。
- 共有先のSNSで出る見出し・説明は、どのスポットでも `index.html` の共通の文（スポットごとの OGP は Worker の回数を使うので入れていない）。
- 検索候補・保存済みから遠くのスポットを開いたとき、現在地が3kmより遠いと現在地の更新で詳細が消える（既存の動き。今回は共有URLで開いた場合だけ対応）。
- 共有URLで開いた詳細を閉じた後は、次の現在地の更新で起点だけが現在地へ移る（地図は動かない。レビュー指摘 S2。今回は挙動を変えていない）。現在地を見るには現在地ボタンを押す。
- 絞り込み中に「戻る・進む」で `spot` の付いたURLになり、そのスポットが絞り込みで結果に無いときは、詳細を開かず `spot` を外す（絞り込みは変えず、知らせも出さない）。絞り込みを外して開くほうがよいかは未決。
- 共有URLを開いて読み込みに失敗し、その間に絞り込みを変えてから「再試行」すると、スポットが絞り込みで結果に無い場合に、詳細が描かれず知らせも出ない可能性がある（再レビューの指摘。コードを読んだ判断で、再現は未確認。描けるかの確認が「戻る・進む」の経路にしか入っていないため）。
- 「地図へスキップ」を押すとブラウザの履歴が1件増える（ページ内リンクの元からの動き。今回は変えていない）。
- E2E の `signed-in.spec.ts:372` がレビュー時に1回だけ失敗した件は、再現せず原因未特定。
- E2E の `search.spec.ts:46` は、描画の前に Tab が届くと失敗していた（全件14回中1回。変更前のビルドでも調査用のスクリプトで900回中2回起きる）。今回の PR で、Tab の前にスキップリンクが出るのを待つ1行を入れた。入れた後は、このファイルの `--repeat-each=20`（120件）と全件3回で失敗なし。元の頻度が低いので、この回数で再発しないとまでは言えない。
- スマートフォンの縦向き（390px・320px）では「共有」が増えた分、詳細パネルのボタンの折り返しが増えることがある（E2E の横はみ出し・ピンの名前ボタンの確認は成功）。

## 本番反映（2026-12-07）

- PR #25（https://github.com/Shota-Zaki/lespot/pull/25）：CI（`npm run check`、削除・巻き戻し・ブランチの確認）が成功したのでマージした。
- D1 マイグレーションなし。`npm run build && npx wrangler deploy` で反映（Version ID `eab8dfd9-4953-49e9-b71a-22b48a064009`）。
- `npm run check:live`：OK 18件、WARN 0件、FAIL 0件。
- 公開URLで確認（アプリ内ブラウザ）
  - `https://lespot.zakkolab.com/?spot=tsuruma-park`：見出し「鶴舞公園」の詳細が開き、「共有」ボタンがある。URLはそのまま。
  - `https://lespot.zakkolab.com/?spot=does-not-exist`：「共有されたスポットが見つかりませんでした」が出て、URLが `/` に戻る。
- NOT_RUN：本番での「共有」ボタンの押下（共有シート・クリップボード）、iOS Safari・Android Chrome の実機。
