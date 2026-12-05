## 何を変えたか

<!-- 1つのPRは1つの目的。1〜3行で -->

## 確認したこと

- [ ] 自分の固定ブランチ（ざき：`suzaki`／共同開発者：`noda`）からのPRである
- [ ] 作業前とPR作成前に `git merge origin/main` で最新のmainを取り込んだ
- [ ] GitHub画面の「Add files via upload」やファイル丸ごとの置き換えを使っていない
- [ ] 関係ない整形・別機能を混ぜていない
- [ ] `package.json`を変えた場合、`package-lock.json`も一緒に更新した
- [ ] `docs/worklog/`に作業記録を追加した

## 削除したもの

<!-- ファイルの削除、data/ のスポットの削除・件数減少があれば理由を書き、allow-removal ラベルを付ける。なければ「なし」 -->

なし

## テスト結果

<!-- 実行したコマンドと結果。実行していないものは NOT_RUN -->

- `npm ci`：
- `npm run check`：
