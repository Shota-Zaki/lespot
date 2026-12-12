# LeSpot 運用（Cloudflare Workers ＋ D1）

公開中のLeSpotの稼働点検・無料枠・バックアップと復旧・障害時の判断の手順です（I-21、2026-12-06）。
構成と公開の手順は [CLOUDFLARE.md](CLOUDFLARE.md) にあります。

**「オーナーが行う」と書いた操作は、オーナー（ざき）だけが行います。「承認が要る」と書いた操作は、オーナーの承認なしに行いません。** AIは本番に書き込む操作（`--remote` の wrangler、管理APIの PUT/POST/DELETE、デプロイ、ロールバック）をしません。

セキュリティの決まり（GPS を保存しない、秘密情報を Commit しない、管理APIの認証など）は [AGENTS.md](../AGENTS.md) と [CLOUDFLARE.md](CLOUDFLARE.md) にあります。

## 現行構成

| 部分     | 使っているもの                                                                                          |
| -------- | ------------------------------------------------------------------------------------------------------- |
| 公開URL  | `https://lespot.zakkolab.com/`（`wrangler.jsonc` の `routes`。`workers.dev` とプレビューURLは出さない） |
| 画面     | Cloudflare Workers の静的ファイル配信（`dist/`）。ヘッダーは `public/_headers`                          |
| API      | Worker `lespot`（`worker/index.ts`）。`/api/*` だけ Worker を通す                                       |
| DB       | Cloudflare D1 `lespot`（スポット・ログイン・口コミ・お気に入り・利用者の投稿）                          |
| ログイン | Better Auth（Google / LINE。秘密の値が未登録の間は「準備中」）                                          |
| 地図     | MapLibre GL JS ＋ OpenFreeMap（`https://tiles.openfreemap.org`）。無料・登録不要の外部サービス          |
| プラン   | Workers Free（D1 も Free の範囲）。有料プランにしない                                                   |

管理画面は `/admin.html`（`/admin` へ転送される）、地図・検索は `/` です。

## 定期点検

頻度：**週1回**と、**デプロイの後に毎回**。

デプロイの後は、`check:live` に加えて E2E（`npm run test:e2e`）と、ブラウザでの地図・検索・現在地の許可を拒否したときの動き・外部地図リンクの確認を行います。行わなかったものは作業記録に NOT_RUN と書き、成功扱いにしません。

### 1. 外からの点検（だれでも実行できる）

```sh
npm run build        # 手元のビルドと配信中の版を比べるため（省略してもよい）
npm run check:live   # 既定は https://lespot.zakkolab.com
# 手元の wrangler dev を点検するとき：LESPOT_BASE_URL=http://localhost:8787 npm run check:live
```

`scripts/check-live.ts` が次を GET だけで確かめます。管理キー・Cookie は使いません（`LESPOT_ADMIN_TOKEN` も読みません）。応答の本文は表示せず、件数と状態コードだけを出します。FAIL が1つでもあれば終了コード1です。

