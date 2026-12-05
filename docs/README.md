# LeSpot ドキュメント一覧

設計・運用情報の入口です。実装前に該当する正本を確認し、変更した振る舞いと設計書を揃えてください。

## いまの状態と作業ルール

- [AI_WORK_STATE.md](../AI_WORK_STATE.md)：最新の作業状態・確認結果
- [NEXT_WORK.md](../NEXT_WORK.md)：次に行う作業と保留事項
- [TASKS.md](../TASKS.md)：完了・未完了タスク
- [AGENTS.md](../AGENTS.md)：Repository共通ルール
- [CONTRIBUTING.md](../CONTRIBUTING.md)：共同開発の手順（ブランチ・PR・禁止事項）
- [GITHUB_SETTINGS.md](GITHUB_SETTINGS.md)：オーナーが行うGitHub保護設定
- [worklog/](worklog/README.md)：PRごとの作業記録
- [GEMINI.md](../GEMINI.md)：GeminiなどのAI共同作業ガイド

## プロダクトとアーキテクチャ

- [design.md](../design.md)：UI・画面構成・操作の正本
- [ARCHITECTURE.md](ARCHITECTURE.md)：システム境界と構成
- [DETAILED_DESIGN.md](DETAILED_DESIGN.md)：機能と実装の詳細設計
- [DATA_MODEL.md](DATA_MODEL.md)：スポット情報の型・公開範囲
- [API.md](API.md)：公開API・管理API

## データと運用

- [ADDING_SPOTS.md](ADDING_SPOTS.md)：スポットの追加手順（人・AI共通、`data/spots/`に1件1ファイル）
- [GEMINI_START.md](GEMINI_START.md)：Geminiと会話を始めるとき、最初に読ませるファイル（チャットでも使える）
- [GEMINI_SPOT_PROMPT.md](GEMINI_SPOT_PROMPT.md)：Geminiにスポット追加を頼むときに、そのまま貼る文面
- [DATA_OPERATIONS.md](DATA_OPERATIONS.md)：編集・検証・公開の手順
- [DB_OPERATIONS.md](DB_OPERATIONS.md)：Upstash Redisのバックアップ・管理
- [DATA_EVIDENCE.md](DATA_EVIDENCE.md)：公開データの根拠・権利・確認状況
- [DATA_CANDIDATES.md](DATA_CANDIDATES.md)：調査中の候補
- [OPERATIONS.md](OPERATIONS.md)：稼働点検・無料枠・バックアップ/復旧・障害時対応（Cloudflare）
- [VERCEL_DEPLOYMENT.md](VERCEL_DEPLOYMENT.md)：Vercel公開手順

## 品質・調査・意思決定

- [TEST_PLAN.md](TEST_PLAN.md)：テスト範囲と方法
- [VERIFICATION.md](VERIFICATION.md)：実行済み検証と未検証事項
- [DECISIONS.md](DECISIONS.md)：技術・運用の決定記録
- [REQUIREMENTS.md](REQUIREMENTS.md)：要求仕様（v3、2026-12-05ヒアリング反映）
- [FREE_MVP_STRATEGY.md](FREE_MVP_STRATEGY.md)：無料MVPの比較・採用理由
- [RESEARCH_AND_COSTS.md](RESEARCH_AND_COSTS.md)：外部サービス・料金・ライセンス調査
