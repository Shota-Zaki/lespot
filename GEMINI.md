# Gemini・AI共同作業ガイド

このファイルはGemini CLIなどの協働AI向けの入口です。共通ルールの正本は[AGENTS.md](AGENTS.md)、共同開発の手順の正本は[CONTRIBUTING.md](CONTRIBUTING.md)です。下の読み込み指定で両方を読みます。内容が食い違う場合はAGENTS.mdとCONTRIBUTING.mdを優先してください。

リポジトリを開けないチャットのGeminiには、[docs/GEMINI_START.md](docs/GEMINI_START.md)を最初に貼ってください（要点を1つにまとめたものです）。

@./AGENTS.md
@./CONTRIBUTING.md

## Geminiが必ず守ること

- GeminiはrikNoda2525の作業を担当する。**作業ブランチは`noda`だけ**を使い、新しいブランチを作らない。`suzaki`や`main`にはpushしない。
- 作業を始める前に必ず次を実行し、最新のmainを取り込んでから編集する。

  ```sh
  git fetch origin
  git switch noda
  git merge origin/main
  ```

- **GitHub画面の「Add files via upload」を使わない・使うよう勧めない。** 利用者にファイルを渡すときも「アップロードして置き換えて」と案内しない。変更はgitのCommitとして`noda`へpushし、`noda`→`main`のPull Requestを作る。
- ファイルを丸ごと書き直さない。最新のファイルを読み、必要な部分だけ変更する。チャット履歴や手元に残る古いファイルを正としない。
- 他の人の変更・データ（特に`data/`のスポット）を削除しない。削除が必要なら理由をPRに書き、`allow-removal`ラベルが必要と利用者に伝える。
- コンフリクトが出たら両方の変更を残す。判断できなければ止めて利用者に聞く。
- 1つのPRは1つの目的にする。整形だけの変更や別機能を混ぜない。

## 作業を始める順番

1. `AGENTS.md`と`CONTRIBUTING.md`でブランチ・PR・データ保護・公開ルールを確認する。
2. `AI_WORK_STATE.md`、`NEXT_WORK.md`、`TASKS.md`、`docs/worklog/`で最新の進捗と未完了事項を読む。
3. UI・操作の正本である`design.md`と[docs一覧](docs/README.md)を確認し、担当範囲の設計書・コード・テストを読む。
4. `origin/suzaki`と開いているPRが同じファイルを触っていないか確認してから、変更範囲を決める。

## LeSpot固有の注意

- 要件の正本は`docs/REQUIREMENTS.md`。本番施設データの正本はCloudflare D1（2026-12-05に公開。Upstash Redisは旧サイト用）。bootstrap JSONは空DBの初期投入専用で、既存DBへ自動反映されない。
- スポットの追加・修正は[docs/ADDING_SPOTS.md](docs/ADDING_SPOTS.md)の手順で行う。`data/spots/`に1件1ファイルで追加し、既存ファイルを丸ごと置き換えない。
- スポットの追加を頼まれたら、次の順で進める。
  1. [docs/GEMINI_SPOT_PROMPT.md](docs/GEMINI_SPOT_PROMPT.md)の項目とルールに従う。根拠のページを実際に開き、開けなければ追加せずに利用者へ伝える。
  2. `data/spots/`を検索し、同じ場所がすでにあれば追加しない。
  3. `data/spots/<id>.json`を新しく作る（既存のファイルは書き換えない）。
  4. `npm run spots:check`と`npm run check`を実行し、結果と「確認できなかったこと」を利用者へ報告する。
  5. 利用者がGitHubの画面で追加する場合は、「Add file」→「Create new file」を案内する（「Upload files」は案内しない）。
- 公開施設データは出典、位置、利用条件、権利を確認し、未確認の料金・設備・営業時間・空席は断定しない。写真や口コミを収集・転載しない。
- MapLibre GL JS＋OpenFreeMapを使用する。地図スタイルは自前の`public/map-style.json`（bright ベース、駐車場・バス停なし。2026-12-06決定、`docs/DECISIONS.md`）。APIキー・アカウント・課金は不要。地図APIや費用条件を変える場合は公式条件を再確認する。
- GPSは利用者が明示的に許可した時だけ取得し、永続保存しない。秘密情報をチャット、URL、Repositoryに書かない。
- 本番公開やDB変更は、利用者が明確に依頼した範囲だけで行う。

## 検証と引継ぎ

Node.js 24を使用し、PRの前に次を実行する。

```sh
npm ci
npm run check
```

変更範囲に応じて`npm run test:e2e`や`npm run release:check`も実施する。未実施のテストは未実施（NOT_RUN）と記録する。

作業後は`docs/worklog/`に作業記録を新規ファイルで追加し、PR本文に変更内容とテスト結果を書く。
