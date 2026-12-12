# スポットの登録手順を `data:register:d1` に一本化（改善案 E5）

日付：2026-12-12　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

オーナーが 2026-12-12 に改善案 E を推奨案（E5 は `data:register` の削除を含む）で進めることを承認。計画は改善案 E の E5。E3（作成から24時間未満のアカウントの確認・報告・通報を断る）の commit の上に作った。E4（古い形式の読み替えの削除）は今回やっていない。

## やったこと

- `scripts/register-prepared-spots.ts`（`npm run data:register`。管理キーを環境変数で渡して管理 API の GET/PUT で登録）を**削除**。
- `package.json`：`"data:register"` の1行だけを削除（`"data:register:d1"` は残る）。依存は変えていないので `package-lock.json` は変わらない。
- `docs/ADDING_SPOTS.md`
  - 「全体の流れ」の3を `npm run data:register:d1` に。
  - 「手元の画面で確認したいとき」を、旧サーバー（`npm run dev` ＋ 管理キー）から `npm run cf:dev` ＋ `npm run data:register:d1 -- --local --apply` に。
  - 「DBへの登録」の「方法2：管理キーで登録する」を消し、「方法1」の見出しを外して本文だけに。wrangler のログインができないときは管理画面（`/admin.html`）が予備であることを1行。
- `README.md`・`docs/GEMINI_START.md`：`npm run data:register` → `npm run data:register:d1`。
- `docs/ARCHITECTURE.md`：末尾の「管理キーで管理 API を呼ぶ `npm run data:register` もある。」を削除。
- `docs/REVERIFICATION_2026-12-05.md`：「A. スクリプトで一括登録」の下に「2026-12-12 に `data:register` は廃止、今は `data:register:d1`」の注を1つ。2026-12-05 の記録の本文は変えていない。

## 削除の理由（PR 本文に書く。`allow-removal` ラベルを付ける）

- 削除するファイル：`scripts/register-prepared-spots.ts` の1件。
- 登録の正本を `npm run data:register:d1` に一本化する。管理キーを手元の環境変数・シェルの履歴に出さずに済み（wrangler のログインを使う）、D1 の読み書きの回数が少なく（ドライランは読み込み1回）、`backups/` へ自動で控えを取り、テスト（`tests/register-spots-d1*.test.ts`）がある。
- `data:register` はテストが無く、全件を管理 API へ送るので、E1・E2 で入れた管理 API の回数制限に当たりやすい。
- wrangler を使えないときの予備として、管理画面（`/admin.html`）が残る。

### 旧構成と共有していないこと（消してよいと判断した根拠）

- `scripts/register-prepared-spots.ts` を読み込む（import する）ファイルは無い（`register-prepared` でリポジトリ全体を grep して、`docs/worklog/` の過去の記録と計画のほかは0件）。
- このスクリプトが使っていたのは `src/lib/validation.ts` と `scripts/spot-files.ts` で、どちらも残る。旧構成（`api/`・`server/`・`server.ts`・`vercel.json`）と旧サイト用の文書（`docs/VERCEL_DEPLOYMENT.md`・`docs/DB_OPERATIONS.md`）は `data:register` を参照しておらず、変更していない。
- 既定の接続先は新サイト（`https://lespot.zakkolab.com`）で、旧サイト専用の道具ではない。
- `.github/`・`scripts/pr-guard.ts`・`tests/`・`.claude/skills/` からの参照も無い。

## 検証

| コマンド                                                                                                                       | 結果                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `grep -rn "data:register\b" --include=*.md . \| grep -v node_modules \| grep -v "docs/worklog/" \| grep -v "data:register:d1"` | `docs/REVERIFICATION_2026-12-05.md` の記録の2行（43・46行）だけ（`.claude/plans/` の計画を除く）                                                                                                                                                                         |
| `grep -n "LESPOT_ADMIN_TOKEN\|npm run dev" docs/ADDING_SPOTS.md`                                                               | 0件                                                                                                                                                                                                                                                                      |
| `grep -rn "register-prepared" .`（node_modules・.git・.claude・docs/worklog を除く）                                           | 0件                                                                                                                                                                                                                                                                      |
| `npm run cf:migrate:local -- --persist-to <scratchpad>/d1-e5`                                                                  | 成功（空のローカル D1 に 0001〜0005）                                                                                                                                                                                                                                    |
| `npm run data:register:d1 -- --local --persist-to <scratchpad>/d1-e5`（ドライラン）                                            | 「今のD1（ローカル）: dataset_meta なし（空のDB）、0件」「追加 158件」「ドライランです。」                                                                                                                                                                               |
| `npm run data:register:d1 -- --local --persist-to <scratchpad>/d1-e5 --apply`                                                  | 「バックアップを保存しました: backups/d1-local-spots-…json」「保存しました: revision 1、158件」「公開APIの確認は省きます（--local…）」                                                                                                                                   |
| 同じドライランをもう一度                                                                                                       | 「revision 1、158件」「追加 0件」「更新 0件」「変更がないため保存しません。」                                                                                                                                                                                            |
| 本番 D1 への書き込み                                                                                                           | していない（すべて `--local`。本番の読み取りもしていない）                                                                                                                                                                                                               |
| `npm ci`                                                                                                                       | 成功                                                                                                                                                                                                                                                                     |
| `npm run check`                                                                                                                | 終了コード 0（58ファイル・2774件 成功、ビルド成功）                                                                                                                                                                                                                      |
| `npm run pr:guard -- origin/main <commit> [--allow-removal] --branch suzaki`                                                   | ラベルなしでは「ファイルを削除しています: scripts/register-prepared-spots.ts」で止まり、`--allow-removal` 付きで「PRチェックOK」（commit 前の内容で作った一時的な commit に対して実行。比較は origin/main からなので、まだ main に入っていない E1〜E3 の変更も数に入る） |
| `npx playwright test`                                                                                                          | NOT_RUN（文書と使われていないスクリプトの削除だけで、画面・Worker のコードは変えていないため）                                                                                                                                                                           |

手元の画面での確認（`npm run cf:dev` を起動したままの登録）は、`cf:dev` と同じ既定のローカル D1（`.wrangler/`）に向く `--local` で動くことを、上の `--persist-to` 付きの実行で代えて確かめた（`--persist-to` の有無は保存先のフォルダだけが違う）。`cf:dev` を起動しての画面の確認は NOT_RUN。

## 残り作業

- PR の作成（E1 の PR #71 が main に入り、E2・E3 を出した後）。PR に削除の理由と `allow-removal` ラベル。CI の `pr:guard` が緑になることを確かめる。
- `docs/GEMINI_START.md` の手順が変わったことを rikNoda2525 さんへ伝える（登録はオーナーだけの作業なので、Gemini 側の手順は変わらない）。
