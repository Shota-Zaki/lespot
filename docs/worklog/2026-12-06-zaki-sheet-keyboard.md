# 2026-12-06 zaki：シート・パネルのキーボード操作とフォーカス管理（I-35）

## やったこと（最初の版。パネルの動きは下の「レビュー後の修正」で変えた）

- 新しい部品 `src/hooks/useModalSheet.ts`（WAI-ARIA の Dialog パターン）。
  - `isPlainEscape(event)`：Escape だけを拾い、IME の変換中（`isComposing`、`keyCode === 229`）は除く。DOM と React の両方のイベントで使える。
  - `useModalSheet(onEscape)`：返す ref を `role="dialog"` の要素に付ける。開くと、開いた元（`document.activeElement`）を覚えて `aria-labelledby` の見出し（`tabIndex={-1}`）へフォーカスする。シートと祖先以外（＝シート以外の画面全体）に `inert` 属性を付ける。document の keydown で Escape（`onEscape` を呼ぶ）と Tab・Shift+Tab（毎回、disabled・非表示・`tabindex="-1"` を除いて数え直し、端で折り返す。外や見出しからの Shift+Tab は末尾へ）を受け持つ。閉じると、付けた inert だけを外し、フォーカスが body かシートの中にあるときだけ開いた元へ戻す。`onEscape` は最新の値を ref に持ち、購読し直さない。開いた元は最初に覚えたものを使う（StrictMode の二重 effect でも変わらない）。
- モーダル4つ（保存済み・近日公開・アカウント・投稿）に付けた。見出しの h2 に `tabIndex={-1}`。
  - 投稿：確認（現在地のまま投稿・公開中の投稿の取り消し）が出ているときの Escape は「やめる」と同じで、確認を閉じ、`useReturnFocus` で確認を開いた元のボタンへ戻す。もう一度 Escape でシートを閉じる。送信中は確認を閉じない。
  - アカウント：削除の確認にも `focusOnMount`（「やめる」へ）と `useReturnFocus`（やめたら「アカウントを削除する」へ）を足し、確認文を「やめる」に `aria-describedby` でひも付けた。Escape の層は投稿と同じ。
- 非モーダルのパネル（`src/app/App.tsx`：検索結果、スポット詳細、投稿の詳細、使い方・情報）：
  - パネルが閉じた状態から開いたとき、その時点のフォーカス（body・パネルの中は除く）を開いた元として覚える（`useLayoutEffect`）。
  - `dismissPanel()`：閉じて、開いた元がまだ DOM にあれば `focus({ preventScroll: true })`。4つの × と、パネルの onKeyDown の Escape で使う。スポット詳細は展開中でも Escape 1回で閉じる。
  - input・textarea・select で押した Escape では閉じない（口コミの書きかけを守る）。
  - 絞り込みの変更・投稿の非公開など、ほかの経路で閉じるときは今までどおりフォーカスを動かさない。開いてもフォーカスは動かさず、閉じ込めず、inert も付けない。
- `src/styles/global.css`：プログラムでフォーカスを移す見出し（`h2[tabindex='-1']:focus`）だけ枠を出さない。

## 方針（判断と理由）

