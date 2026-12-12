# GitHub側の保護設定（オーナーが手で行う）

リポジトリのファイルだけでは「mainへの直接push」や「CIが赤いままのマージ」を止められません。
次の設定はオーナー（Shota-Zaki）がGitHubの画面で行います。

## 1. ラベルを作る

Issues → Labels → New label

- 名前：`allow-removal`
- 説明：ファイル削除・スポット削除・過去の版への巻き戻しを意図して行うPR

## 2. mainを保護する（Rulesets）

Settings → Rules → Rulesets → New ruleset → New branch ruleset

- Ruleset name：`protect-main`
- Enforcement status：Active
- Bypass list：Repository admin（オーナーが自分のPRをマージするため）
- Target branches：Add target → Include default branch
- 有効にするルール
  - Restrict deletions
  - Block force pushes
  - Require a pull request before merging
    - Required approvals：1
    - Require review from Code Owners：オン
    - Dismiss stale pull request approvals when new commits are pushed：オン
  - Require status checks to pass
    - Require branches to be up to date before merging：オン
    - 追加するチェック：`削除・巻き戻し・ブランチの確認`、`npm run check`（PRで一度CIが動いた後に候補へ出ます）
    - E2E は4つのシャードに分かれ、チェックの名前は `E2E（Playwright） 1/4`〜`E2E（Playwright） 4/4` です。E2E も必須にするときは4つとも追加します（シャードの数を変えたら名前も変わります）

## 3. 作業ブランチを保護する

同じ画面でもう1つ作ります。

- Ruleset name：`protect-work-branches`
- Target branches：`suzaki`、`noda`
- 有効にするルール：Restrict deletions、Block force pushes

## 4. その他

- Settings → General → Pull Requests：「Always suggest updating pull request branches」をオン
- 共同開発者の権限はWrite（Admin・Maintainにしない）

## 注意：非公開リポジトリの場合

GitHubのドキュメントでは、Rulesets・保護ブランチを非公開リポジトリで使うにはGitHub Pro以上が必要です（無料プランは公開リポジトリのみ）。
無料プランのままの場合はルールが保存できないか効かないため、次で代わりにします。

- CIの`PR check`は無料プランでも動きます。赤いPRはマージしません。
- mainへのマージはオーナーだけが行う運用にします（AGENTS.md・CONTRIBUTING.mdに記載済み）。