| 区分           | 項目                                                                                                                        | 期待                                                                                     | 外れたとき                                                                                                      |
| -------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 画面           | `GET /`                                                                                                                     | 200 の HTML                                                                              | FAIL                                                                                                            |
| 画面           | CSP・`X-Content-Type-Options: nosniff`・Referrer-Policy・Permissions-Policy                                                 | すべてある                                                                               | FAIL                                                                                                            |
| 画面           | `/` の `Strict-Transport-Security`（HSTS。2026-12-12 追加）                                                                 | `max-age` が1以上                                                                        | WARN（デプロイ前の点検で FAIL にしないため。`public/_headers` を確認）                                          |
| 画面           | HTML が読み込む `/assets/main-*.js`                                                                                         | 200                                                                                      | FAIL                                                                                                            |
| 画面           | 手元の `dist/index.html` と JS の名前が同じか（`dist/` があるときだけ）                                                     | 同じ                                                                                     | WARN（未デプロイか手元が古い）                                                                                  |
| 画面           | `GET /admin.html`（転送をたどる。最後の URL が同じサイトか）                                                                | 最後に 200 の管理画面の HTML（`<title>LeSpot 管理画面</title>` か `/assets/admin-*.js`） | FAIL（トップページの HTML が返ったときも）                                                                      |
| 公開API        | `GET /api/spots`                                                                                                            | 200、形式が正しい、1件以上                                                               | FAIL                                                                                                            |
| 公開API        | 件数が手元の `data/spots/` と同じか                                                                                         | 同じ                                                                                     | WARN                                                                                                            |
| 公開API        | 確認期限切れのスポット                                                                                                      | 0件                                                                                      | WARN（再確認が必要）                                                                                            |
| 公開API        | `GET /api/submissions`                                                                                                      | 200、`submissions` の配列                                                                | FAIL                                                                                                            |
| 公開API        | `GET /api/auth-providers`                                                                                                   | 200、`{google, line}` の真偽値                                                           | FAIL                                                                                                            |
| 認証           | 認証なしの `/api/admin/spots`・`/api/admin/reviews`・`/api/admin/submissions`・`/api/submissions/pending`・`/api/favorites` | 401                                                                                      | 2xx の JSON などは【重大】FAIL。2xx の HTML は「API が応答していません」の FAIL。転送（3xx）・ほかの状態も FAIL |
| 外部（タイル） | 自サイトの `/map-style.json` と TileJSON `https://tiles.openfreemap.org/planet`                                             | スタイルは version 8 の JSON、TileJSON は道路のレイヤー（`transportation`）あり          | WARN（画面は一覧で使える）                                                                                      |
| 外部（タイル） | スタイルの `sprite` に `.json` を付けた URL                                                                                 | 200 の JSON（オブジェクト）                                                              | WARN（`npm run map:style` で作り直す）                                                                          |

TileJSON の URL は、`public/map-style.json` の `sources.openmaptiles.url` が指している先です（2026-12-06確認）。

あわせて、取得した `/map-style.json` の `sprite`（記号画像。版を固定した URL、例 `https://tiles.openfreemap.org/sprites/ofm_f384/ofm`）に `.json` を付けた URL を GET し、200 の JSON でなければ「記号画像（sprite）」の WARN を出します（スタイルの形式が正しいときだけ）。対応は下の「タイル（地図）の障害」を見てください。

- `/api/*` は転送をたどりません（`redirect: 'manual'`）。3xx は FAIL です。
- `/` に接続できない・10秒以内に応答がないときは、残りの自サイトの項目を通信せずに「省略（トップページに届かないため）」の FAIL として出します（応答のないホストで項目ごとに10秒待たないため）。
- 件数が `data/spots/` と違う WARN は、管理画面でスポットを更新した後は正常に起こります（スポットの正本は D1 で、`data/spots/` は初期データ）。
- 応答を受け取った後の FAIL（JSON として読めない・形式が違う）は、detail に状態コードを添えます（本文は出しません）。

#### 再試行と FAIL の一覧（2026-12-08から）

- **やり直す範囲**：FAIL を含む点検のまとまりだけを、5秒後とその10秒後の **2回まで** やり直します。まとまりは「トップページ・セキュリティヘッダー・画面のJS・手元のビルドとの一致」「管理画面」「`/api/spots`・件数・確認期限切れ」「`/api/submissions`」「`/api/auth-providers`」「認証の各パス（1つずつ）」です。トップページのまとまりは `/` から取り直します。
- **やり直さないもの**：【重大】の FAIL（認証なしで 2xx の JSON。すぐ対応するため）、WARN だけのまとまり（地図スタイル・sprite・TileJSON）、「省略」の項目（トップページに3回とも届かなかったとき。通信しません）。全部 OK のときはリクエストの数は今までと同じです。やり直しで増えるのは GET だけで、`/api/spots`・`/api/submissions` を取り直すときの D1 の読み込み（1回あたり25行程度、最大2回）が増えます。書き込みはしません。
- **再試行で回復**：やり直しで FAIL が無くなった項目は WARN になり、detail が「再試行で回復（n回目）。最初：<最初の結果>」になります（終了コードは0）。反映の直後に一度だけ出たのなら、もう一度 `npm run check:live` を実行して OK になれば対応は要りません。続けて出るときは、下の表の原因を確かめます。
- **最後まで FAIL**：detail の末尾に「（再試行2回でも失敗）」が付き、終了コードは1です。
- **待ち時間**：全部の項目がそろって落ちる全体の障害（すべて 5xx など）では、まとまりごとに5秒・10秒待ってやり直すので、点検が終わるまで最大2〜3分かかります（時間切れのときはさらに延びます）。途中で止めず、最後の一覧を見ます。
- **FAIL の一覧**：区分ごとの表の後、最後の「結果：」の行の直前に「FAIL の項目」と「再試行で回復した項目」の一覧を出します（どちらも1件以上あるときだけ）。何が落ちたかは、まずこの一覧を見ます。

