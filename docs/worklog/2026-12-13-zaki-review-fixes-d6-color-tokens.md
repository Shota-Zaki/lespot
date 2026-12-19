# 改善案 D6：CSS の色の直書きを、値が同じトークンに置き換える（93か所）

日付：2026-12-13　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

## やったこと

- `src/**/*.css`（`src/styles/tokens.css` を除く）で、`tokens.css` のトークンと**値が完全に同じ**6色の6桁の直書きを `var(--…)` に置き換えた。見た目は変えない（下の比べた結果）。
- 置き換えは「6桁の後に16進の文字が続かない」ものだけ（`perl -pi -e 's/#08796f(?![0-9a-f])/var(--accent)/gi; …'`）。置き換えた後の `var(--…)` を元の色に戻すと、11ファイルすべて元のファイルと同じになることを確かめた（色以外の文字は変わっていない）。
- 例外1か所：`src/app/App.module.css` の投稿のピンの `background`（`linear-gradient(var(--submission-pin), var(--submission-pin)) center / 3px 100% no-repeat` など2行）が長くなり、`npm run format:check` が落ちたので、`npx prettier --write` で折り返した（2行 → 4行。値は同じ）。
- `tokens.css` は変えていない（トークンを足していない）。`design.md` も変えていない。

### 色ごとの置き換え数とトークン

| 色        | トークン                | 置き換え数 | ファイル（数）                                                                                                                                     |
| --------- | ----------------------- | ---------: | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `#08796f` | `var(--accent)`         |         53 | Admin 6・App 11・WhooBottomDock 10・SearchControls 13・SubmitSheet 4・ReviewSection 2・SpotCard 4・SpotPhotoGallery 3                              |
| `#20282b` | `var(--text)`           |         20 | Admin 2・App 1・SearchControls 2・AccountSheet 1・SavedSheet 1・SubmitSheet 5・ReviewSection 4・SpotCard 1・SpotPhotoGallery 2・SubmissionDetail 1 |
| `#e5f3f1` | `var(--accent-soft)`    |          7 | WhooBottomDock 1・SearchControls 2・SubmitSheet 3・ReviewSection 1                                                                                 |
| `#5b3fa8` | `var(--submission-pin)` |          6 | App 6                                                                                                                                              |
| `#e2e7e8` | `var(--border)`         |          5 | Admin 5                                                                                                                                            |
| `#667278` | `var(--muted)`          |          2 | SearchControls 2                                                                                                                                   |
| 計        |                         |     **93** | 11ファイル                                                                                                                                         |

### 置き換えなかった色

| 色                                               | 理由                                                                                                                                           |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `#ffffff`（56）・`#fff`（7）                     | `--surface`（`#fff`）と値は同じだが、緑のボタンの白い文字など意味が違う所が多い（計画の Q5 の既定：置き換えない）                              |
| `#08796f38`（`SearchControls.module.css` の1つ） | 透明度つきの8桁。トークンと値が違う                                                                                                            |
| `rgba(8, 121, 111, 0.12)` など                   | 透明度つき。トークンと値が違う（不透明の `rgb()` でトークンと同じ値のものは0件）                                                               |
| ほかの直書き（`#4a5a5e`・`#344246` など）        | 値が同じトークンが無い（`#667579`・`#647278` などトークンに近いが違う値も置き換えない）。`--pin-*`・`#f3f5f5` の直書きは `tokens.css` の中だけ |
| `public/legal.css`                               | `tokens.css` を読まないので対象外                                                                                                              |

## 確かめたこと

### 開始時の確認

- `git fetch origin`。`origin/main` と HEAD の内容の差は0（main 側はマージの commit だけ）。指揮役の指示で、ブランチの切り替え・`git merge origin/main` はしていない。作業中に HEAD が `230d1bb`（問い合わせ先の変更。`public/terms.html`・`public/privacy.html`・その作業記録）に進んだので、その上に commit した。この3ファイルは触っていない。
- `git diff --name-only origin/main...origin/noda`：0件。`gh pr list --state open`：#80（suzaki 自身）だけ。対象の CSS を触っているものは無い。
- 6色はすべて小文字の6桁で書かれていて、`tokens.css` の値も小文字の6桁で文字まで同じ（短縮形・大文字は無し）。
- トークンは `tokens.css` の `:root` で定義。`--text:` などの定義は `tokens.css` だけで、局所の上書きは無い。`src/styles/global.css` が `@import './tokens.css'` し、画面（`src/main.tsx`）と管理画面（`src/admin/main.tsx`）の両方が `global.css` を import している（ビルド後も `global-*.css` は両方の HTML から読まれる共通の束）。
- 置き換えた所に `url()`・`::backdrop`・`@keyframes`・`var()` のフォールバックの中のものは無い。

### 完了条件の数

- D6-1：`grep -rioE "#(08796f|20282b|667278|e5f3f1|e2e7e8|5b3fa8)\b" src --include=*.css | grep -v "src/styles/tokens.css" | wc -l`：93 → **0**。
- D6-2：`grep -c "#08796f38" src/components/search/SearchControls.module.css`：1 → **1**。`tokens.css` の差分：0行。
- D6-3：`var(--…)` の数（`grep -rhoE "var\(--X\)" src --include=*.css | wc -l`）

  | トークン         |  前 |  後 | 増えた数 |
  | ---------------- | --: | --: | -------: |
  | `accent`         |  12 |  65 |       53 |
  | `text`           |   7 |  27 |       20 |
  | `accent-soft`    |   4 |  11 |        7 |
  | `submission-pin` |   5 |  11 |        6 |
  | `border`         |   1 |   6 |        5 |
  | `muted`          |   5 |   7 |        2 |

