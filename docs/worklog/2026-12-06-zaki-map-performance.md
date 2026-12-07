# 2026-12-06 ざき：地図の初回表示の計測と改善（I-19）

状態：DONE（2026-12-06、PR #23 をマージして本番へ反映、Version `2d99d235-db6f-4932-be82-fae87c849039`。本番の変更後を計測して下の表に記録）。mobile 再訪で worker 本体を取り直すように見えた件は、計測の誤りだった（下の「訂正（2026-12-06）」で解決）。

## やったこと

- **計測の仕組み**：`scripts/measure-map.ts`（`npm run perf:map`）。Playwright で mobile（iPhone 13 相当 390px、遅延150ms・下り1.6Mbps・上り750kbps、CPU 4倍）と desktop（1280×800、遅延40ms・下り10Mbps）、cold と warm（同じブラウザで2回目）を測り、中央値・最小・最大を JSON と Markdown に書く。各回の最後にスクリーンショット。手順は `docs/VERIFICATION.md` の「地図の初回表示の計測」。
  - 転送量は CDP の Network イベント（ページと worker）から数える。Playwright の Request は worker のタイル取得を重複して報告し、ヘッダー・本文の大きさも分かれていたので使わない。worker 本体は CDP が本文の大きさを出さないので、同じ URL を br/gzip で取り直した大きさで補う（推定と表示）。→ 計測の誤り。下の訂正（今は Resource Timing の `transferSize` で数える）
  - 通信制限が worker のタイル取得に効くかを確認：`--verify-throttle`（下り200kbps）で、ページだけに制限しても worker に個別に送っても、3本並列の pbf がそれぞれ約50kbps になった。効いている。
  - 途中で止まっても残るよう毎回書き出し、条件ごとに分けて測った結果を `--merge` で1つの表にする。
- **MapView**（`src/components/map/MapView.tsx`）：`load` で `performance.mark('lespot:map-load')` と `data-map-state="loaded"`（最初は `loading`）、最初の `idle` で `performance.mark('lespot:map-idle')`。再読み込み（`mapIdle`）の扱いは変えていない。`prewarm()` は入れていない（worker 本体はキャッシュが効けば待ちにならず、下の計測で cold は帯域で決まっていたため）。
- **改善**（1つずつ入れて、手元で同じ条件の A/B を測ってから決めた。下の表）：
  - A（残した）：`https://tiles.openfreemap.org` への `<link rel="preconnect" crossorigin>`。`scripts/mapPreload.ts`（純粋関数。`public/map-style.json` の外部オリジンのうち OpenFreeMap だけ）を `vite.config.ts` のその場のプラグイン（`transformIndexHtml`、`index.html` だけ、`admin.html` には入れない）で入れる。
  - D（残した）：`public/_headers` に `/assets/*` → `Cache-Control: public, max-age=31536000, immutable`。`/`（`no-cache`）と `/map-style.json`（既定の `max-age=0, must-revalidate`）はそのまま。
  - D の補足（レビューの指摘で追加）：無い `/assets/*`（デプロイ前から開いていたタブが古いハッシュの `MapView-<古いハッシュ>.js` を取りに行くときなど）に、SPA の設定（`not_found_handling: "single-page-application"`）で `index.html` が 200 `text/html` で返り、`/assets/*` の `immutable` が付いていた。HTML がそのURLで1年残り、rollback で同じハッシュに戻しても地図が出なくなる。Cloudflare の文書（static-assets/routing/single-page-application）では `run_worker_first` を配列にすると `Sec-Fetch-Mode: navigate` の判定をしなくなるとあり、wrangler dev（4.171.0）でも `Sec-Fetch-Mode: cors`・`no-cors`・ヘッダー無しのどれでも Worker を通らずに HTML が返った（Worker の中だけ直しても届かない）。そこで `wrangler.jsonc` の `not_found_handling` を `"none"` にし、`worker/index.ts` の `serveAsset` で、無い `/assets/*` は `404`・`Cache-Control: no-store`・`X-Content-Type-Options: nosniff`（API と同じ付け方）、それ以外の無いパスは `/` の `index.html`（`no-cache`）を返すようにした。Worker を通るのは無いファイルへの要求と、GET・HEAD 以外の要求だけで、ある静的ファイル（`/`、`/assets/*`、`/map-style.json`、`/admin`）は Worker を通らない（wrangler dev の観測で起動回数 0 を確認。下の検証）。無料枠に入るのは、無いパスへの要求（古いタブ、打ち間違い、ボットの探索）と、GET・HEAD 以外の要求だけ。単体テストは `tests/worker.test.ts`。
  - D の補足の再修正（再レビューの指摘で追加）：無いパスに GET・HEAD 以外（POST・PUT・OPTIONS、本文付き POST、`POST /favicon.ico` など）で来ると 500 だった（wrangler dev のログ：`TypeError: This ReadableStream is disturbed`。1回目の `env.ASSETS.fetch(request)` で本文を読んだあと、`new Request(new URL('/', request.url), request)` が本文を引き継ごうとしたため）。`serveAsset` で、`index.html` で返すのは GET・HEAD だけにし、それ以外は1回目の ASSETS の応答（404）をそのまま返す。取り直しは `{ method, headers }` だけで作り、本文を渡さない（`If-None-Match` などのヘッダーは引き継ぐ）。`tests/worker.test.ts` に、無いパスへの本文付き・本文なし POST、`POST /favicon.ico`、PUT、OPTIONS が 404/405 で HTML にならないこと、HEAD でも `index.html`、取り直しに `If-None-Match` が引き継がれ 304 がそのまま返ることのテストを足した（修正前のコードではこのテストが `Response body object should not be disturbed or locked` で失敗することを確認）。
  - E（残した）：maplibre を別ファイル（`/assets/maplibre-<hash>.js`・`.css`）にした（`build.rollupOptions.output.codeSplitting.groups`）。アプリだけを直したデプロイでは名前が変わらず、D と合わせて再訪ではキャッシュから読む。
  - B（外した）：地図チャンク（MapView・maplibre）の `modulepreload` と CSS の preload。
  - C（外した）：`/map-style.json` と TileJSON の `<link rel="preload" as="fetch" crossorigin>`。
