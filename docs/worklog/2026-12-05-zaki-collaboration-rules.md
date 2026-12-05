# 共同開発ルールの整備（2026-12-05、ざき／Claude）

## やったこと

- 人ごとの固定ブランチ（ざき：`suzaki`、rikNoda2525：`noda`）とPR運用を`CONTRIBUTING.md`に定めた。
- `AGENTS.md`の「main直接Commit運用」を廃止し、共同開発ルールの要点を追加した。
- `CLAUDE.md`（Claude Code用）を新設し、`GEMINI.md`をGemini CLIが`AGENTS.md`・`CONTRIBUTING.md`を読み込む形に書き直した。
- PRテンプレート、CODEOWNERS、`PR check`ワークフローを追加した。
- `scripts/pr-guard.ts`（`npm run pr:guard`）で、「Add files via upload」のCommit、ファイル削除、過去の版への巻き戻し、スポット件数の減少、固定ブランチ以外からのPRを検出する。
- オーナーが手で行うGitHub保護設定を`docs/GITHUB_SETTINGS.md`にまとめた。

## 検証

- `node scripts/pr-guard.ts f42c359 52b8967 --branch noda`（PR #2の再現）：失敗として検出。アップロードCommit4件、巻き戻し12ファイル、スポット18件の消失を表示。
- このブランチ自体の`pr:guard`と`npm run check`の結果はPR本文に記載。

## 残り

- オーナーによるGitHub設定（`docs/GITHUB_SETTINGS.md`）。
- 共同開発者への周知（`noda`ブランチを最新mainに合わせてから作業を再開する）。
