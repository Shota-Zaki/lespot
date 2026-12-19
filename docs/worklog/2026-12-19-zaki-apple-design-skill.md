# 2026-12-19 apple-design スキル（日本語版）の追加

## やったこと

- クラウドの Claude Code でも使えるように、`.claude/skills/apple-design/` を追加した。
- 原典は https://github.com/emilkowalski/skills の `apple-design`（MIT License。`LICENSE` を同じフォルダーに置いた）。全文を日本語にし、和文の文字組み、日本語入力、UI文言の指針を加えた。
- アプリのコード、データ、画面は変えていない。UI設計の正本は今までどおり `design.md`。

## 検証結果

- `npm ci`：成功
- `npm run check`：成功（型・Lint・整形・テスト・ビルド）
- E2E：NOT_RUN（アプリの変更なし）

## 残り作業

- なし