- **テスト**：`tests/mapPreload.test.ts`（preconnect が1つ、外部オリジンは OpenFreeMap だけ、ほかのオリジンだけのスタイルでは出さない）、`tests/map.test.tsx`（`data-map-state` と mark、再試行の扱いが変わらない）、`tests/e2e/map-load.spec.ts`（3幅。`index.html` のタグ、`admin.html` に入らない、地図チャンクの先読みと `as="fetch"` が無い、`/map-style.json` と TileJSON を1回ずつだけ取る、`data-map-state="loaded"` と mark、ピンが出て選べる、検索条件でピンの数が変わる、帰属表示、本番と同じ CSP を付けて違反が無い。zod の eval の報告は、1回の読み込みで1件以下かつ出どころが自サイトの `/assets/` のときだけ除く。コンソールの報告も同じ）、`tests/worker.test.ts`（無い `/assets/*` は 404・`no-store`、画面の URL は `index.html`、ある `/assets/*` はそのまま。配信側が HTML を返しても `/assets/` では 404）。実タイルには繋がず、`map-degraded.spec.ts` と同じテスト用の TileJSON・空タイルを使う。
- **文書**：`docs/VERIFICATION.md`（計測の手順）、`docs/OPERATIONS.md`（preconnect がスタイルの再生成に追従すること、キャッシュヘッダー、無い `/assets/*` の 404 と `not_found_handling: "none"` の理由、デプロイ後の curl での確認）、`TASKS.md` の I-19 の行、この記録。

## 仮の判断（オーナーに確認中。返事を待たずにこれで進めた）

- 計測は本番で before →（デプロイ）→ after。デプロイは1回。before は MapView の印が無いので、地図の load を「canvas が出た時刻と最初の pbf の遅い方」で代えた（after は印で測るので、load の列は前後で定義が違う。比べるときは「最初の pbf」と「タイルが揃う」を使う）。
- 見た目が変わるもの（陰影の maxzoom、fadeDuration、pixelRatio の上限、workerCount、読み込み中の表示）は入れない。
- 500kB 超の警告は残す（設定を変えない）。
- `vercel.json` は変えない（旧サイト用）。`public/_headers` の先頭の説明に、キャッシュは Cloudflare だけと書いた。
- 道路表示の確認は本番のスクリーンショットの目視。実タイルの fixture は入れない。
- B は操作できるまでの時間が悪化しない（中央値で5%以内）場合だけ残す → 悪化したので外した。

