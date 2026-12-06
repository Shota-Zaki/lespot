# Claude Code 向け入口

このリポジトリの共通ルールは[AGENTS.md](AGENTS.md)、共同開発の手順は[CONTRIBUTING.md](CONTRIBUTING.md)が正本です。下の読み込み指定で両方を読みます。

@AGENTS.md
@CONTRIBUTING.md

## Claude固有の注意

- Claudeはざき（Shota-Zaki）の作業を担当する。作業ブランチは`suzaki`だけを使い、新しいブランチを作らない。`noda`ブランチにはpushしない。
- 作業開始時に`git fetch origin`→`git switch suzaki`→`git merge origin/main`を行い、`origin/noda`と開いているPRが同じファイルを触っていないか確認する。

LeSpot の作業では、次を都度の確認なしで進めてよい。終わったら結果を報告する。

- `suzaki` での commit・push、`suzaki` → `main` の PR 作成
- CI が緑になった自分の PR のマージ
- 本番への反映（D1 のマイグレーション適用 → `npm run build && npx wrangler deploy` の順）と、公開URLでの確認

次は今までどおり、止めて確認する。

- 有料プランへの変更や課金が発生する設定
- 秘密情報（キー・トークン）の扱い
- データの削除、`data/` のスポット件数が減る変更、本番 D1 の行の削除
- `noda` など他人のブランチや PR への操作、force push、rebase
- コンフリクトで、どちらの変更を残すか判断できないとき