反映（`npx wrangler deploy`）の直後に一時的に落ちやすい項目：

| 項目                                   | 起こり方                                                                                                                     | 対応                                                                                     |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 画面のJS（404）                        | 反映が各拠点に行き渡る間に、古い版の HTML（古い名前の JS を指す）と新しい版の配信が混ざる。新しい版には古い JS が無い        | 再試行で回復すれば不要。続くときは、ブラウザで `/` を開き直し、版（JS の名前）を確かめる |
| トップページ・管理画面・各 API（5xx）  | 新しい Worker の立ち上がり直後                                                                                               | 再試行で回復すれば不要。続くときは上の「障害時の連絡・停止判断」                         |
| どれでも（10秒以内に応答がありません） | 立ち上がり直後や回線の一時的な遅れ。`/` が時間切れだと残りの自サイトの項目は「省略」になる（`/` が回復すれば普通に点検する） | 再試行で回復すれば不要。続くときは回線と Cloudflare の障害情報を確かめる                 |

### 2. Cloudflare ダッシュボード（オーナーが行う）

1. **Workers & Pages → `lespot` → Metrics**：リクエスト数、エラー（Invocation Statuses の `Exceeded CPU Time Limits` など。CPU時間の上限を超えたリクエストには、利用者に **Error 1102**「Worker exceeded resource limits」が返る。公式：https://developers.cloudflare.com/workers/platform/limits/ 、2026-12-06確認）、CPU時間。
2. **Storage & Databases → D1 → `lespot` → Metrics**：読み込み行数・書き込み行数・容量。
3. **アカウントの Usage（使用量）**：Workers と D1 の当日の使用量が下の無料枠の何割か。
4. 結果（日付・各使用量・気づいたこと）は `docs/worklog/` に残す。

## 無料枠

公式ページで確かめた値です（**確認日 2026-12-06**）。数値は変わることがあるので、点検のたびに公式ページで確かめ直します。

| 対象                 | Free の上限                                     | 出典                                                                          |
| -------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------- |
| Workers のリクエスト | 1日10万（00:00 UTC＝日本時間9:00 にリセット）   | https://developers.cloudflare.com/workers/platform/limits/ （Daily requests） |
| Workers の CPU 時間  | 1リクエスト 10ms                                | 同上（CPU time）                                                              |
| 静的ファイルの配信   | 無料・無制限（Worker を通らない画面のファイル） | https://developers.cloudflare.com/workers/platform/pricing/                   |
| D1 の読み込み        | 1日500万行                                      | https://developers.cloudflare.com/d1/platform/pricing/                        |
| D1 の書き込み        | 1日10万行                                       | 同上                                                                          |
| D1 の容量            | 合計5GB。1つのDBは500MBまで                     | 同上、https://developers.cloudflare.com/d1/platform/limits/                   |
| D1 の日次リセット    | 00:00 UTC（日本時間9:00）                       | https://developers.cloudflare.com/d1/platform/pricing/                        |
| D1 の Time Travel    | 過去7日                                         | https://developers.cloudflare.com/d1/platform/limits/                         |
| Workers Logs         | 1日0.5GBの取り込み、保存は7日                   | https://developers.cloudflare.com/observability/pricing/                      |

超えたときの動き（公式の記述）：

