# 改善案 C5：3つのシートの骨組みを `ModalSheet` にまとめる（挙動は変えない）

日付：2026-12-13　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

## やったこと

- アカウント・保存済みの場所・スポットの投稿の3つのシートで同じだった骨組み（背景 `div[role=dialog][aria-modal=true][aria-labelledby]` → カード → 見出しの行 → `h2[tabindex=-1]` と × ボタン）を、新しい部品 `src/components/sheets/ModalSheet.tsx` にまとめた。中身は children で受ける。
- `useModalSheet` の呼び出しは各シートに残し、返った ref を `ModalSheet` の `dialogRef` に渡す（フックを部品へ移すと effect の順が変わるため。計画どおり）。
- CSS：3つの CSS Module から `.backdrop`・`.card`・`.topRow`・`.heading`・`.closeIcon`（各ファイルの1〜48行。値は3ファイルで同じで、アカウントのカードの幅 400px だけが違った）を消し、`src/components/sheets/ModalSheet.module.css` に移した（値は変えていない）。アカウントの 400px は `.card` の後ろに置いた `.narrow`（`width: min(400px, 100%)`）で上書きし、`ModalSheet` の `narrow` で付ける。ほかのクラスは触っていない。
- 各シートでは `import { ModalSheet } from './ModalSheet'` を自分の CSS Module の import の前に置いた（共通の5クラスが各シートのクラスより先に並ぶ。分割前の各ファイルの先頭にあった順と同じ）。
- 行数（`wc -l`、前 → 後）：

| ファイル                                              |  前 |  後 |
| ----------------------------------------------------- | --: | --: |
| `src/components/sheets/AccountSheet.tsx`              | 221 | 207 |
| `src/components/sheets/SavedSheet.tsx`                | 113 |  98 |
| `src/components/sheets/SubmitSheet.tsx`               | 681 | 658 |
| `src/components/sheets/AccountSheet.module.css`       | 151 | 103 |
| `src/components/sheets/SavedSheet.module.css`         | 112 |  64 |
| `src/components/sheets/SubmitSheet.module.css`        | 244 | 196 |
| `src/components/sheets/ModalSheet.tsx`（新規）        |   — |  55 |
| `src/components/sheets/ModalSheet.module.css`（新規） |   — |  52 |
| `tests/ModalSheet.test.tsx`（新規）                   |   — |  76 |

- 字下げが1段浅くなったので prettier を当てた。`SubmitSheet.tsx` では、それで3か所（表示の切り替えの `div` の属性、「この場所を投稿する」の `disabled`、「確認待ちの投稿はありません。」の `p`）が1行にまとまった（中身は同じ。`git diff -w` で確認）。
- 挙動：変えていない。DOM の違いは、アカウントのカードのクラスに `narrow` が1つ足されたことだけ（計画の「400px の幅は別のクラスで上書き」による）。

## 確かめたこと

- 開始時の確認：`git fetch origin` の後、`git diff --name-only origin/main...origin/noda` は空。開いている PR は #73（suzaki 自身）だけ。ブランチの切り替え・`git merge origin/main` は、ローカルの未 push の commit の上に積む指示のため、この PR では行っていない（PR を作る前に行う）。
- 既存テストがソースの文字列を読んでいないか：`tests/`・`scripts/` で `readFileSync` を使うファイルを grep し、3つのシートの `.tsx`・`.module.css` を読むものは0件。
- DOM の比べ方：分割前と分割後でそれぞれ `npm run build` → `npx vite preview --port 4173` を立て、同じ一時スクリプト（Playwright、commit しない。`/api/spots` は `data/bootstrap-spots.json`、`/api/submissions` は空、地図のタイルは止める、現在地は許可しない、日付を固定）で、シートを開いた状態のダイアログの outerHTML（CSS Module のクラス名 `_<名前>_<ハッシュ>_<行>` を `_<名前>_H` に正規化）、ダイアログの中の全要素の計算済みスタイル（`getComputedStyle` の全プロパティと箱の位置・大きさ）、スクリーンショットを保存して比べた。
  - 状態は5つ（保存済み・0件／保存済み・2件／アカウント・ログイン準備中（`/api/auth-providers` が404）／アカウント・未ログイン／投稿・未ログイン）× 幅2つ（1280×800 と 390×844）の10通り。
  - outerHTML：保存済みと投稿の6通りは正規化後に完全に同じ。アカウントの4通りは、カードの `class="_card_H"` が `class="_card_H _narrow_H"` になった所だけが違い、そこを除けば同じ。
  - 計算済みスタイル：10通りすべてで、全要素・全プロパティと箱の位置・大きさが同じ（違い0件）。C5-4 の項目は、カードの `width`（desktop：アカウント 400px、ほか 420px／390px：どれも 358px）、`max-height`（768px／812px）、`padding`（18px 20px 20px）、`border-radius`（22px）、`box-shadow`（rgba(15, 25, 27, 0.26) 0px 18px 42px 0px）、背景の `z-index`（1300）・`background-color`（rgba(20, 31, 33, 0.44)）で、前後とも同じ。
  - スクリーンショット：10通りすべて、前後の PNG がバイト単位で同じ。
  - フォーカス：10通りすべてで前後同じ。開くと見出し（`h2#saved-title` など）へ、Tab 12回・Shift+Tab 12回でダイアログの外へ出ずに × と中のボタンを巡回、Escape でダイアログが消えて開いた元（下のバーの「保存済みの場所」「投稿」、右上の「アカウント」）へ戻る、× で閉じても同じ所へ戻る。
