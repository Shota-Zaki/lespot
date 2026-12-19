# 改善案 C9：ログイン状態の確認を useAuth() にまとめ、古い応答を捨てる（挙動が変わる）

日付：2026-12-13　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

## やったこと

- `src/hooks/useAuth.ts`（新規、61行）：ログイン状態 `auth`（null は「まだ確かめていない」）と、確かめ直す関数 `checkAuth(mode)` を返すフック。
  - 確認を出すたびに番号を1つ進め、応答はその番号が最後のものと同じときだけ反映する。それより前に出した確認の応答は捨てる。
  - アンマウントのときに番号を進め、出ている確認の応答をすべて捨てる（アンマウント後に state を更新しない）。
  - 起動時は、ログインしたことがある端末（`hasSignInHint()`）だけ確かめる（今と同じ）。確かめている間の表示も今と同じく null のまま。
  - `mode`：`keepSignedIn` はログイン中なら表示を変えず、それ以外は loading にする（`openAccount` の今の動き）。`loading` はいったん loading にする（`reloadAccount`・`handleDockTab` の今の動き）。
- `src/app/App.tsx`：`loadAuthState` を呼んでいた4か所（起動時の effect・`openAccount`・`reloadAccount`・`handleDockTab`）を `useAuth` に置き換えた。`openAccount` の「ログイン中は表示を変えずに確かめ直す」、`reloadAccount` の「いったん loading にする」、`handleDockTab` の「まだ確かめていないとき（`auth === null`）だけ」はそのまま。
- 行数：`src/app/App.tsx` 1,120 → 1,099（`wc -l`）。`grep -c "useState" src/app/App.tsx` 17 → 16（`auth` の分。import の行を含む数）。
- `tests/useAuth.test.tsx`（新規、7件）。既存のテストは変えていない。
- 認証の情報（セッション・トークン）を、ログ・URL・ストレージに新しく書いていない（ストレージに書くのは今までどおり `authClient.ts` のログインの目印だけ）。

### 挙動の変化（利用者から見て）

- **変わる**：ログイン状態の確認が重なったとき、**最後に始めた確認の結果だけ**を画面に出す。
  - 例1：起動してすぐ（起動時の確認の応答が届く前に）アカウント画面を開くと、確認が2つ出る。今までは遅れて届いた起動時の応答で、アカウント画面の表示が上書きされることがあった。これからは、アカウント画面を開いたときの確認の結果を使い、起動時の応答は捨てる（計画の Q4 の既定どおり）。
  - 例2：アカウント画面を開いた直後にログアウト（またはアカウント削除）を終えると、今までは開いたときの確認（ログイン中）の応答が後から届いて、ログアウトしたのに「ログイン中」の表示に戻ることがあった。これからは、ログアウト後の確認（ログアウト済み）の結果のまま変わらない。
  - 例3：投稿を開いたときの確認と、アカウント画面の確認が重なったときも同じく、後に始めた方の結果を使う。
- **変わらない**：確認が重ならないときの表示、ログイン中にアカウント画面を開いたときに表示が変わらないこと、ログアウト・アカウント削除の後にいったん「確認中」になること、ログインしたことが無い端末では起動時に `/api/auth` を呼ばないこと、通信に失敗したときの「準備中」の扱い。
- 番号で捨てるだけで、通信そのものは取り消さない（`loadAuthState` の中のログインの目印の更新は、今までどおり応答ごとに行われる）。

## 確かめたこと

- 開始時の確認：`git fetch origin` の後、`git diff --name-only origin/main...origin/noda` は空。`gh pr list` で開いている PR は #76（suzaki 自身。`TASKS.md`・`docs/ADDING_SPOTS.md`・作業記録）だけで、今回のファイルは触っていない。ローカルの未 push の commit（C1〜C8、HEAD 2d2e2ca）の上に積む指示のため、ブランチの切り替え・`git merge origin/main` は行っていない（PR を作る前に行う）。
- RED → GREEN（完了条件 C9-3）：
  - 先に `useAuth.ts` を今の App と同じ書き方（起動時は取り消し付き、ほかは `loadAuthState().then(setAuth)`）で仮に作り、`npx vitest run tests/useAuth.test.tsx` → **7件中3件失敗**：(a)「後に出した確認 B の応答が先に来たら、前の確認 A の応答で上書きしない」、(b)「起動時の確認より後にアカウント画面で確かめ直すと、起動時の応答は捨てる」、「ログアウトの後は…前の確認の signedIn で戻らない」。3件とも `expected { status: 'signedIn', … } to deeply equal { status: 'signedOut', … }`（古い応答で上書きされた）。(c)・(d)・(e)・ログイン後は通った。
  - (d)（アンマウント後）は今の書き方でも通る。React 19 はアンマウント後の setState で警告を出さず、`renderHook` の結果も更新されないため、このテストでは今の書き方との違いを区別できない（実装では、アンマウント時に番号を進めて応答を捨てている）。
  - 実装後：`npx vitest run tests/useAuth.test.tsx` → 7件すべて通る。
