# 2026-12-12 ざき：設計の文書を今の構成に合わせる（I-23 文書整合・2本目）

文書だけの変更です。プロダクトコード・テスト・設定・データは変えていません。本番への反映（デプロイ・D1 のマイグレーション）はありません。1本目は `docs/worklog/2026-12-07-zaki-docs-sync.md`。

## やったこと

いまのコード（`wrangler.jsonc`・`worker/`・`src/`・`migrations/`・`package.json`・`playwright.config.ts`・`.github/workflows/pr-check.yml`）を読み、設計の文書の本文を、Cloudflare Workers ＋ D1 の構成に合わせました。前の構成（Vercel ＋ Upstash Redis・静的JSON・道路だけの地図）の記述は消さず、各ファイルの「旧構成」「旧い記述」などの節に記録として残しました。

| ファイル                   | 変更                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/ARCHITECTURE.md`     | 2026-12-07 の注記を外し、今の構成（図、部分ごとの表、スポットの公開・編集の流れ、利用者の機能、D1 のテーブル、地図と検索、GPS、ローカルで動かす方法、CI、ファイルストレージ）を書いた。編集の流れに `npm run data:register:d1`（2026-12-12）と管理 API の本文2MBを入れた。前の本文は「旧構成（2026-12-05 まで）」の節へ移し、見出しに「旧構成の」を付けた |
| `docs/API.md`              | 題を「API」にし、共通の決まり（エラーの形、キャッシュ、管理キー、ログインの確かめ方）、`GET /api/spots`、`GET/PUT /api/admin/spots`（確かめる順番と応答。413 の上限 2,000,000）、ログイン、利用者の機能を書いた。口コミ・投稿の一覧は CLOUDFLARE.md の表を正本として参照。前の本文は「旧：静的データ配信契約」の節に残した                                |
| `docs/DATA_MODEL.md`       | 「保存先（2026-12-05 から。Cloudflare D1）」の節（`dataset_meta`・`spots` の列、初期投入、`data:register:d1`）を足した。表の後に、表に無い任意の項目（`accessNote`・`seatDetail`・`amenities`・`photos` など）を追記。「現行Redis」「過去のD1テーブル」「初期掲載2件」の3か所に時点の注を付け、2026-10-24 の節を「旧サイトの記録」とした                  |
| `docs/DETAILED_DESIGN.md`  | 「状態」（GPS の高精度→低精度の取り方と `watchPosition`、地図は最初から読み込む）と「地図」（自前の `public/map-style.json`、`customAttribution`、初期表示の5件・ズーム13〜16、ピンの読み上げ名と押せる範囲）を書き直した。置き換えた前の文は末尾の「旧い記述」に残した                                                                                   |
| `docs/TEST_PLAN.md`        | 「現行の構成でのテスト」（Worker を `node:sqlite` の D1 相当で呼ぶテスト、登録スクリプト・点検のテスト、旧構成の `tests/database.test.ts`、Playwright の配信と差し替え）と「CI」（`guard`・`check`・`e2e` の3ジョブ、PR #54）を足した。前からの表と段落は残し、published.spec.ts と `npm run check` の段落に注を付けた                                    |
| `docs/DECISIONS.md`        | 「2026-12-05 公開先を Cloudflare Workers ＋ D1 へ移す」の節を、2026-12-06 の節の前に追記（決定・理由・公開URL・無料の範囲・データ・旧サイト）                                                                                                                                                                                                             |
| `design.md`                | 「Technology and privacy」の3行（Vercel Functions・Upstash Redis → Cloudflare Workers ＋ D1。前の文は同じ行に残した）、「Verification」の1行（`npm run check:live` と CI の E2E）、「Viewport search」「Limitations」の Redis の言葉を D1 に。UI の決まりは変えていない                                                                                   |
| `docs/README.md`           | I-23 の残りを書いた段落を、今回直したファイルと、まだ前の構成の記述が残るファイルに書き換えた                                                                                                                                                                                                                                                             |
| `docs/CLOUDFLARE.md`       | 構成の表の `worker/index.ts` の行に、PUT の本文2MB（2026-12-12）とほかの `/api/*` の渡し先を追記（Prettier で表の幅がそろい直った）                                                                                                                                                                                                                       |
| `TASKS.md`・`NEXT_WORK.md` | ざき担当の I-23 の行と、候補1 の行だけ                                                                                                                                                                                                                                                                                                                    |

## 未確認として残したこと

- `photos` の置き場所（Spot のスキーマに項目はあるが、R2 などは使っていない）。`docs/ARCHITECTURE.md`・`docs/DATA_MODEL.md` に「未確認」と書いた。
- ピンの読み上げ名から番号を外した時期（`docs/DETAILED_DESIGN.md` の「旧い記述」）。
- `design.md` の 2026-12-06 の節は「Remove parking and bus stops (bus terminals stay)」だが、`docs/DECISIONS.md` の 2026-12-06 の追加決定ではバスターミナル（`class: bus`）も消す。UI の決まりなので今回は直していない（直すならオーナーの確認のうえで別のPR）。
- CI の `e2e` ジョブ（PR #54）は、この記録を書いた時点で main にまだ入っていない（`suzaki` にある）。

## 検証

- `npx prettier --check . '!.claude/**'`：下の「検証の結果」。
- `npm run lint`・`npm test`：下の「検証の結果」。文書の中身を確かめるテストは無い（`tests/core.test.ts` は `docs/ADDING_SPOTS.md` の例を参照するが、今回そのファイルは変えていない）。
- 文書の中の相対リンク：変えた文書の Markdown のリンクのうち `http` で始まらないものが、すべて存在するファイルを指すことを確かめた。
- NOT_RUN：`npm ci`（依存を変えていないため）、`npm run build`・E2E（画面・コードを変えていないため）、`pr:guard`（commit の後に行う）。

### 検証の結果

2026-12-12、手元（Windows、Node 24）で実行：

- `npx prettier --check . '!.claude/**'`：成功（All matched files use Prettier code style）。
- `npm run lint`：成功（エラー・警告なし）。
- `npm test`：成功（39ファイル 2036件）。作業ツリーにはこの作業と関係のない `tests/SheetGrip.test.tsx` の未 commit の変更があり、それを含めた結果。
- 相対リンク：変えた12ファイルで切れたリンク0件。本文で名前を挙げたコード・テストのファイルも存在を確かめた。
- `npm run typecheck`・`npm run build`・`npm run check` の通し：NOT_RUN（コードを変えていないため。PR の前に `npm ci` と `npm run check` を行う）。

## 残り作業

- `docs/DATA_OPERATIONS.md`・`docs/FREE_MVP_STRATEGY.md`・`docs/RESEARCH_AND_COSTS.md`・`docs/UI_UX.md`・`docs/VERIFICATION.md` の前の構成の記述（記録として残すか、注記を足すかを決める）。
- `design.md` のバスターミナルの記述と `docs/DECISIONS.md` のずれ（上の「未確認」）。
- 旧構成のコードと文書は、旧サイトを止める判断が出るまで残す（オーナーの判断待ち）。

## レビューの結果と手直し（2026-12-12）

reviewer の結果は「条件付きで可」。次を直した。

- `docs/API.md`：`PUT /api/admin/spots` の確かめる順番を実際の動き（`adminPut` → `replaceStored`）に合わせた（JSON・revision → 400、revision の比較 → 409、`data` の検証 → 400、の順）。`db.batch` の先頭の `UPDATE` が1行も変えなかったとき（ほかの保存と同時）も 409 になることを足した。
- `docs/DECISIONS.md`：理由を `docs/REQUIREMENTS.md` 10章の【注意】の言い方（広告を載せると商用利用にあたる可能性が高いため）に合わせた。
- `docs/TEST_PLAN.md`：`/api/spots` を差し替えるのは「画面のテスト」に絞った（`tests/e2e/admin-*.spec.ts` は `/api/admin/spots` だけを差し替える）。
- `docs/ARCHITECTURE.md`・`docs/API.md`：`npm run data:register:d1` は DB にあってファイルに無いスポットを消さない（管理画面の保存とは違う）ことを足した。

手直しの後の検証：変えたファイルに `npx prettier --check` → 成功。相対リンクの切れ → 0件。