- `npx vitest run tests/ModalSheet.test.tsx tests/user-features.test.tsx tests/submissions-ui.test.tsx tests/useModalSheet.test.tsx tests/user-content-rules-ui*.test.tsx`：6ファイル・94件 通過。
- `npm ci`：成功。
- `npm run check`：終了コード 0。61ファイル・2,808件 通過（`live-check-extra.test.ts` も1回目で通った）。
- `npm run build`：成功。束の大きさ（前 → 後、バイト。かっこ内は gzip -9）：
  - main の JS：133,585（41,787）→ 132,932（41,771）
  - main の CSS：44,100（9,248）→ 42,704（9,182）
  - global の JS：308,452（93,213）→ 同じ（`global-BdUTI2hl.js`、ハッシュも同じ）
  - global の CSS：1,949（1,007）→ 同じ（`global-Cw9CIDzS.css`、ハッシュも同じ）
- `npx playwright test`（全件、`npm run build` の後）：
  - 1回目：896 passed / 1,026 skipped / **1 failed**（4.2分）。落ちたのは `tests/e2e/notices-extra.spec.ts:133`「a touch screen › tapping the text of a notice that dismisses itself does not keep it forever」の desktop で、「通知を閉じる」の tap が地図の canvas に遮られて 30 秒で時間切れ。シートとは関係しない通知のテスト。
  - `npx playwright test tests/e2e/notices-extra.spec.ts --repeat-each=5`：60 passed / 120 skipped / 0 failed。
  - 2回目（全件）：897 passed / 1,026 skipped / 0 failed（4.2分）。C4 の時と同じ件数。
- 完了条件：
  - C5-1：`grep -nE "^\.(backdrop|card|topRow|heading|closeIcon)\b" src/components/sheets/{Account,Saved,Submit}Sheet.module.css` が0件。`ModalSheet.module.css` に5つ（と `.narrow`）がある。3つのシートの `.tsx` に `styles.(backdrop|card|topRow|heading|closeIcon)` は0件。
  - C5-2：`tests/ModalSheet.test.tsx`（dialog・aria-modal・aria-labelledby・`dialog > div > div > h2#id[tabindex=-1]`・次の `button[type=button][aria-label]`「×」・children の位置・onClose・narrow のときだけクラスが1つ増える）と既存テスト（`tests/user-features.test.tsx` など）が通る。
  - C5-3：上の DOM の比べ方で、正規化後の outerHTML が同じ（アカウントの `narrow` のクラス1つを除く。計画が別のクラスでの上書きを指定しているため）。
  - C5-4：上の計算済みスタイルの比較で同じ。
  - G1：`npm run check` 終了コード 0。G2：E2E の失敗 0（`origin/main` での skip の数は測っていない）。
  - G3〜G5（この commit の分、`git diff --name-status HEAD~1 HEAD`）：削除なし、変更10ファイル（作業記録を含む）、既存のテストの変更なし（`tests/ModalSheet.test.tsx` の追加だけ）、`api/`・`server/`・`worker/`・`design.md`・`package*.json`・`data/` なし。`origin/main...HEAD` 全体には、まだ push していない前の commit の削除などが入っているため、G3〜G5 の判定は PR の単位で改めて行う。
  - G7：新しいファイルは 55・52・76 行。
- できなかったもの：`origin/main` での E2E の skip の数は測っていない（G2 の skip の比較は NOT_RUN）。

## 残り

- 次の PR（C6：App.tsx の位置計算）。
- 揺れ：`tests/e2e/notices-extra.spec.ts:133`（タッチで通知の文を押すテスト、desktop）が全件実行の1回目で1度だけ落ちた（上）。単独の5回と全件の2回目では通った。前の修正（fd9f25d）の後も揺れが残っている可能性がある。
- 気づいたが直していないこと：各シートの CSS Module には `.text`・`.error` など似た名前のクラスが残っている（値がシートごとに少しずつ違うので、今回はまとめていない）。