- `npx vitest run tests/auth.test.ts tests/user-features.test.tsx tests/app.test.tsx tests/useAuth.test.tsx tests/submissions-ui.test.tsx tests/user-content-rules-ui.test.tsx tests/user-content-rules-ui-extra.test.tsx`：7ファイル 109件 通る。
- `npm ci`：終了コード 0。
- `npm run check`：終了コード 0（vitest 65ファイル 3,106件 通る）。
- `npm run build` → `npx playwright test --reporter=line`：desktop・mobile・narrow の合計 1,923件で 897 passed・1,026 skipped・失敗 0・flaky 0（終了コード 0、4.3分）。`signed-in.spec.ts`・`keyboard-sheets.spec.ts`・`saved-ids-extra.spec.ts` などログイン・アカウント・保存済み・投稿に関わる spec を含む。既知の揺れ（`notices-extra.spec.ts:133`）は今回は落ちなかった
- 束の大きさ（`npm run build`、前 → 後、バイト。かっこ内は `gzip -9`）。変更前は App.tsx を HEAD に戻し、`useAuth.ts` とテストを一時的に外して build した：
  - main の JS：137,158（42,038）→ 137,315（42,129）。+157 バイト（gzip +91）。番号の ref と `checkAuth` の分。
  - main の CSS：42,704（9,195）→ 同じ（同じファイル名）。
  - global の JS：308,452（92,994）→ 同じ（同じファイル名）。global の CSS：1,949（1,025）→ 同じ。
  - MapView の JS：14,764 → 14,764（参照する main のファイル名だけ変わった）。admin・maplibre は同じファイル名。
- 完了条件：
  - C9-1：`grep -c "loadAuthState" src/app/App.tsx` → 0。
  - C9-2：`tests/useAuth.test.tsx` の (a)〜(e) が通る（上）。ほかに、ログアウト・アカウント削除の後（loading → signedOut、目印が消える、前の確認の signedIn で戻らない）と、ログインして戻ったとき（起動時の確認で signedIn、目印が残る）も確かめた。
  - C9-3：上の RED の結果。
  - C9-4：`tests/e2e/signed-in.spec.ts` は全件の E2E に含めて実行（上）。
  - G1：`npm run check` 終了コード 0。G2：E2E の失敗の数は上（`origin/main` での skip の数は測っていない）。
  - G3〜G5（この commit の分）：削除なし。変更4ファイル（`M` App.tsx、`A` useAuth.ts・テスト・作業記録）。既存のテストの変更なし。`api/`・`server/`・`worker/`・`design.md`・`package*.json`・`data/` なし。`origin/main...HEAD` 全体には、まだ push していない前の commit（C1〜C8）が入っているため、G3〜G5 の判定は PR の単位で改めて行う。
  - G6：この作業記録。G7：`src/hooks/useAuth.ts` 61行。
- できなかったもの：`origin/main` での E2E の skip の数は測っていない（G2 の skip の比較は NOT_RUN）。

## 残り

- C9 で改善案 C は終わり。App.tsx は 1,099 行で、800行を下回らない（計画の Q3）。さらに減らす候補（今回の計画に入れていない）：右上のボタンの列の JSX（約80行）、フォーカスの戻り先を探す関数（`findOpener`・`panelFallback`・`noticeFallbackFocus`、約60行）、共有（`shareSpot`、約30行）。
- C1〜C9 をまとめて push・PR にする前に、`git merge origin/main` と、PR 単位での G3〜G5 の判定。