## 変更前（本番 https://lespot.zakkolab.com/ 、2026-12-06 10:00 ごろ、各条件5回）

値は中央値（最小–最大）。時間はナビゲーション開始からの ms、転送量は圧縮後・ヘッダー込みの kB。地図の load は代わりの定義（proxy）。

| 条件         | 回数 | 操作できるまで   | FCP              | LCP              | 最初の pbf       | 地図の load [proxy] | タイルが揃う     | longtask 合計 | 転送量                 |
| ------------ | ---- | ---------------- | ---------------- | ---------------- | ---------------- | ------------------- | ---------------- | ------------- | ---------------------- |
| mobile cold  | 5    | 1191 (1183–1196) | 1456 (1452–1464) | 5552 (5544–5556) | 8257 (8256–8264) | 8257 (8256–8264)    | 9081 (9074–9089) | 710 (667–738) | 1602.3 (1602.2–1602.4) |
| mobile warm  | 5    | 391 (385–399)    | 400 (396–412)    | 420 (412–4528)   | 985 (982–1007)   | 985 (982–1007)      | 1202 (1190–1217) | 376 (321–426) | 14.0 (14.0–156.9)      |
| desktop cold | 5    | 284 (274–288)    | 352 (344–360)    | 360 (344–384)    | 1906 (1898–1936) | 1906 (1898–1936)    | 2071 (2058–2101) | 140 (137–141) | 2132.5 (2132.5–2132.7) |
| desktop warm | 5    | 123 (120–155)    | 136 (128–168)    | 144 (136–184)    | 321 (296–563)    | 321 (296–563)       | 419 (377–650)    | 121 (120–122) | 12.5 (12.5–12.6)       |

種類別（中央値 kB / 件数 / 304 / キャッシュ）：

| 条件         | アプリ JS・CSS  | 地図チャンク    | worker（推定）    | map-style | TileJSON   | pbf          | sprite     | glyphs     | 陰影 PNG   | API |
| ------------ | --------------- | --------------- | ----------------- | --------- | ---------- | ------------ | ---------- | ---------- | ---------- | --- |
| mobile cold  | 142.8 / 4       | 306.6 / 2       | 145.1 / 3 / 304:2 | 7.9       | 2.2        | 635.7 / 3件  | 120.5      | 89.2       | 145.4      | 5.2 |
| mobile warm  | 3.0 / 4 / 304:4 | 1.5 / 2 / 304:2 | 2.3 / 3 / 304:3   | 0.8       | キャッシュ | キャッシュ 3 | キャッシュ | キャッシュ | キャッシュ | 4.8 |
| desktop cold | 142.8 / 4       | 306.5 / 2       | 143.8 / 1         | 7.9       | 2.1        | 1235.3 / 9件 | 52.6       | 89.2       | 145.4      | 5.2 |
| desktop warm | 3.0 / 4 / 304:4 | 1.5 / 2 / 304:2 | 0.8 / 1 / 304:1   | 0.7       | キャッシュ | キャッシュ 9 | キャッシュ | キャッシュ | キャッシュ | 4.8 |

読み取り：

- mobile cold は回線の太さで決まっている。合計 1,602kB ÷ 1.6Mbps（200kB/秒）≒ 8.0秒で、タイルが揃う 9.1秒とほぼ同じ。うち地図のタイル（pbf 636kB）・陰影 PNG（145kB）・sprite（@2x、121kB）・glyphs（89kB）で約 990kB、地図のコード（チャンク 307kB・worker 145kB）で約 450kB。タグの順番や事前接続では合計時間は縮まない。
- warm は、`/assets/*` が毎回 304 の確認になっていて（mobile で 9件、worker は起こす数だけ）、HTML → main → 地図チャンク → worker と確認の往復が直列に並ぶ。D で無くせる。
- mobile warm の転送量の最大 156.9kB は、MapLibre が起こす3つの worker のうち2つ目が同じスクリプトをネットワークで取り直した回（Chromium の挙動。2/5回）。→ 計測の誤り。下の訂正

## 手元の A/B（変更の採否を決めた計測、2026-12-06）