- モーダルとパネルを分けた：シートは画面の上に重なり、背後を操作させない作り（`aria-modal="true"`）なので、フォーカスを中へ移して閉じ込め、外を inert にする。パネルは地図を動かしながら見るものなので、フォーカスを奪わず、閉じ込めない。
- inert の範囲：シートは `<main>` の直下に描いている。シートから body までの各階層で、シート側以外の兄弟すべてに付けるので、地図・検索・右上のボタン・下のボタン・ほかのパネル、`#root` の外の要素まで含む。
- 通知には inert を付けない。対象は、シートから body までの各階層で兄弟になる要素のうち、それ自身が `role="status"`・`role="alert"`・`aria-live` のもの（`<main>` 直下のトースト）と、開いている間に後から出た要素。inert にすると読み上げられなくなるため（例：保存済みの画面で「保存をやめる」が失敗したときの通知）。それでも Tab はシートの外へ出ないので、操作の閉じ込めは保たれる。入れ子の通知（下のドックの現在地のメッセージ `WhooBottomDock.tsx` や、`SearchControls.tsx` の中の通知）は、親の要素ごと inert になるので、シートを開いている間は読み上げない。
- Tab は折り返しの端だけでなく常にこちらで動かす。ブラウザに任せると、外が inert のときにアドレスバーへ出たり、テスト環境（jsdom）が inert を考えずに外へ出たりして、動きが揃わないため。
- Escape は一番内側の層だけを閉じる（確認 → シートの順）。確認の「やめる」と同じ動きにして、押し間違いで書きかけやシートが消えないようにした。
- 入力欄の Escape：パネルでは閉じない。口コミの書きかけはパネルを閉じると消えるため。シートでは閉じる。投稿の書きかけはページを開いている間メモリに残り、開き直すと戻るので失われないうえ、モーダルは Escape で閉じられることが期待されるため（WAI-ARIA の Dialog）。IME の変換中と、修飾キー付きの Escape はどちらも無視する。
- 見出しの枠を出さない：見出しは Tab では止まらず、読み上げの起点として移すだけなので、枠が出ると押せる物に見えて紛らわしい。ほかの要素の `:focus-visible` には影響しない。
- 背景を押してシートを閉じる動きは足していない（押し間違いで書きかけの画面が閉じるのを避ける。× と Escape で閉じられる）。
- 保存済みの場所からスポットを選んだときは、開いたスポット詳細の見出しへ移す（レビュー後の修正。最初の版では「保存済みの場所」ボタンへ戻していた）。
- この作業は I-35（E2Eテストを現行UIに合わせる。受入条件に axe の違反なしを含む）の一部として扱った。シートのフォーカス管理の不足は、I-35 で E2E と axe を足す中で見つかった画面のアクセシビリティの問題で、確かめる E2E も同じ spec 群に足したため。
- 初期フォーカスに `focusOnMount` を使わない：ref コールバックは effect より先に動くので、開いた元を覚える前にフォーカスが移ってしまうため。

## 足したテスト

- `tests/useModalSheet.test.tsx`（新規6本）：見出しへの初期フォーカスと開いた元への戻り、Escape と IME 変換中の Escape、Tab・Shift+Tab の折り返し（disabled・hidden を飛ばす）、開いている間の inert と閉じた後の解除（もともと inert のものは残る）、フォーカスが外へ移った後は奪わない、`isPlainEscape`。
- `tests/submissions-ui.test.tsx`（2本）：現在地の確認・取り消しの確認のそれぞれで、1回目の Escape で確認だけ閉じて元のボタンへ、2回目でシートを閉じて「投稿」へ戻る。
- `tests/user-features.test.tsx`（3本）：アカウント削除の確認の「やめる」と Escape での戻り・2回目でシートを閉じて「アカウント」へ、保存済みの Escape と inert の付け外し、口コミの入力欄での Escape ではスポット詳細を閉じない。
  - 口コミの入力欄の Escape は、ログイン中の API の差し替えがある `user-features.test.tsx` に置いた（`app.test.tsx` には差し替えが無く、パネルの中に入力欄が出ないため）。
- `tests/app.test.tsx`（1本）：結果パネルとスポット詳細（展開中）の Escape と一覧ボタンへの戻り、× での戻り、閉じ込めない（Shift+Tab で外へ出られる、inert なし）。
- `tests/e2e/keyboard-sheets.spec.ts`（新規4本×3幅）：保存済み（未ログイン）、アカウント（`/api/auth-providers` が404の「準備中」）、投稿（未ログイン）について、開く元のボタンへ `focus()` → Enter → 見出しにフォーカス・axe 違反なし → Tab と Shift+Tab を各15回押して毎回ダイアログ内 → Escape で閉じて開いた元へ。結果パネル：Enter で開いてもフォーカスは一覧ボタンのまま・inert なし → パネルの最後から Tab、先頭から Shift+Tab で外へ出られる → パネルの中で Escape → 一覧ボタンへ戻る。

## 検証（最初の版）

- `npm ci`：成功。
- `npm run check`（型・Lint・整形・Vitest・データ検証・ビルド）：成功。Vitest は19ファイル173件。
- `npm run build` の後、`E2E_CHROMIUM_PATH`（手元の Chromium headless shell 1243）で `npx playwright test --trace off --reporter=line` を全件2回：2回とも54件すべて成功（既存42件＋新しい4本×3幅）。
- 中間ファイル（`test-results/`・`playwright-report/`・`tsconfig.tsbuildinfo`）は消した。