- Workers：1日の上限を超えると **Error 1027** を返す（上限で止まる。Free プランなので課金はされない）。ルートの設定が「Fail open」なら Worker を通らずに処理される。ただし静的ファイル付きの Worker では、`run_worker_first` に一致するリクエストは上限を超えると静的ファイルへ切り替わらず **429（Too Many Requests）** になる（公式：https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/ 、2026-12-06確認）。LeSpot は `run_worker_first: ["/api/*"]` なので、**`/api/*` は 429 になり、画面の静的ファイルは配信が続く**。
- D1：読み込み・書き込みの1日の上限に達すると、その日はクエリがエラーになる。容量の上限に達すると、不要なデータを消すまで書き込めない。Free では課金されない。
- Workers Logs：Free では1日の上限で取り込みが止まり、00:00 UTC に再開する。
- `/api/*` は Worker を通るので、API と D1 が止まる。画面のファイル（`dist/`）の配信は Worker を通らない。

目安（**仮。オーナーの確認待ち**）：

- 1日の使用量が無料枠の **5割**を超えたら、原因（アクセスの急増、繰り返しの書き込み、全件読み込みのクエリ）を調べる。
- **8割**を超えたら、下の「障害時の連絡・停止判断」で書き込み機能や公開を止めるかを判断する。
- **有料プラン（Workers Paid）への変更は別承認**。無料枠を守るための決まりは [CLOUDFLARE.md](CLOUDFLARE.md) の「無料枠を節約するための決まり」。

## バックアップ・復旧