同じ PC で、ビルドを4種類作り、br 圧縮・ETag/304・キャッシュヘッダーを本番と同じにした手元の配信（`/api/spots` は `data/bootstrap-spots.json`）で測った。タイルは実際の OpenFreeMap。値は中央値（mobile cold 3回、ほかは2回）。

- base：変更前（`/assets/*` は `max-age=0, must-revalidate`）
- AE：preconnect ＋ maplibre 別ファイル ＋ `/assets/*` immutable（**採用した形。最終のビルドと同じハッシュ**）
- ABE：AE ＋ 地図チャンクの modulepreload・CSS preload
- AEC：AE ＋ map-style.json・TileJSON の preload

| 条件・版          | 操作できるまで | FCP  | LCP  | 最初の pbf | 地図の load（印） | タイルが揃う | longtask | 転送量 kB |
| ----------------- | -------------- | ---- | ---- | ---------- | ----------------- | ------------ | -------- | --------- |
| mobile cold base  | 1038           | 1300 | 5392 | 7799       | 8909              | 8617         | 719      | 1517.0    |
| mobile cold AE    | 1035           | 1296 | 5384 | 7792       | 8906              | 8617         | 720      | 1517.9    |
| mobile cold ABE   | **1378**       | 1640 | 5816 | 7552       | 8672              | 8377         | 862      | 1636.6    |
| mobile cold AEC   | 1079           | 1344 | 5512 | 7785       | 8907              | 8609         | 826      | 1518.2    |
| mobile warm base  | 394            | 406  | 424  | 995        | 1476              | 1214         | 374      | 41.1      |
| mobile warm AE    | **216**        | 226  | 244  | **783**    | **1138**          | **858**      | 326      | 39.2 ※    |
| mobile warm ABE   | 213            | 224  | 236  | 784        | 1128              | 862          | 401      | 39.2 ※    |
| desktop cold base | 228            | 300  | 316  | 1785       | 2145              | 1950         | 140      | 2048.2    |
| desktop cold AE   | 216            | 294  | 296  | 1780       | 2141              | 1941         | 142      | 2049.6    |
| desktop cold ABE  | 266            | 342  | 342  | 1839       | 2193              | 2009         | 139      | 2049.6    |
| desktop cold AEC  | 227            | 300  | 320  | 1782       | 2133              | 1948         | 144      | 2049.6    |
| desktop warm base | 120            | 128  | 132  | 296        | 656               | 391          | 121      | 40.7      |
| desktop warm AE   | **72**         | 88   | 96   | **233**    | 613               | **324**      | 122      | 39.2      |
| desktop warm ABE  | 79             | 90   | 98   | 252        | 598               | 338          | 120      | 39.2      |

※ worker の取り直しが起きなかった回の値（起きた回は約120kB 増える。上の「読み取り」と同じ現象）→ 計測の誤り。下の訂正。手元の API の応答は 38.8kB で、本番（5kB）より大きい。

採否：

- **D・E（残す）**：再訪（warm）で、mobile は操作できるまで 394 → 216ms（-45%）、最初の pbf 995 → 783ms（-21%）、タイルが揃う 1214 → 858ms（-29%）、地図の load 1476 → 1138ms（-23%）。desktop も操作 120 → 72ms、pbf 296 → 233ms。304 の確認（mobile 9件）が0件になる。初回（cold）は変わらない（転送量の差は maplibre の CSS が別ファイルになった分の約1kB）。
- **A（残す）**：初回・再訪とも差は誤差の範囲（悪化なし）。DevTools の通信制限は TCP・TLS の接続時間を再現しないので、接続の分の効果はこの計測には出ない。害が無く、実回線では OpenFreeMap への最初の接続（DNS・TLS）を地図チャンクの読み込み中に済ませられるので残した。
- **B（外す）**：mobile cold で操作できるまでが 1038 → 1378ms（+33%）、desktop cold でも 228 → 266ms（+17%）。5% の基準を超えた。回線が埋まっている間に 1MB 超のチャンクを先に取り始めるので、画面のコードと帯域を取り合う。最初の pbf は mobile で -3% だけ。
- **C（外す）**：二重取得にはならなかった（Chromium の CDP で、`/map-style.json` と TileJSON は preload の1回だけ。MapLibre の fetch は preload を使い回し、警告も出ない）。ただ最初の pbf・タイルが揃うまでは変わらず、mobile cold の操作できるまでが +4% になったので外した。
- maplibre のチャンクは 1,069kB（gzip 290kB）で、500kB 超の警告は残る（仮の判断どおり設定を変えない）。

