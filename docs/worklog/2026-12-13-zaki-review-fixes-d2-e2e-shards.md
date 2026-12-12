# 改善案 D2：CI の E2E を4つのシャードに分けて同時に流す

日付：2026-12-13　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

## やったこと

- `.github/workflows/pr-check.yml` の `e2e` ジョブだけを変えた（`guard`・`check` は変えていない）。
  - `strategy.matrix.shard: [1, 2, 3, 4]`、`fail-fast: false`（1つが落ちても残りは最後まで流す）。
  - E2E の行を `npx playwright test --reporter=line --shard=${{ matrix.shard }}/4` に。
  - ジョブ名を `E2E（Playwright） ${{ matrix.shard }}/4` に（チェックの名前は `E2E（Playwright） 1/4`〜`4/4`）。
  - 失敗時の成果物の名前を `playwright-test-results-${{ matrix.shard }}` に（`upload-artifact@v4` は同じ名前を2回上げられないため）。
  - `timeout-minutes` を 25 → 15 に。`runs-on` は `ubuntu-latest` のまま。
- `docs/TEST_PLAN.md`：CI の表の `e2e` の行をシャードの形に合わせた（Prettier で表の幅がそろい、表の5行が差分に出る）。
- `docs/GITHUB_SETTINGS.md`：必須チェックの説明に、E2E のチェック名がシャードごとになること（必須にするなら4つとも足す）を1行足した。必須チェックの指定（guard と check）は変えていない。
- `playwright.config.ts` は変えていない（workers も既定のまま。計画の Q1 の既定どおり、workers の増加と skip の整理はしない）。
- 挙動：画面・テストの中身は変えていない。

## 確かめたこと

### 開始時の確認

- `git fetch origin` → `git diff --name-only origin/main...origin/noda`：0件。
- `gh pr list --state open`：#77（suzaki 自身。`src/lib/` と作業記録だけ）だけ。`.github/` を触る相手の PR・ブランチなし。
- ブランチの切り替え・`git merge origin/main` は指揮役の指示で行っていない（HEAD `5a608dc` の上に1つ commit）。

### シャードの件数（手元）

- `npx playwright test --list`：`Total: 1923 tests in 45 files`。
- `npx playwright test --shard=N/4 --list`：1/4 = 481、2/4 = 481、3/4 = 481、4/4 = 480。合計 1,923。
- 4つの一覧（`[プロジェクト] › ファイル:行:列 › 題`の行）をまとめて並べ替え、全件の一覧と比べた：重複 0、差分 0 行（4つの和集合が全件と一致）。
- 実際に流した（`npm run build` 済み、24 論理コア、workers は既定の 12）：

| シャード |  passed |   skipped | failed | 時間 |
| -------- | ------: | --------: | -----: | ---: |
| 1/4      |     383 |        98 |      0 | 76秒 |
| 2/4      |     160 |       321 |      0 | 63秒 |
| 3/4      |     225 |       256 |      0 | 92秒 |
| 4/4      |     129 |       351 |      0 | 51秒 |
| 計       | **897** | **1,026** |      0 |      |

- 合計は前と同じ（897 passed / 1,026 skipped / 0 failed）。
- 気づいた点：シャードは件数で割られるので、passed の数は 129〜383 とかたよる（skip が多い narrow・mobile の件数が後ろのシャードに集まるため）。手元の時間は 51〜92秒。CI の1シャードの時間は、前の E2E 16分51秒（2 workers）を手元の時間の比（最大 92/282 = 33%）か passed の比（最大 383/897 = 43%）で割ると、**推測で 5.5〜7.2分＋準備 約1.5分**。12分（完了条件 D2-3）と 15分の上限には収まる見込み。実際の時間は PR の CI で測る。

### ワークフローの検査

- YAML の構文：作業用ディレクトリ（scratchpad。リポジトリの `package.json` には足していない）に `yaml@2.8.1` を入れて `parseDocument` → エラー 0。`jobs` は `guard`・`check`・`e2e` の3つ、`e2e` の `strategy`・`--shard`・成果物の名前が意図どおりに読めることを確かめた。
- actionlint：**NOT_RUN**（手元に無く、Docker で動かす操作が権限で止められた）。
- `npx prettier --check`（`npm run check` の `format:check`）で `pr-check.yml` も通る。
- `git diff`：`e2e:` の節の外の差分は 0 行（完了条件 D2-4）。

### 影響の確認