| 方法                                                                                         | 中身                     | だれが・いつ                                                    | 注意                                                                                                                                            |
| -------------------------------------------------------------------------------------------- | ------------------------ | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/spots` を保存                                                                      | 公開中のスポットだけ     | だれでも。週1回の点検のときなど                                 | 口コミ・投稿・アカウントは入らない                                                                                                              |
| 管理画面の「JSONバックアップを保存」                                                         | D1 のスポットと revision | オーナー。管理画面で保存する前                                  | 管理キーが要る。口コミ・投稿・アカウントは入らない                                                                                              |
| `npm run data:register:d1 -- --apply` の自動保存                                             | D1 のスポットと revision | オーナー。登録の直前に自動で `backups/` へ                      | 管理キーは不要（wrangler のログイン）。手順は ADDING_SPOTS.md                                                                                   |
| `npx wrangler d1 export lespot --remote --output=<リポジトリの外のパス>/lespot-YYYYMMDD.sql` | D1 の全テーブル          | **オーナーが行う**。月1回と、マイグレーション・Time Travel の前 | 実行中は D1 へのほかのリクエストが止まる（公式）。利用者データ（アカウント・口コミ・投稿）が入るので **Git に入れず、リポジトリの外に保存**する |
| D1 Time Travel                                                                               | 過去7日の任意の時点      | **オーナーが行う。restore は承認が要る**                        | 下の手順                                                                                                                                        |

### D1 Time Travel

```sh
npx wrangler d1 time-travel info lespot                                    # 今の bookmark を見る（読むだけ）
npx wrangler d1 time-travel info lespot --timestamp="2026-12-06T00:00:00+09:00"
npx wrangler d1 time-travel restore lespot --timestamp=<UNIXの秒>          # 承認が要る
```

- **restore は破壊的**で、D1 の中身をその時点で上書きする（公式）。実行の前に必ず `wrangler d1 export` で今の状態を保存する。
- restore は取り消し用の bookmark を返す。その値を作業記録に残す。
- 戻せるのは Free で過去7日まで（公式、2026-12-06確認）。

### Worker（画面とAPI）の版を戻す

```sh
npx wrangler deployments list     # 今までの公開（読むだけ）
npx wrangler rollback             # 承認が要る
```

- **D1 の中身は戻らない**（公式：ロールバックは接続先の資源を変えない）。
- 戻す先の版が、今の D1 のテーブル（適用済みのマイグレーション）で動くかを確かめてから行う（公式：データの構造が変わっているとエラーになることがある）。
- 戻せるのは最近の100版まで（公式）。

### 公開を止める（承認が要る）

- `wrangler.jsonc` の `routes` を外してデプロイするか、Cloudflare の画面で Worker のカスタムドメインを外す（**オーナーが行う**）。
- 書き込みだけを止めたいときは、該当の API を閉じる変更を入れてデプロイする（PRを通す）。

## タイル（地図）の障害

- 点検：`npm run check:live` の「外部（タイル）」。失敗は WARN（サイトは使える）。ブラウザで `/` を開き、地図が出るかも見る。
- スタイル：画面は自サイトの `/map-style.json`（`public/map-style.json`）を使う。タイル・フォント・記号画像は OpenFreeMap から取る。見た目を変えるとき、または OpenFreeMap 側の bright が変わって記号画像やフォントの参照先が古くなったときは、`src/lib/roadMapStyle.ts` を直してから `npm run map:style` で作り直し、`git diff public/map-style.json` で差分（バス停・駐車場の条件が残っているか、参照先が `https://tiles.openfreemap.org/` だけか）を確かめ、`npm run check` を通して PR にする。取得日と元の URL は JSON の `metadata` に入る。手で JSON を編集しない。
- 記号画像の版：`sprite` は OpenFreeMap の版を固定した URL（2026-12-06 時点で `ofm_f384`）。OpenFreeMap が古い版を消すと、地図上の施設などの記号が出なくなる。`npm run check:live` で「記号画像（sprite）」の WARN が出たら、`npm run map:style` で再生成し、`git diff public/map-style.json` で `sprite`・`glyphs` の変化と、バス停・駐車場の条件が残っていることを確かめてから PR にする。
- 先読みとキャッシュ（I-19）：
  - `index.html` には、ビルド時に `vite.config.ts` のプラグインが `https://tiles.openfreemap.org` への `preconnect` を1つ入れる（`scripts/mapPreload.ts`）。外部のオリジンは `public/map-style.json` が参照する OpenFreeMap だけに限る。スタイルを `npm run map:style` で作り直しても、次のビルドで読み直すので手で直す所はない。参照先が OpenFreeMap 以外になったときは、`preconnect` は出なくなる（CSP の `connect-src` と合わせて見直す）。管理画面（`admin.html`）には入れない。
  - 地図チャンクの `modulepreload` と、スタイル・TileJSON の `preload` は入れていない（2026-12-06 の計測で、前者はモバイルで操作できるまでが約33%遅くなり、後者は効果が無かった。`docs/worklog/2026-12-06-zaki-map-performance.md`）。入れ直すときは `npm run perf:map` で前後を測る。
  - maplibre は別のファイル（`/assets/maplibre-<ハッシュ>.js`）にしてある。アプリだけを直してデプロイしても名前が変わらず、再訪ではキャッシュから読める。
  - `public/_headers` で `/assets/*` に `Cache-Control: public, max-age=31536000, immutable` を付ける（ファイル名に内容のハッシュが入るので、中身が変われば名前も変わる）。`/` と `/map-style.json` は名前が変わらないので、毎回確かめる（`/` は `no-cache`、`/map-style.json` は Cloudflare の既定）。デプロイ後の確認：`curl -sI https://lespot.zakkolab.com/assets/<index.html にある JS>` で `cache-control` が上の値、`curl -sI https://lespot.zakkolab.com/` で `no-cache` のまま。
  - 無い `/assets/*`（デプロイ前から開いていたタブが古いハッシュのファイルを取りに行くときなど）は、Worker が `404`・`Cache-Control: no-store` を返す。`index.html` を返すと上の1年キャッシュが付き、そのURLに HTML が残って、同じハッシュに戻したとき（`wrangler rollback`）にも読めなくなるため。そのために `wrangler.jsonc` の `not_found_handling` は `"none"` にして、画面の URL（`/` 以外のパス）の `index.html` は Worker が返す（`worker/index.ts` の `serveAsset`）。Worker を通るのは無いファイルへの要求と、GET・HEAD 以外の要求だけで、ある静的ファイルは今までどおり Worker を通らない（無料枠の回数に入らない）。`"single-page-application"` に戻すと、`run_worker_first` が配列の間は無い `/assets/*` が Worker を通らずに HTML＋1年キャッシュで返るので戻さない。デプロイ後の確認：`curl -sI -H 'Sec-Fetch-Mode: cors' https://lespot.zakkolab.com/assets/none.js` が `404`・`no-store`、`curl -sI https://lespot.zakkolab.com/some/path` が `200`・`text/html`。
  - 計測の手順は `docs/VERIFICATION.md` の「地図の初回表示の計測」。