## 変更後（本番、2026-12-06）

<!-- デプロイ後に `npm run perf:map -- --label after` で、上と同じ条件（各5回）を測って表を貼る。地図の load は印（mark）で測るので、変更前の proxy とは比べず、最初の pbf・タイルが揃う・操作できるまで・転送量で比べる。 -->

| 条件         | 回数 | 操作できるまで | FCP  | LCP  | 最初の pbf | 地図の load [mark] | 最初の idle | タイルが揃う | longtask 合計 | 転送量            |
| ------------ | ---- | -------------- | ---- | ---- | ---------- | ------------------ | ----------- | ------------ | ------------- | ----------------- |
| mobile cold  | 5    | 1201           | 1464 | 5552 | 8273       | 9385               | 9436        | 9097         | 723           | 1603.4            |
| mobile warm  | 5    | 218            | 228  | 272  | 665        | 1027               | 1150        | 731          | 328           | 150.1（最小 7.2） |
| desktop cold | 5    | 291            | 356  | 384  | 1925       | 2270               | 2295        | 2080         | 139           | 2135.1            |
| desktop warm | 5    | 79             | 92   | 108  | 225        | 577                | 603         | 314          | 119           | 7.2               |

計測：2026-12-06 10:43（JST）ごろ、本番、各条件5回の中央値（ms / kB）。`npm run perf:map -- --label after`。

変更前との比較（中央値）：

| 条件         | 操作できるまで            | 最初の pbf        | タイルが揃う       | 転送量                 |
| ------------ | ------------------------- | ----------------- | ------------------ | ---------------------- |
| mobile cold  | 1191 → 1201（変わらない） | 8257 → 8273       | 9081 → 9097        | 1602.3 → 1603.4        |
| mobile warm  | 391 → 218（-44%）         | 985 → 665（-32%） | 1202 → 731（-39%） | 14.0 → 150.1（下の注） |
| desktop cold | 284 → 291（変わらない）   | 1906 → 1925       | 2071 → 2080        | 2132.5 → 2135.1        |
| desktop warm | 123 → 79（-36%）          | 321 → 225（-30%） | 419 → 314（-25%）  | 12.5 → 7.2             |

- 再訪（warm）は、`/assets/*` の 304 の確認がなくなり（JS・CSS・地図チャンクはキャッシュから）、待ち時間が 25〜44% 短くなった。初回（cold）は回線の太さで決まるので変わらない（想定どおり）。
- 注：mobile warm の転送量の中央値が増えた。種類別では worker 本体（約143kB、推定値）がネットワークで取られている（5回中の多くで。最小の回は 7.2kB）。MapLibre が worker を3つ同時に起こすとき、immutable でもキャッシュから返らない回があるとみられる（desktop は worker 1つで 0kB）。時間は短くなっているが、転送量の点は未解決。次に調べる：worker の数（`workerCount`）を減らす・最初の1つの取得を待ってから起こす、または計測の推定方法の誤り。→ 計測の誤りだった（解決）。下の「訂正（2026-12-06）」
- 変更後の画面（`after-*-*.png`）を目視：道路・地名・駅が表示され、バス停の記号なし、警告なし。
- 本番の curl：`/assets/main-*.js` は `public, max-age=31536000, immutable`、`/` は `no-cache`、`/map-style.json` は `max-age=0, must-revalidate`、無い `/assets/MapView-OLDHASH.js` は 404 `text/plain` `no-store`、`/some/path` は 200 `text/html` `no-cache`、`POST /some/path` は 404。`npm run check:live`：OK 18、WARN 0、FAIL 0。

デプロイ後の確認：`curl -sI https://lespot.zakkolab.com/assets/<index.html の main の JS>` の `cache-control` が `public, max-age=31536000, immutable`、`curl -sI https://lespot.zakkolab.com/` が `no-cache`、`/map-style.json` が今までどおり。

## 訂正（2026-12-06）

上の「mobile 再訪で worker 本体（約143kB）を取り直す回がある」は、計測の誤りだった。本番では warm で worker 本体を取り直していない。