## レビュー後の修正（同日）

reviewer・tester の結果（MUST・FAIL なし）のうち、フォーカスの戻り先が消えて body に落ちる経路と、テストの穴を直した。tester が `tests/e2e/keyboard-sheets.spec.ts` に足した6本はそのまま残している。

### 開いた元が消えても body に落とさない（パネル、`src/app/App.tsx`）

- 開いているかの判定を、`activePanel` ではなく実際に描いているパネル（`renderedPanel`）で行う。`activePanel === 'place'` でもスポットが結果に無ければ描いていないので、その間に別のパネルへ切り替わったら開いた元を覚え直す。
- ピンは ID で引き直す：ピンに `data-spot-id`・`data-submission-id` を付けた（`src/components/map/MapView.tsx`）。現在地の更新などで全ピンを作り直した後でも、閉じるときに同じスポット・投稿の新しいピンへ戻す。
- 代わりの戻り先：開いた元もピンも無いときは、結果パネル・スポット詳細は一覧ボタン（無ければ地図の canvas）、投稿の詳細は地図の canvas（無ければ一覧ボタン）、使い方は i ボタンへ戻す。地図の canvas は MapLibre が Tab で移れるようにしているもの。地図の入れ物の section は、クリックでフォーカスを受けるようになるのを避けて focusable にしなかった。
- 開いた直後：パネルが出た時点（パネル同士の切り替えを含む）でフォーカスが body なら、パネルの見出し（`tabIndex={-1}` を付けた）へ移す。一覧のカード・検索の候補・「このエリアを検索」・保存済みのシートから開いた直後でも Escape が効く。ほかの要素（入力欄・ピンなど）にフォーカスがあるときは奪わない。読み込みの失敗で自動で出した結果パネルでは動かさない。

### 保存済みの「保存をやめる」（`src/components/sheets/SavedSheet.tsx`）

- 押すと、その行が消える前に、次の行の「保存をやめる」へフォーカスを移す。次の行が無ければ前の行、それも無ければシートの見出しへ。

### モーダルの代わりの戻り先（`useModalSheet` の任意の第2引数 `fallbackFocus`）

- 閉じるときに開いた元が消えていたら、`fallbackFocus()` が返す要素へ戻す。使っているのは保存済み（下のドックの「保存済みの場所」）と近日公開の案内だけ。近日公開は、「マイリスト」→「保存済みの場所」、投稿→「投稿」、アカウント関係→「アカウント」、それ以外→開いているパネルの見出しか一覧ボタン。下のドックのボタンには `data-dock-tab` を付けた（`src/components/dock/WhooBottomDock.tsx`）。
- 「マイリスト」は、キーボードで開いて閉じるだけなら残っている（そこへ戻す）。案内を開いている間に通知をマウスで閉じると、検索の画面ごと消える（tester の再現手順）。そのときは「保存済みの場所」へ戻る。

### NIT

- `isPlainEscape`：修飾キー（Shift・Ctrl・Alt・Meta）付きの Escape を除く。
- Tab で数える範囲を JSDoc に書いた。押せない要素は `:disabled` で除くので、disabled な fieldset の中も外れる。閉じた details は summary だけに止まる。contenteditable・radio のグループ・tabindex が1以上の並び順は扱わない（シートの中で使っていない）。
- 見出しが無いシートは、シートそのものに `tabindex="-1"` を付けてフォーカスする。

### 足したテスト

- `tests/useModalSheet.test.tsx`（4本追加、既存の Tab の1本に disabled な fieldset と閉じた details を追加）：通知に inert が付かない（開く前からあるもの・開いた後に出たもの、出た後も Tab はシート内）、開いた元が消えたら代わりの戻り先へ、見出しが無いときはシートそのものへ、修飾キー付きの Escape を無視。
- `tests/app.test.tsx`（1本）：一覧のカードから開いた直後に詳細の見出しへ → Escape で一覧ボタンへ。使い方の × で i ボタンへ。
- `tests/user-features.test.tsx`（2本）：「保存をやめる」の後、次の行 → 前の行 → 見出しへ。保存済みからスポットを選ぶと詳細の見出しへ（inert は残らない）→ Escape で一覧ボタンへ。
- `tests/e2e/keyboard-sheets.spec.ts`
  - `expectModalKeyboard` を強くした：Tab・Shift+Tab で止まった要素を数え、2つ以上・シートの外や数えた範囲の外（-1）に止まらない・× と最後の要素の両方に止まる、を確かめる。保存済みの場所は2件保存した状態で確かめ、続けて「保存をやめる」→ 次の行 → 見出しを確かめる。
  - 追加（3本）：検索の候補から開いた詳細の見出しへのフォーカスと一覧ボタンへの戻り、「マイリスト」の案内の戻り先（PC 幅だけ。スマートフォンの幅では出ないので skip）、現在地の更新でピンが作り直された後の Escape で新しいピンへ戻る（位置情報を許可して `context.setGeolocation` で動かす）。

