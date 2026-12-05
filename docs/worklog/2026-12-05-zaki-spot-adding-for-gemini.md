# 2026-12-05 zaki：共同開発者がGeminiでスポットを追加できるように整える

オーナーの指示「スポット追加を優先。共同開発者がGeminiに指示して追加できるように整えて」への対応。
1件1ファイルの仕組み（`data/spots/`、`docs/ADDING_SPOTS.md`）は前の作業で用意済みだったため、実際に使うときに詰まる点を埋めた。

## 分かったこと

- `noda` ブランチのこれまでのCommitは「Add files via upload」（GitHub画面からのアップロード）で、PRの検査で止まる方法だった。コマンドを使わない追加の手順が無かった。
- `noda` は main より50コミット以上古い（独自の変更は無い）。追加の前に main の取り込みが必要。

## やったこと

- `docs/GEMINI_SPOT_PROMPT.md`（新規）：Geminiにそのまま貼る文面。項目・使える値・守ること・出力の形を1つにまとめ、根拠のページを開けなければ作らないよう指示している。検査で赤くなったときの頼み方も載せた。
- `docs/GEMINI_START.md`（新規）：Geminiと会話を始めるときに最初に読ませるファイル。リポジトリを開けないチャットのGeminiでも、担当範囲・データの決まり・GitHubの決まりが伝わるよう、1つにまとめた。
- `docs/ADDING_SPOTS.md`：追加のしかたを2つに分けた。
  - 方法A：GitHubの画面の「Create new file」だけで追加する（コマンド不要）。
  - 方法B：手元のリポジトリで、AIにファイル作成から検査まで任せる。
- `CONTRIBUTING.md`：スポットの新規追加に限り、GitHub画面の「Create new file」を使ってよいと明記した（既存のファイルを上書きしないため）。「Upload files」の禁止は変えていない。
- `GEMINI.md`：スポット追加を頼まれたときの進め方を追加。
- `scripts/spot-files.ts`：AIが間違えやすい点を検査で止めるようにした。
  - `fixture` が `false` でない、`published` が `true` でない
  - `validUntil` が確認日の30日後より先
  - `sourceUrl` がGoogleのページ（共有リンクを含む）
  - 手順書の例の文字（〇〇、example）が名前・住所・出典に残っている
  - OpenStreetMapの同じ地点を別のファイルで二重に登録している
- `scripts/check-spots.ts`・`.github/workflows/pr-check.yml`：検査の結果をPRの検査画面（Summary）に日本語で出す。コマンドを使わない人でも、直す場所が分かる。
- `package.json`：`npm run spots:check` を追加（依存の変更なし）。

## 検証

- `npm run check`：成功（型、Lint、整形、テスト97件、データ検証25件、ビルド）。
- `npm run spots:check`：既存の25件は問題なし。追加した検査は `tests/spot-files.test.ts` で確認。
- 検査結果のSummary出力：手元で `GITHUB_STEP_SUMMARY` を指定して出力を確認した。GitHub Actions上での表示は NOT_RUN（PRを作ると確認できる）。
- 方法A（GitHub画面での追加）を実際に `noda` で行う確認：NOT_RUN（他の人のブランチのため）。「Create new file」のCommitが検査を通ることは、`scripts/pr-guard.ts` が止める条件（Commitメッセージが「Add files via upload」）から判断した。
- Geminiに文面を貼って試す確認：NOT_RUN。

## 残り作業

- rikNoda2525 が最初に `noda` へ main を取り込む必要がある（GitHub Desktop の「Update from main」か、PRの「Update branch」）。
- 新しいスポットだけを追加するアップロード（既存ファイルを変えないもの）を検査で許すかは、オーナー判断。今は一律に止めている。
- OpenStreetMapのノード番号からファイルを自動で作る道具は作っていない（I-33、rikNoda2525担当の範囲）。

## レビュー後の修正（同日）

- 方法Aの最初に「自分のブランチへ最新の main を取り込む」を必須の手順として書いた（今の `noda` には `data/spots/` も検査のスクリプトも無いため）。
- 検査を直した：期限は30日後まで（31日後は不可）。出典URLの「example」は、例示用のドメインと手順書の例のURLだけを止める。OpenStreetMapの二重登録は、地点の種類と番号で比べる（末尾の `/` や `#map=` の違いを無視）。
- Geminiへの文面に、idの先頭の決まりと文字数の上限を足した。
- `npm run check`：成功（テスト98件）。`docs/GEMINI_START.md` をGeminiに読ませて試す確認：NOT_RUN。

まだ直していない点：

- `g.co`、`g.page`、`share.google` の共有リンクは、Googleの出典として止めていない。
- CIでスポットの検査が失敗すると、後ろの `npm run check` は実行されない。
- `AGENTS.md` には「Create new file」の例外を書いていない（`CONTRIBUTING.md` と `GEMINI.md` にはある）。