- 根拠（本番で確認）：warm の回の Resource Timing では、worker 本体の3件とも `transferSize` が 0（キャッシュから読んでいる）。worker 側の CDP のセッションは、キャッシュから読んだ回にも `responseReceived` を status 200・`fromDiskCache` false・大きさ 0 で出すことがあり、以前の `scripts/measure-map.ts` はこれを「ネットワークで取った」と数えて、同じ URL を取り直した圧縮後の大きさ（推定）を足していた。cold では Resource Timing の3件のうち1件だけが約151kB で、残りの2件は 0（ネットワークで取るのは1回だけ）。
- 直したこと：`scripts/measure-map.ts` は worker 本体の転送量を Resource Timing の `transferSize` の合計で数える（取り直しの推定をやめた）。CDP の種類分けと Resource Timing の絞り込みは同じ規則（`/assets/` の下で、最後の部分が `maplibre-gl-worker` で始まる）を使う。CDP では worker の通信があったのに Resource Timing に見つからない回は、警告を出して印（`workerBytesMissing`）を付ける。表の worker の「c:」（キャッシュ）の列は CDP から数えており、信用できない。古い版の結果（`workerBytesEstimated` あり）をまとめた表には、推定だった旨の注を出す。手順の説明は `docs/VERIFICATION.md`。
- 直したあとの再計測（本番、2026-12-06 21:12 JST、`npm run perf:map -- --label worker-fix --profiles mobile,desktop --modes warm --runs 5`、中央値（最小–最大））：

| 条件         | 回数 | 操作できるまで | 最初の pbf | タイルが揃う  | 転送量 kB     | worker 本体 |
| ------------ | ---- | -------------- | ---------- | ------------- | ------------- | ----------- |
| mobile warm  | 5    | 236 (227–244)  | 727        | 841 (798–872) | 7.2 (7.2–7.3) | 0.0kB / 3件 |
| desktop warm | 5    | 68             | 229        | 348           | 7.2 (7.2–7.3) | 0.0kB / 1件 |

- 上の表の mobile warm の転送量（変更前の最大 156.9kB、変更後の中央値 150.1kB）は、この誤りで worker 本体の推定値が足された値。正しくは変更後の mobile warm も desktop warm と同じ約 7.2kB。

## 計測中に見つけたこと（今回は直していない）

- **本番の CSP 違反**：本番のページに Cloudflare の Web Analytics のスクリプト（`https://static.cloudflareinsights.com/beacon.min.js/...`）が差し込まれていて、CSP の `script-src 'self'` で毎回ブロックされている（コンソールにエラー）。Cloudflare 側の自動の設定と思われる。止めるか CSP に足すかはオーナーの判断（外部への送信が増えるので、足すなら別承認）。
- zod（v4）が起動時に `Function('')` を try で試すので、`'unsafe-eval'` の無い CSP では `script-src eval` の違反報告が1件出る（動作は変わらない。新しい E2E ではこの1件だけ除いて確かめている）。
- スタイルの `highway-shield-non-us`・`highway-shield-us-interstate`・`road_shield_us` のフィルターで、MapLibre が「型が違う（null）」の警告を出す（変更前から。表示は変わらない）。
- 初回の転送量の大きな所は、地図のタイル・陰影 PNG（z16 でも z6 の陰影タイル 145kB を取る）・sprite（@2x）・glyphs。減らすには見た目に関わる変更（陰影の扱いなど）が要るので、オーナーの判断待ち。

## 検証

