# 2026-12-05 suzaki：実装役・レビュー役のサブエージェント追加

## やったこと

- Claude Code のサブエージェントを2つ追加した。
  - `.claude/agents/implementer.md`：実装役。suzaki ブランチで実装・検証・作業記録まで行う。push・PR作成前にユーザーへ確認し、マージはしない。
  - `.claude/agents/reviewer.md`：レビュー役。main との差分を AGENTS.md・CONTRIBUTING.md・要件書に照らして確認し、重大／要修正／軽微で報告する。ツールは Read・Grep・Glob・Bash だけで、編集はしない。
- 運用の流れ：implementer で実装 → reviewer でレビュー → implementer で修正 → 指摘がなくなるまで繰り返す → オーナーがマージ。
- オーナーの判断で、開いている PR #8 に含めて提出する。

## 検証

- `npm ci`：NOT_RUN（GitHub API からの追加のため）
- `npm run check`：NOT_RUN（コードの変更なし。Markdown のみ）
- Claude Code デスクトップアプリでのサブエージェント認識：NOT_RUN

## 残り作業

- デスクトップアプリで `/agents` を開き、implementer と reviewer が表示されるか確認する。
- 次の作業で implementer → reviewer の流れを試し、指示文を調整する。
