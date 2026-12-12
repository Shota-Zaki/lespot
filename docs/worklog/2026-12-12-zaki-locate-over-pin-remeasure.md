# 2026-12-12 負荷が高いと落ちる E2E 4件の原因と修正（ざき／Claude）

目的：PR #56 の後、`--workers=16 --repeat-each=4` で次の E2E がまれに落ちる（変更前の main でも落ちる）。原因を調べて直す。

- `tests/e2e/locate-button-over-pin-extra.spec.ts` の「何度ドラッグしてもちらつかない」（`toBeHidden` で失敗）
- `tests/e2e/locate-button-over-pin.spec.ts` の「詳細のシートでドラッグしたピンの上で隠れる」（`toBeHidden` で失敗）
- `tests/e2e/locate-button-over-pin-extra.spec.ts` の「390×844 の一覧 half」（「動かすピン」が見つからない）
- `tests/e2e/ui-copy.spec.ts` の「位置情報の拒否」（axe の `heading-order` がまれに出る）

## 原因

一時的な計測（App の測る処理・地図のイベント・`mousedown`/`mouseup` の対象を記録。作業後に消した）で、失敗したときの様子を記録した。

- **ボタンが見えたまま（2件）**：見立て（マーカーの位置が描画で変わる前に測った）とは違った。失敗したときは、ドラッグでピンは動いていた（マーカーの位置は新しい）が、地図のイベントが `movestart`・`dragstart` で止まり、`dragend`・`moveend`・`idle` が来ていなかった。ドラッグの途中で地図の `error`（この spec はタイルの取得を止めている）が来て、地図の上に警告（「地図を読み込めません」「地図を再読み込み」）が出ていた。その結果、マウスを離した点が警告の上になった（`mouseup` の対象が警告の DIV やボタン）。MapLibre 6.16 は、マウスのドラッグの終わり（`mouseup`）を地図の canvas の入れ物でしか受け取らない。そのため離したことが地図に届かずドラッグが終わらず、`moveend` が来ないので `mapCenter` も変わらず、測り直しが起きない。地図は「動いている途中」のままなので `idle` も来ない。App 側に `idle` などのきっかけを足しても直らない。テストの「離す点は地図の上」という前提が、負荷で警告の出る時刻が遅れたせいで崩れていた。
  - 実際の利用者では、離した後にマウスを少しでも動かすと MapLibre がドラッグを終える（ボタンが押されていない `mousemove`）。指の操作では `touchend` が始めた要素へ届く。アプリは変えていない。
- **「動かすピン」が無い**：失敗したときは、ピンがすべて画面の外にあった（ズーム16のまま）。地図は遅れて読み込む部品なので、負荷が高いと一覧を開いた後に地図ができる。このとき起動時の合わせ込みが half の一覧の分まで避けるので高いズームになり、一覧の上の狭い所にピンが残らない。負荷が低いときは、一覧を開く前に合わせ込み（ズーム 13.65）が済んでいる。テストの準備の順番の問題。
- **`heading-order`**：地図の部品を読み込んでいる間の表示（`Suspense` の fallback の `StatusPanel`）の見出しが `h3` で、ページの `h1` のすぐ下にある（間の `h2` が無い）。負荷が高いと、axe が動くときにまだこの表示が残っていた。地図の部品（`assets/MapView-*.js`）の読み込みを3秒遅らせる一時的な spec で、`h3` のままだと3つの幅とも `heading-order`、`h2` にすると違反が無いことを確かめた。

## やったこと