| コマンド                                                                                                                                                                 | 結果                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`                                                                                                                                                                 | 成功                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `npm run check`                                                                                                                                                          | 成功（typecheck・lint・format・Vitest 22ファイル230件・build）。レビュー後の再実行（`npm ci` → `npm run check`）も成功（Vitest 22ファイル232件）。`dist/index.html` に preconnect が1つ、maplibre は `maplibre-CgJJPMgh.js` に分かれた                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `npx playwright test`（`npm run build` 後、手元の chromium_headless_shell-1243）                                                                                         | 91 passed、2 skipped（既存の `keyboard-sheets.spec.ts` の PC 幅だけのテスト）。2回実行して同じ。レビュー後の再実行も 91 passed、2 skipped                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `npx playwright test tests/e2e/map-load.spec.ts --repeat-each=3`                                                                                                         | 18 passed（3幅×2件×3回。WebGL は使えたので skip なし）。レビュー後の再実行も 18 passed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `npx wrangler dev`（手元。`--remote` なし）で `curl -sI`                                                                                                                 | `/assets/*.js`（worker も）は `Cache-Control: public, max-age=31536000, immutable` が1つだけ。`/` は `no-cache`、`/map-style.json` は `public, max-age=0, must-revalidate` のまま。CSP は全部に付く                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| レビュー後：`npx wrangler dev --local --port 8799`（`--remote` なし）で `curl`                                                                                           | 修正前（SPA の設定）：無い `/assets/MapView-OLDHASH.js` は `Sec-Fetch-Mode: cors`・`no-cors`・`navigate`・ヘッダー無しのどれでも 200 `text/html` ＋ `immutable`。修正後：無い `/assets/MapView-OLDHASH.js`（cors/script）・`/assets/x.js`（ヘッダー無し・navigate・HEAD）・`/assets/x.css`（no-cors/style）はすべて 404 `text/plain`・`no-store`・`nosniff`。ある `/assets/main-*.js`・`maplibre-gl-worker-*.js` は 200 ＋ `immutable`。`/` は 200 `no-cache`。`/some/path`（navigate・ヘッダー無し）は 200 `text/html`（`index.html`、`no-cache`）、`If-None-Match` 付きは 304。`/admin` は 200、`/admin.html` は今までどおり 307。`/map-style.json` は `max-age=0, must-revalidate`。`/api/auth-providers` 200、`/api/nothing` 404 JSON。手元の観測（`/cdn-cgi/local/explorer` の spans）で Worker の起動回数：ある5ファイル（main JS、maplibre JS、`/`、`/map-style.json`、`/admin`）で 0、無い `/assets/gone.js` で 1、`/some/path` で 1 |
| 再レビュー後：`npm run check`・`npx wrangler dev --local --port 8799`（`--remote` なし）で `curl`・`npm run build` 後に `npx playwright test tests/e2e/map-load.spec.ts` | `npm run check` 成功（Vitest 22ファイル233件）。curl：`POST /some/path`（本文なし・`-d a=1`）、`PUT -d {} /some/path`、`OPTIONS /some/path`、`POST /favicon.ico`（本文なし・`-d x`）はすべて 404（500 なし、wrangler のログに Error なし）。`GET /some/path` は 200 `text/html`・`no-cache`、`HEAD /some/path` も 200 `text/html`、`If-None-Match`（ETag）付き GET は 304。無い `/assets/x.js`（GET・cors、HEAD）は 404 `text/plain`・`no-store`・`nosniff`。`POST /`（ある静的ファイル）は 405（Worker を通らない）。map-load.spec.ts は 6 passed                                                                                                                                                                                                                                                                                                                                                                                           |
| `npm run perf:map -- --verify-throttle`（本番）                                                                                                                          | ページへの制限が worker のタイル取得に効く（上記）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `npm run perf:map`（本番、変更前。各条件5回を4回に分けて実行し `--merge`）                                                                                               | 上の表。読み込みは計測30回 ＋ warm の準備5×2回 ＋ 途中で止めた回（約8回）＋ 確認の4回                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 手元の A/B（`perf:map --url http://127.0.0.1:<port>/`）                                                                                                                  | 上の表                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

本番の変更前のスクリーンショット（地図の道路表示の目視用。手元の一時フォルダ、リポジトリに入れていない）：`before-<端末>-<cold|warm>-<端末>-<cold|warm>-<1..5>.png`（ラベルごとに分けて測ったため名前が重なる。例：`before-mobile-cold-mobile-cold-1.png`）。道路・道路名・駅・帰属表示が出ていることを目視した。手元の A/B の base と AE（採用した形）の mobile cold のスクリーンショットは同じ表示だった。

## NOT_RUN・残り

- 本番への反映・変更後の本番計測・本番での curl・道路表示の目視：2026-12-06 に実施（上の「変更後」）。
- mobile 再訪で worker 本体を取り直す回がある件：解決（計測の誤り。取り直していなかった。上の「訂正（2026-12-06）」）。
- 実機（iOS Safari・Android Chrome）・実回線での体感：NOT_RUN。
- 上の「計測中に見つけたこと」の CSP 違反（Cloudflare Web Analytics）：オーナー判断待ち。
