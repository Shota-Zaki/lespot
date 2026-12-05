# Claude Code 向け入口

このリポジトリの共通ルールは[AGENTS.md](AGENTS.md)、共同開発の手順は[CONTRIBUTING.md](CONTRIBUTING.md)が正本です。下の読み込み指定で両方を読みます。

@AGENTS.md
@CONTRIBUTING.md

## Claude固有の注意

- Claudeはざき（Shota-Zaki）の作業を担当する。作業ブランチは`suzaki`だけを使い、新しいブランチを作らない。`noda`ブランチにはpushしない。
- 作業開始時に`git fetch origin`→`git switch suzaki`→`git merge origin/main`を行い、`origin/noda`と開いているPRが同じファイルを触っていないか確認する。
- pushやPR作成の前にユーザーへ確認する。mainへは直接pushしない。
