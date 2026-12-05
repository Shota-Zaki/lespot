# 共同開発ルール（人・AI共通）

LeSpotは複数の人とAI（Claude、Geminiなど）で同時に開発しています。
このファイルは「変更がぶつからない・消えない」ための手順の正本です。
AIへの共通指示は[AGENTS.md](AGENTS.md)、AI別の入口は[CLAUDE.md](CLAUDE.md)と[GEMINI.md](GEMINI.md)です。

## 1. ブランチ

| 人                           | 使うAI | 作業ブランチ（固定） |
| ---------------------------- | ------ | -------------------- |
| ざき（Shota-Zaki、オーナー） | Claude | `suzaki`             |
| rikNoda2525                  | Gemini | `noda`               |

- 作業ブランチは人ごとに固定です。**毎回新しいブランチを作らず、自分のブランチを使い続けます。**
- 他の人のブランチにはpushしません。
- `main`へは直接Commit・pushしません。変更は必ず「自分のブランチ → `main`」のPull Request（PR）で入れます。
- force push（`git push -f`）、`main`での`rebase`、履歴の書き換えはしません。

## 2. 作業の流れ（毎回この順番）

```sh
# 1) 最新を取ってくる
git fetch origin
git switch suzaki            # rikNoda2525 は noda
# 2) 自分のブランチに最新の main を取り込む（rebaseではなくmerge）
git merge origin/main
# 3) 編集・確認
npm ci
npm run check
# 4) Commit して自分のブランチへ push
git add <変更したファイル>
git commit -m "feat: 何をしたかを1行で"
git push origin suzaki
# 5) GitHubで suzaki → main のPRを作る
```

- 作業を始める直前と、PRを作る直前の2回、`git merge origin/main`をします。
- PRがmainに入ったら、次の作業の前にもう一度`git merge origin/main`をします。
- コンフリクトが出たら、[5. コンフリクトが起きたら](#5-コンフリクトが起きたら)に従います。

## 3. やってはいけないこと

- **GitHubの画面の「Add files via upload」でファイルを上げない。**
  手元の古いコピーで新しいファイルを上書きし、他の人の変更やデータを消してしまいます（2026-12-05のPR #2で、駅ベンチ3件・OSMベンチ15件・タスク10件分が消えました）。
- 手元やAIチャットに残っている古いファイルを、丸ごと貼り付けて置き換えない。必ず`git fetch`で取ってきた最新のファイルを編集する。
- GitHubの画面で直接編集するのは、1ファイルの小さな修正だけにする。その場合も自分のブランチ上で行い、PRで入れる。
  - スポットの新規追加は例外で、自分のブランチの`data/spots/`に「Add file」→「Create new file」で新しいファイルを作ってよい（[docs/ADDING_SPOTS.md](docs/ADDING_SPOTS.md)の方法A）。既存のファイルは上書きされないため。
- 1つのPRに関係ない変更（整形だけの変更、大量の名前変更、別機能）を混ぜない。
- 秘密情報（キー、トークン、`.env`）、`imports/`のCSVをCommitしない。

コマンドに慣れていない人は、[GitHub Desktop](https://desktop.github.com/)を使うと上の手順をボタンで行えます（Fetch origin → Branch → Update from main → Commit → Push origin → Create Pull Request）。

## 4. PRのルール

- 1つのPRは1つの目的にします。目安は変更ファイル20個以内です。
- PRの本文は[テンプレート](.github/pull_request_template.md)に沿って書きます。
- 次はPRに必ず理由を書き、`allow-removal`ラベルを付けます（付けないとCIが失敗します）。
  - ファイルの削除
  - `data/`のスポットの削除・件数の減少
  - ファイルを過去の版と同じ内容に戻すこと（古いコピーでの上書きをCIが検出します）
- CI（`PR check`）が緑になってからmainへ入れます。CIは型・Lint・整形・テスト・ビルド（`npm run check`）と、上の削除・巻き戻し・作業ブランチ・「Add files via upload」の確認（`npm run pr:guard`）を行います。
- `main`へのマージはオーナー（ざき）が確認してから行います。

## 5. コンフリクトが起きたら

1. 相手の変更を黙って消さない。両方の変更を残すのが基本です。
2. どちらを残すか判断できないときは、そこで止めて相手かオーナーに聞く。AIは自分で判断して片方を消さない。
3. 解決したら`npm run check`を通してからpushする。

## 6. 同じファイルを同時に触らない

ぶつかりやすいファイルは次のとおりです。編集する前に、相手のブランチ（`origin/noda`、`origin/suzaki`）やPRで同じファイルを触っていないか確認します。

- `AGENTS.md`、`CLAUDE.md`、`GEMINI.md`、`CONTRIBUTING.md`、`.github/`
- `data/`（スポットデータ）
- `package.json`、`package-lock.json`
- `src/app/App.tsx`、`design.md`
- `AI_WORK_STATE.md`、`NEXT_WORK.md`、`TASKS.md`

依存パッケージを変えたときは、`package.json`と`package-lock.json`を必ず一緒にCommitします（`npm install`後の両方）。

## 7. 作業記録

全員が同じファイルの末尾に書き足すとコンフリクトになるため、作業記録はPRごとに新しいファイルで残します。

- 場所：`docs/worklog/YYYY-MM-DD-<名前>-<内容>.md`（例：`docs/worklog/2026-12-05-noda-survey-ui.md`）
- 書くこと：やったこと、検証結果（実行したコマンドと結果、未実施はNOT_RUN）、残り作業
- `TASKS.md`・`NEXT_WORK.md`・`AI_WORK_STATE.md`は、自分が担当する行・節だけを変更し、他の人の記述は消さない。

## 8. GitHub側の設定（オーナーが手で行う）

[docs/GITHUB_SETTINGS.md](docs/GITHUB_SETTINGS.md)を参照してください。