- `tests/e2e/locate-button-over-pin.spec.ts`・`tests/e2e/locate-button-over-pin-extra.spec.ts`：ドラッグの始点を探す `emptyMapPoint` で、最初に地図の警告（`role="status"`、「地図を読み込めません」）が見えるまで待つ。警告が出た後なら、始点・終点を選ぶときに警告の位置を避けられる。期待は変えていない。
- `tests/e2e/locate-button-over-pin-extra.spec.ts` の 390×844 の一覧 half：一覧を開く前に、地図にピンが付く（`#spot-map [data-spot-id]` が attached）まで待つ。合わせ込みの effect はピンを置く effect より前に動くので、ピンがあれば合わせ込みは済んでいる。期待は変えていない。
- `src/components/ui/StatusPanel.tsx`：見出しの段 `level`（2 か 3、既定は 3）を足した。一覧の中（`h2` の下）は今までどおり `h3`。CSS（`StatusPanel.module.css`）は `.panel h3` を `.title` クラスに変えた（見た目の値は同じ）。
- `src/app/App.tsx`（地図の読み込み中の fallback）・`src/components/ui/MapBoundary.tsx`（地図のエラー）：`level={2}`。どちらも `#spot-map` の中で、ページの `h1` のすぐ下にある。
- `tests/e2e/ui-copy.spec.ts`：地図の部品の読み込みを3秒遅らせ、「地図を準備しています…」の見出しが出ている間に axe を流すテストを1件足した（`h3` に戻すと落ちる）。
- 地図のカメラの動き、現在地ボタンを隠す条件（App の `locateOverPin`）は変えていない。

## 検証結果

- `npm ci`：成功。
- `npm run check`：`format:check` で失敗。警告が出たのは、コミットしていない `.claude/`（計画・作業ログ）の25ファイルだけで、リポジトリのファイルには出ていない。残りの段階は下のとおり個別に実行した。
- `npm run typecheck`：成功。`npm run lint`：成功。`npx prettier --check . '!.claude/**'`：成功。
- `npm test`：40 ファイル・2040 件成功。
- `npm run build`：成功。
- 対象の2 spec（`locate-button-over-pin.spec.ts`・`-extra.spec.ts`）を `--workers=16 --repeat-each=4` で実行（1回 96 件）：
  - 変更前：1回目に5件失敗（一覧 half「動かすピン」×2、ちらつき `toBeHidden`×2、詳細のシート `toBeHidden`×1）。計測を入れた後の5回でも、毎回1〜7件が同じ失敗をした。
  - 警告を待つ変更だけを入れた後：3回で `toBeHidden` の失敗は0件。一覧 half「動かすピン」は2件・0件・1件（このときは `pickPin` を待つ形にしていたが直らず、元に戻して上の「ピンが付くまで待つ」に変えた）。
  - 変更後（最終）：3回とも 96 件成功（失敗0）。
- `tests/e2e/ui-copy.spec.ts` を `--workers=16 --repeat-each=4` で実行：
  - 変更前（fallback を一時的に `h3` に戻し、足したテストを除いて3回）：3回とも 84 件成功。この環境ではまれな失敗は再現しなかった。原因は、上の読み込みを遅らせた確認で確かめた。
  - 変更後：2回とも 96 件成功。
- E2E 全体（`E2E_CHROMIUM_PATH=…chromium_headless_shell-1243… npx playwright test --trace off --reporter=line`）：670 件成功、584 件スキップ、失敗0。

## 残り作業

- 実際の利用者で、マウスで地図をドラッグして地図の外（シート・警告・ボタンの上）で離し、その後まったくマウスを動かさないと、MapLibre のドラッグが終わらず、ボタンの見え方の測り直しと「このエリアを検索」も、次にマウスを動かすまで遅れる。MapLibre の動きなので、今回は変えていない。直すなら MapLibre への報告か、地図の外の `mouseup` を拾う処理を足すかを別に決める。
- `tests/SheetGrip.test.tsx` の作業前からある変更は触っていない。

## レビューの結果と手直し

- レビュー役：MUST なし、マージ可。
- SHOULD：見出しを h2 にすると、下の余白がブラウザ既定の 0.83em（約13.3px）になり、h3 の 1em より約2.7px 狭くなる。`.title` に `margin-bottom: 1em` を足して、以前の h3 と同じ見た目に固定した。
- NIT：この記録の題を、扱った4件に合わせた。

## 本番への反映（2026-12-12）

- PR #58 をマージ（CI 緑。E2E を含む）。`npm run build && npx wrangler deploy`、Version ID `f7459c39-3eca-464f-8db4-56e3b0df89d8`。`npm run check:live`：OK 18・WARN 0・FAIL 0。
