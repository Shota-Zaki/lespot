# LeSpot Agent Rules

対象：Shota-Zaki/lespot（2026-12-05時点で suzaking/lespot から移転済み）。複数の人とAIで共同開発している。mainへの直接Commit・pushは禁止し、変更は人ごとの固定ブランチからPull Requestで入れる（下の「共同開発ルール」と[CONTRIBUTING.md](CONTRIBUTING.md)）。他Repositoryのwork運用を持ち込まない。

## 正本・開始手順

最新ユーザー指示 > 承認済み決定 > docsの対象仕様 > タスク。要件の正本は`docs/REQUIREMENTS.md`（v3、2026-12-05）。2026-10-21に実装・ローカル検証・GitHub反映が許可された。以前の設計のみという制限は終了。本番公開・サービス接続・課金は別承認。

AGENTS → AI_WORK_STATE → NEXT_WORK → TASKSと対象設計を読む。開始時にWork Unit、変更対象、検証、承認ゲートを短く宣言。完了・未検証・次作業を正本へ記録する。GeminiなどのAI協働者はGEMINI.mdを入口として読む。内容が異なる場合はAGENTS.mdを優先する。

## 実装・データ

- React/Vite/TypeScript strict、MapLibre GL JS＋OpenFreeMapを使用。地図スタイルは自前の`public/map-style.json`（OpenFreeMap brightを`npm run map:style`で変換。地名・施設・建物・公園・水・陰影あり、駐車場とバス停なし。2026-12-06決定）。写真管理・解析SDKは追加しない。
- 公開先・サーバーは Cloudflare Workers（画面配信とAPI）＋ D1、ログインは Better Auth 等で Google / LINE（2026-12-05決定。同日 `https://lespot.zakkolab.com/` で公開済み。構成は`docs/CLOUDFLARE.md`、運用は`docs/OPERATIONS.md`）。スポットは空のD1への初期投入（`data/bootstrap-spots.json`。公開時は`data/spots/`と同じ25件）で入れた。旧構成（Vercel Functions ＋ Upstash Redis）のコード（`api/`・`server/`・`server.ts`・`vercel.json`）と文書（`docs/VERCEL_DEPLOYMENT.md`・`docs/DB_OPERATIONS.md`）は旧サイト用に残してあり、オーナーが旧サイトの停止を決めるまで消さない（消すときは共同開発ルールの`allow-removal`）。旧サイトを止める時期はオーナーの判断待ち。
- 運用は無料枠の範囲に限る。有料プランへの変更や課金が発生する設定は別承認。
- ログイン・口コミ・利用者投稿（投稿者を除く3アカウントの確認、または運営者の承認1件で公開）・広告は要件書v3で採用済み。混み具合機能は削除済み（I-24）で、作り直さない。チャット機能は作らない（2026-12-05決定。画面のボタンと関連コードは削除済み）。
- CSS Modules、共通トークン、純粋検索関数、境界検証を維持する。重複・過剰な抽象化を避ける。
- unknownや期限切れを無料・設備あり・利用可としない。区画の利用条件を施設全体から推測しない。
- 本番データは出典・確認日・権利・場所・利用条件を確認する。fixtureはtestsだけ。本番DB（D1。旧サイトではRedis）への合成データ混入を拒否する。
- Googleの写真・口コミ・施設情報を無断取得しない。Maps URLsは外部リンクだけ。
- GPSは許可時のメモリだけ。URL、ログ、ストレージ、外部経路のoriginへ書かない。
- `npm run check` と本番ビルド対象のE2Eを実行。環境制約はBLOCKED/NOT_RUNとして記録し、成功と書かない。
- 依存は安定版・互換性・ライセンスを確認しexact固定。秘密情報やimportsのCSVをCommitしない。

## 共同開発ルール（2026-12-05、全員・全AI必須）

手順の正本は[CONTRIBUTING.md](CONTRIBUTING.md)。AIは作業前に必ず読み、次を守る。

- 作業ブランチは人ごとに固定：ざき（Claude）は`suzaki`、rikNoda2525（Gemini）は`noda`。新しいブランチを毎回作らない。他人のブランチにpushしない。
- 作業開始前とPR作成前に`git fetch origin`→自分のブランチで`git merge origin/main`。rebase・force push・履歴の書き換えをしない。
- mainへ直接Commit・pushしない。自分のブランチ→mainのPull Requestだけで入れる。マージはオーナーが行う。
- GitHub画面の「Add files via upload」や、古いコピーでのファイル丸ごと置き換えをしない。必ずgitで取得した最新ファイルを部分編集する。
- 1PR1目的。無関係な整形・大量リネーム・別機能を混ぜない。
- ファイル削除や`data/`のスポット件数減少は、PRに理由を書き`allow-removal`ラベルを付ける（CIが確認する）。
- コンフリクト時は相手の変更を黙って消さない。どちらを残すか判断できなければ止めて人に聞く。
- 相手のブランチやPRが触っているファイルを同時に編集しない（CONTRIBUTING.mdの「ぶつかりやすいファイル」）。
- 作業記録はPRごとに`docs/worklog/`へ新規ファイルで残す。`TASKS.md`・`NEXT_WORK.md`・`AI_WORK_STATE.md`は自分の担当行・節だけ変更し、他人の記述を消さない。
- PR前に`npm ci`と`npm run check`を実行し、結果をPRに書く。未実施はNOT_RUNと書く。

公開、Repository公開化、Paid化、新サービス接続を無断で行わない。可逆な実装・テスト・文書更新は継続する。

2026-10-24：ユーザーがVercelでの公開を指定（Vercel Hobby）。
2026-12-05：広告掲載のため、Vercel Hobby（個人・非商用のみ）から Cloudflare の無料プランへ移行する方針に変更。公開意向を再質問しない。有料変更・不要な全Repositoryアクセスは追加しない。
2026-12-05：Cloudflare Workers ＋ D1 で `https://lespot.zakkolab.com/` を公開（`docs/worklog/2026-12-05-zaki-cloudflare-launch.md`）。旧サイト（Vercel の `lespot-lac.vercel.app`、Google AI Studio の `lespot.ai.studio`）を止める時期はオーナーの判断待ち。

検証済み範囲と未完了は`docs/worklog/`の作業記録と担当分のTASKS、NEXT_WORK、AI_WORK_STATEに残し、`/continue Shota-Zaki/lespot` で復元可能にする。

進捗の確認・表示を頼まれたら、毎回`TASKS.md`と`NEXT_WORK.md`を直接読み、必要に応じて`AI_WORK_STATE.md`も参照して回答する。これらは正本として保ち、進捗を表示するためだけに変更したり、`TASKLIST.md`などの別コピーを作成・維持したりしない。このルールはGemini／Google AIなど他の協働AIにも適用する。

## UI設計の正本（2026-10-24更新）

デザイン、レイアウト、インタラクションはリポジトリ直下の`design.md`を正本とする。地図は自前スタイル（bright ベース、駐車場・バス停なし。`docs/DECISIONS.md` 2026-12-06）。GPSは許可制・非永続化。施設の唯一の正本は本番DB（Cloudflare D1。2026-12-05の公開より前はUpstash Redisで、いまは旧サイト用）とし、更新時にDBを初期スナップショットで上書きしない。管理APIの認証・入力検証を維持する。