- D6-5：`npm run build` の後の `dist/assets/*.css` の6色の6桁の数：`main` 80 → **0**、`admin` 13 → **0**、`global` 7 → 7（`tokens.css` の6つと `--pin-rest`）。vite は `var()` を値に戻していない。

### 束の大きさ（`dist/assets`）

| 束             | 前（バイト） | 後（バイト） | gzip 前 | gzip 後 |
| -------------- | -----------: | -----------: | ------: | ------: |
| `main-*.css`   |       42,704 |       43,242 |   9,337 |   9,347 |
| `admin-*.css`  |        4,797 |        4,871 |   1,499 |   1,514 |
| `global-*.css` |        1,949 |        1,949 |       — |       — |

### 見た目の比べ方（D6-4）

- 作業用ディレクトリ（scratchpad。commit しない）の Playwright のスクリプトで、`npx vite preview --port 4173` の画面を、置き換え前の build（2回）と置き換え後の build（1回）でとった。
- とったもの：`document.documentElement` から下の全要素と、`::before`・`::after`（`content` があるもの）・`::placeholder`・`::marker` の `getComputedStyle` の全プロパティ（名前で並べる）と箱の位置・大きさ、画面のスクリーンショット（地図の canvas は隠す。動きは `reducedMotion: 'reduce'`、`animations: 'disabled'`）。
- 状態（2つの幅：1280×800 と 390×844。計72）：起動直後／一覧（既定・390 で full・peek）／`/?spot=<最初のID>` の詳細（閉じた・開いた）／口コミの欄（ログイン済み・未ログイン。写真の欄を含む詳細）／投稿の詳細／情報パネル／検索候補／検索履歴／検索条件を開いた／ワンタップのチップを押した／アカウント・保存済み・投稿のシート（それぞれ未ログイン・ログイン済み）／投稿のシートの「確認待ち」／hover・focus（ワンタップのチップ・押したチップの hover・ドックの保存済みのタブ・検索条件のボタン（閉じた・開いた）・詳細の「口コミを見る」）／**管理画面**（ログイン画面・ログインボタンの focus・一覧・編集フォーム・投稿と口コミの一覧・「編集」ボタンの hover と focus）。API・地図のタイルは差し替え、現在地は許可しない。
- 結果：**計算済みスタイルの違い 0件**（72状態・要素と擬似要素の 71,012 項目）、**スクリーンショットの違い 0枚**（置き換え前の1回目と後で 72枚すべてバイト単位で同じ）。
  - CSS Modules のクラス名の hash（`_shell_8h15a_1` など）は CSS の中身から作られるので、置き換えで変わる。比べるときはクラス名を外し、要素の順番・タグ・擬似要素ごとに値を比べた。
  - 置き換え前の2回どうしでも、管理画面の「ログインボタンの focus」（2つの幅）だけスクリーンショットが3ピクセル違った（管理キーの欄の伏せ字の所。同じ build での揺れ）。置き換え後はこの2枚も1回目とバイト単位で同じ。
  - 比べ方が違いを拾えることの確認：同じ build の「起動直後」と「hover・focus した状態」を比べると、1〜15項目の違いが出る。
- 最初の版は、変数（`--*`）の並ぶ順が実行ごとに変わり、同じ build どうしでも違いが出た。プロパティを名前で並べてから比べるように直した。

### コマンドと結果

- 置き換えの確かめ：`var(--…)` を元の色に戻した11ファイルが、HEAD のファイルと同じ（改行・`prettier` の折り返しを除く）。
- `npx prettier --check`（変えた11ファイル）・`npm run typecheck`・`npm run lint`・`npm run data:validate`：エラー0。
- `npm ci`：成功。`npm run check`：終了コード 0（vitest 65 ファイル・3,106 件すべて通過。前と同じ件数）。
- `npx playwright test --reporter=line`（全件、`npm run check` の build の後）：**897 passed / 1,026 skipped / 0 failed**（4.2分）。前と同じ。
- `npx playwright test --list`：`Total: 1923 tests in 45 files`（前と同じ）。
- 既知の揺れ（`live-check-extra.test.ts`・`spot-link.spec.ts:62`・`notices.spec.ts:725`）：今回の実行では出なかった。

### 完了条件

- G1：`npm run check` 終了コード 0 → 満たす。
- G2：全件 897 / 1,026 / 0 → 満たす。
- G3：削除なし。変更ファイル12（CSS 11＋この作業記録）→ 満たす。
- G4：`src/` は D6 の CSS だけ。`api/`・`server/`・`worker/`・`data/`・`package*.json`・`.github/`・`design.md`・`src/app/App.tsx` を触っていない → 満たす。
- G5：vitest 3,106 件・Playwright `--list` 1,923 件、前と同じ → 満たす。
- G6：この作業記録 → 満たす。
- G7：追加行に `waitForTimeout` なし → 満たす。
- D6-1〜D6-3・D6-5：上の「完了条件の数」→ 満たす。
- D6-4：上の「見た目の比べ方」で違い0 → 満たす。

### できなかったもの

- CI での確認：NOT_RUN（push・PR は指揮役の指示でしていない）。

## 残り

- 次の PR：D7（型情報を使う lint）。
- `#fff`／`#ffffff` は Q5 の既定どおり残した。置き換えるなら、意味の違う所（白い文字・白い縁取り）に別のトークンを足すかを先に決める。