### 検証（レビュー後）

- `npm run check`：成功。Vitest は19ファイル180件。
- `npm run build` の後、E2E 全件を2回：2回とも79件成功・2件 skip（「マイリスト」の mobile・narrow）。全81件＝tester までの72件＋新しい3本×3幅。
- 中間ファイル（`test-results/`・`playwright-report/`・`tsconfig.tsbuildinfo`）は消した。

## 再レビュー後の修正（同日）

reviewer の2回目は MUST なし、SHOULD 1件。

- 「投稿の続きを書く」から開いた投稿シートを閉じると、そのボタンは開いたときに消えているので、フォーカスが body に落ちていた。投稿シートにも `fallbackFocus` を渡し、閉じたら出し直した「投稿の続きを書く」（`data-submit-resume`）、無ければ下のドックの「投稿」へ戻す。`tests/submissions-ui.test.tsx` の既存の流れに、閉じた後に「投稿の続きを書く」にフォーカスがあることを足した。
- NIT は直さず下の「残り」に書いた。

検証：`npm run check` 成功（Vitest 19ファイル180件）、`npm run build` の後の E2E 全件は79件成功・2件 skip。

## NOT_RUN

- 実機のスクリーンリーダー（iOS VoiceOver、Android TalkBack、Windows NVDA）での読み上げ・仮想カーソルの動き。
- Safari・Firefox（E2E は Chromium だけ）。Safari の IME 変換中の Escape（`isComposing` の扱いがブラウザで違う）。
- 物理キーボードをつないだスマートフォン・タブレット。
- Playwright 1.64.1 用のブラウザ（revision 1248）での実行、CI での E2E。

## 残り

- アカウント削除が終わった直後は「アカウントを削除する」が消えるため、フォーカスが body に落ちる（Tab を押すとシートの先頭へ入る）。必要なら見出しへ移す。
- スポット詳細のつまみ（SheetGrip）をドラッグして閉じたときは、フォーカスを戻していない（キーボードでは閉じられない操作のため）。
- パネルは、フォーカスがパネルの外（地図や一覧ボタン）にあるときの Escape では閉じない（ほかの部品の Escape と重ならないよう、パネルの中だけで受ける）。
- 現在地の取得でカメラを動かしたとき（`shouldFocusCamera`）や絞り込みの変更でパネルが閉じたときは、フォーカスを動かさない（利用者が閉じたのではないため）。パネルの中にフォーカスがあれば body に落ちる。
- 入れ子の通知（下のドックの現在地のメッセージなど）は、シートを開いている間は inert の中にあり読み上げない。
- パネルの見出しへフォーカスを移しても枠を出さないので、目で見てキーボードを使う人は位置を見失いやすい（`global.css` の `h2[tabindex='-1']:focus`）。`:focus-visible` のときだけ控えめな印を出すかは要検討。
- 近日公開の案内の戻り先（`fakeDoorFallback`）は計測用の ID で場所を決めている。計測 ID を足したら、ここも見直す。
- 「保存をやめる」は、サーバーへの保存の結果を待たずに次の行へフォーカスを移す。失敗して行が残っても、フォーカスは次の行のまま（通知は出る）。
- 投稿の詳細を閉じたときの地図の canvas への戻りと、スポット詳細から開いた近日公開の案内の戻りは、テストが無い。canvas のセレクタ（`.maplibregl-canvas[tabindex="0"]`）は MapLibre の内部の作りに頼っている。
- Escape を押しっぱなしにすると、キーの繰り返しで2層（シートとパネル）とも閉じる可能性がある（未確認）。