- 画面の動き（`src/components/map/MapView.tsx` の `mapStatus`）：
  - `ok`：表示できている（または読み込み中）。
  - `tilesFailed`：スタイルやタイルを読めない（読み込み前でも後でも）。地図の上に「地図を読み込めません。一覧と外部地図リンクをご利用ください。」と「地図を再読み込み」ボタンを出す。ボタンはスタイルとタイルを最初から取り直し、エラーなく落ち着いたら警告を消す。
  - `unavailable`：地図を作れない（WebGL が使えない等）。同じ警告を、ボタンなしで出す。
  - 帰属表示（OpenFreeMap・OpenMapTiles・OpenStreetMap contributors）は、スタイルを読めなくても出る（`customAttribution`）。
  - 地図の部品が壊れたときは「地図を表示できません」と、ページを読み直す「地図を再読み込み」ボタンに切り替わり、一覧と外部地図リンクは使える（`src/components/ui/MapBoundary.tsx`）。
- 確かめているE2E：`tests/e2e/map-degraded.spec.ts` で、タイルやスタイルを止めた状態の警告・再読み込み・帰属表示・一覧・スポット選択・外部地図リンク・axe と、タイルが戻った後の再読み込みで警告が消えることを確かめている。ほかに `tests/e2e/published.spec.ts`・`tests/e2e/search.spec.ts`・`tests/e2e/features.spec.ts`・`tests/e2e/keyboard-sheets.spec.ts` もタイルを止めて動かしている。
- 対応：OpenFreeMap の復旧を待つ。**有料の地図サービスへは切り替えない**（切り替えは別承認）。長く続くときはオーナーが判断する。

## 障害時の連絡・停止判断

連絡先は**オーナー（ざき）**。利用者へ知らせる手段（お知らせ欄・SNSなど）は**今はない（要検討）**。

| 症状                                 | 確認                                                                                                                                                                                         | 対応                                                                                          | 承認                   |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------- |
| `/` が 5xx                           | `check:live`、ダッシュボードの Metrics・エラー                                                                                                                                               | 直前のデプロイが原因なら `wrangler rollback`                                                  | 承認が要る             |
| `/api/spots` が 503                  | D1 の Metrics、無料枠（読み込み行数）、直前のデプロイ・マイグレーション                                                                                                                      | 無料枠なら 00:00 UTC まで待つ。コードなら修正かロールバック                                   | ロールバックは承認     |
| Error 1027、429 が多い               | Workers のリクエスト数（1027）。429 はアプリの回数制限（`worker/limiter.ts`）。`/api/*` が全体的に 429 なら Workers の1日の上限の可能性（ダッシュボードの Metrics のリクエスト数で見分ける） | 1027 は翌日まで待つ。急増の元（ボット・繰り返し）を調べる。続くならオーナーが公開を止める判断 | 停止は承認が要る       |
| **認証なしの管理APIが 2xx**          | `check:live` の「認証」                                                                                                                                                                      | **すぐ公開を止める**（上の「公開を止める」）。原因を直して `check:live` が通るまで戻さない    | オーナーが即時に行う   |
| 荒らし・書き込みの急増               | 管理画面の口コミ・投稿、D1 の書き込み行数                                                                                                                                                    | 管理画面で非公開・削除。続くなら書き込みのAPIを閉じる変更を入れる                             | 閉じる変更は承認       |
| データ破損（件数が減る・形式エラー） | `check:live` の `/api/spots`、`data/spots/` との件数比較                                                                                                                                     | 書き込みを止め、`d1 export` で今の状態を保存してから Time Travel で戻すか判断                 | restore は承認が要る   |
| タイル                               | `check:live` の「外部（タイル）」                                                                                                                                                            | 上の「タイル（地図）の障害」                                                                  | 不要（有料化は別承認） |
| GPS・トークンのログ漏れの疑い        | Workers Logs（ダッシュボード）で該当の記録を探す                                                                                                                                             | 原因のコードを直す。漏れたトークンは作り直す（`wrangler secret put`）                         | オーナーが行う         |