- 失敗時の記録：成果物の名前にシャードの番号が入るので、2つ以上のシャードが落ちても名前がぶつからない。`trace: 'retain-on-failure'` のトレースは各シャードの `test-results/` に入る。
- 必須チェック：`gh api repos/Shota-Zaki/lespot/branches/main/protection` は 404（Branch not protected）、`gh api repos/Shota-Zaki/lespot/rulesets` は `[]`。いまは必須チェックが無いので、E2E のジョブ名が変わっても止まるものは無い。`docs/GITHUB_SETTINGS.md` の必須の候補も guard と check だけ。
- `scripts/pr-guard.ts`・`guard`・`check` ジョブ：ジョブ名・中身とも変えていない。リポジトリの中で `E2E（Playwright）`・`playwright-test-results` の名前を参照しているのは、ワークフロー自身と過去の作業記録・`NEXT_WORK.md` の記録の文だけ（スクリプトからの参照なし）。
- `concurrency`（PR ごと、`cancel-in-progress: true`）はワークフロー全体に効くので、新しい push で4つのシャードがまとめて取り消される（前と同じ動き）。

### 出典（GitHub の公式文書。2026-12-13 に `gh api` で github/docs リポジトリの原稿を読んだ）

- 同時に動かせるジョブ数：「Actions limits」（`content/actions/reference/limits.md`、最終更新の commit `6946b3e`・2026-11-12）の「Job concurrency limits for GitHub-hosted runners」の表で、Standard GitHub-hosted runner・Free は **Total concurrent jobs 20**。1回の PR で動くのは guard・check・E2E 4つの計6ジョブで、20 に収まる。同じ表で matrix は1回の実行で最大 256 ジョブ、GitHub ホストのジョブの実行時間の上限は 6時間。https://docs.github.com/en/actions/reference/limits
- 無料と性能：「GitHub-hosted runners」の表の原稿（`data/reusables/actions/supported-github-runners.md`、commit `524f421`・2026-11-16）で、公開リポジトリの標準ランナーは「free and unlimited」、Linux（`ubuntu-latest`）は CPU 4・メモリ 16 GB。https://docs.github.com/en/actions/reference/runners/github-hosted-runners
- 公開リポジトリであること：`gh repo view Shota-Zaki/lespot --json visibility` → `PUBLIC`。
- 成果物の名前：`actions/upload-artifact` の README（「In matrix scenarios, be careful to not accidentally upload to the same artifact … name the artifact with a prefix or suffix from the matrix」「Artifacts created by upload-artifact@v4 are immutable」）。https://github.com/actions/upload-artifact
- `fail-fast`：「Running variations of jobs in a workflow」（`content/actions/how-tos/write-workflows/choose-what-workflows-do/run-job-variations.md`）の `jobs.<job_id>.strategy.fail-fast` の説明。
- 公式サイトをブラウザで開いての確認は NOT_RUN（ブラウザのツールが無い。上は同じ文書の原稿を GitHub の API で読んだもの）。

### コマンドと結果

- `npm ci`：終了コード 0。
- `npm run check`：終了コード 0（vitest 65ファイル 3,106件 通る、vite build 成功）。
- `npx playwright test --shard=N/4 --reporter=line`（N=1〜4）：上の表。4つとも終了コード 0。
- 全件を1回で流す `npx playwright test`：NOT_RUN（4つのシャードを流したことで全件を1回ずつ流している）。

### 完了条件

- D2-1：`matrix`・`--shard=${{ matrix.shard }}/4`・`fail-fast: false`・成果物の名前にシャードの番号 → 満たす。
- D2-2：`--list` の合計 1,923（重複・漏れなし）→ 満たす。
- D2-3：CI の4つの E2E ジョブの成功と時間 → **NOT_RUN**（PR 未作成。PR を出した後に、4つの時間とジョブ全体の壁時計をここに足す）。
- D2-4：`runs-on: ubuntu-latest` のまま、`e2e:` の外の差分 0 行 → 満たす。
- G1：満たす。G2：失敗 0、897 / 1,026（シャードの合計）。G5：vitest 3,106件・`--list` 1,923件（前と同じ）。G6：この記録。G7：追加行に `waitForTimeout` なし。
- G3・G4（この commit の分）：削除なし、変更4ファイル（`.github/workflows/pr-check.yml`・`docs/TEST_PLAN.md`・`docs/GITHUB_SETTINGS.md`・この記録）。`.github/` はこの commit だけ。`origin/main...HEAD` 全体には、まだ push していない前の commit（改善案 C・D1）が入っているので、PR の単位で改めて判定する。

## 残り

- PR を出した後、CI の4つの E2E ジョブの時間と、ジョブ全体の壁時計を書き足す（D2-3）。
- シャードの passed の数がかたよる（383〜129）。1/4 が12分を超えるようなら、別の PR でシャードの数か分け方を見直す。
- 気づいたが直していないこと：`pr-check.yml` の2行目のコメント「非公開リポジトリでは … 月2,000分」は、公開の今と合っていない（計画の Q6、D2 の目的の外）。
- `TASKS.md`・`NEXT_WORK.md`・`AI_WORK_STATE.md` は、この commit では変えていない（改善案 C・D1 の commit と同じ扱い。PR を出すときにまとめて記録する）。