- 429 の見分け方（2026-12-12〜）：本文の `error` が「短い時間に送信が多すぎます…」なら送信元 IP ごとの60秒の制限（`worker/rateLimit.ts`。[CLOUDFLARE.md](CLOUDFLARE.md) の「回数制限と HSTS」）、それ以外の文は利用者ごとの1時間の制限（`worker/limiter.ts`）。
- 管理 API の 429 で本文が「認証の失敗が多すぎます…」なら、その IP から違う管理キーが1時間に10回送られた（`worker/adminAuth.ts`。[CLOUDFLARE.md](CLOUDFLARE.md) の「管理キーの失敗の制限」）。自分の入力の誤りなら1時間待つ（1時間はその IP の**最初の失敗から**数える。別の回線からなら使える。`npx wrangler deploy` や `npx wrangler secret put` で新しい版になると、メモリが消えて数が戻る）。携帯回線などで多くの人が同じ IP を使うと、他人の失敗で締め出されることがある。心当たりが無ければ総当たりの疑いなので、管理キーを作り直す（CLOUDFLARE.md の「本番に出すまで」の4）。`npm run check:live` はヘッダーを付けないので、この制限では 429 にならない。
- Workers Logs に「LESPOT_ADMIN_TOKEN が32文字未満です…」が出ていたら、管理キーを32文字以上のランダムな値に作り直す（同じ手順。拒否はしていないので、作り直すまでは今のキーで使える）。

## 監視ログの決まり

- 現在地（GPS）・管理キー・Cookie・OAuth のトークンをログに残さない。Worker のコード（`worker/`）には `console.log` が無い（2026-12-06確認）。出すのは、想定外の失敗の `console.error`（`worker/http.ts` の `logFailure`。メソッド・パス・エラーの名前と文だけ）と、短い管理キーの `console.warn`（固定の文。値・長さは出さない。2026-12-12〜）だけ。足すときもリクエストの中身を出さない。
- 画面は現在地をサーバーへ送らない。現在地はブラウザのメモリの中だけで使う。
- `wrangler.jsonc` は `"observability": { "enabled": true }`（Workers Logs が有効。サンプリングは既定の全件）。Invocation Logs には、リクエストのメソッドと URL などが記録される（公式）。URL に GPS やトークンを入れない作りを守る。保存は7日（公式）。
- `npm run check:live` は本文を出さない。結果を作業記録に貼ってよい。
- `wrangler tail`（本番のログをその場で見る）は普段使わない。障害の調査で使うときはオーナーが行い、出力をファイルや Git に残さない。

## 旧サイト

- 旧サイトは2つあります。Vercel Hobby ＋ Upstash Redis の `https://lespot-lac.vercel.app/`（2026-12-07 時点でスポット2件）と、Google AI Studio から公開された別の版 `https://lespot.ai.studio/`（2026-12-05 時点で8件）です。
- 2026-12-07 時点でどちらも GET に 200 を返します。止める時期は**オーナーが決めます**（未定）。
- Vercel 側の手順は [VERCEL_DEPLOYMENT.md](VERCEL_DEPLOYMENT.md) と [DB_OPERATIONS.md](DB_OPERATIONS.md) にあります（どちらも旧サイトの記録）。
- リポジトリの `api/`・`server/`・`server.ts`・`vercel.json` は旧構成用のコードです（`npm run dev` と `tests/database.test.ts` でも使います）。停止の判断が出るまで消しません。消すときは PR に理由を書き `allow-removal` ラベルを付けます。
- Upstash Redis のバックアップは取っていません（`docs/worklog/2026-12-05-zaki-cloudflare-launch.md`）。旧サイト（Vercel）の公開APIが返す2件は、公開中の25件に含まれます。
- 未確認：移転後の Vercel の Git 連携の状態、Upstash Redis の中身（公開APIの2件以外）、`lespot.ai.studio` をどこで止めるか。
