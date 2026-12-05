---
name: run-lespot
description: LeSpot（名古屋の休憩スポット地図Webアプリ）を起動・ビルド・操作・スクリーンショットする。run / start / build / test / screenshot / 画面確認 / 動作確認 / 管理画面を開く、と頼まれたときに使う。
---

# LeSpot を起動して操作する

LeSpot は React + Vite + MapLibre の地図Webアプリで、`server.ts`（Express）が
API（`/api/spots`、`/api/admin/spots`）と画面を同じポートで配信する。
エージェントは **サーバーをバックグラウンドで起動 → `driver.mjs`（Playwright）で
クリック・入力・スクリーンショット** の順で操作する。パスはすべてリポジトリ直下からの相対。

## 準備

```bash
git fetch origin && git switch suzaki && git merge origin/main   # CLAUDE.md の作業手順
npm ci            # 約50秒
```

apt でのインストールは不要（コンテナ同梱の Chromium `/opt/pw-browsers/chromium` を driver が自動で使う）。
Upstash の環境変数（`KV_REST_API_URL` 等）が無ければ、サーバーは
`data/bootstrap-spots.json` を初期値にした**メモリ内DB**で動く（再起動で元に戻る）。

## 起動（エージェント向け）

```bash
# 開発サーバー（Vite middleware、ポート3000）。管理画面も使うならキーを渡す
(LESPOT_ADMIN_TOKEN=devtoken-123456789012345678901234 npm run dev > /tmp/dev.log 2>&1 &)
sleep 7; curl -s localhost:3000/api/spots | head -c 100   # {"schemaVersion":1,"spots":[...
```

### driver で操作する

```bash
node .claude/skills/run-lespot/driver.mjs home      # 地図トップを撮影＋押せるボタン名を一覧表示
node .claude/skills/run-lespot/driver.mjs detail    # 一覧を開く→先頭スポット→詳細パネルを撮影
```

画像は `/tmp/lespot-shots/<name>.png`。失敗したステップは `FAIL ...` と `failure.png` を出し、exit 1。
ステップは順に実行される（`click=` はボタン/リンクのアクセシブル名の部分一致）:

```bash
# スマホ表示・現在地を栄に許可して、カテゴリ「休憩（rest）」＋直線1km以内で絞り込み（4件）
node .claude/skills/run-lespot/driver.mjs --mobile --geo=35.1691,136.9084 \
  wait=2500 click=検索条件を開く select=カテゴリ=rest select=直線距離=1000 click=この条件で探す \
  wait=800 shot=m-1km 'eval=document.querySelectorAll("article").length' text=白川公園

# 管理画面（ログイン→一覧表示）
node .claude/skills/run-lespot/driver.mjs --url=http://127.0.0.1:3000/admin.html \
  wait=1500 fill=管理キー=devtoken-123456789012345678901234 click=ログイン \
  wait=1500 shot=admin text=鶴舞公園
```

ステップ一覧: `shot=名前` `click=名前` `fill=ラベル=値` `select=ラベル=値` `key=Escape`
`wait=ms` `text=文字列`（無ければ失敗） `buttons`（表示中のボタン名） `eval=JS`。
`select=` の値は `<option>` の value（カテゴリは `all,rest,smoking,toilet,charging,cafe`、直線距離は `500,1000,3000,10000`）。
選択肢は `'eval=[...document.querySelectorAll("select")].map(s=>[...s.options].map(o=>o.value).join(","))'` で確認できる。
オプション: `--url=` `--mobile`（iPhone 13） `--geo=緯度,経度`（未指定は位置情報拒否） `--out=` `--real-tiles`。
撮った画像は Read で必ず目視する。

### APIだけ確認する

```bash
curl -s localhost:3000/api/spots | head -c 200
curl -s -o /dev/null -w "%{http_code}\n" localhost:3000/api/admin/spots    # キー無し → 401
curl -s -H "Authorization: Bearer devtoken-123456789012345678901234" localhost:3000/api/admin/spots | head -c 100
```

## 本番ビルドで起動

```bash
npm run build                                   # data:validate → tsc → vite build（約5秒）
(npm start -- --port 3001 > /tmp/prod.log 2>&1 &); sleep 5
node .claude/skills/run-lespot/driver.mjs --url=http://127.0.0.1:3001 detail
```

## テスト

```bash
npm run check     # typecheck・lint・prettier・vitest・build。約20秒。PR前に必須
# E2E（2026-12-05に現行UIへ合わせた。21件）
E2E_BASE_URL=http://127.0.0.1:3001 E2E_CHROMIUM_PATH=/opt/pw-browsers/chromium \
  npx playwright test --trace off --reporter=line
```

## 停止

```bash
pkill -f "tsx server.ts"
```

このコマンドは単独で実行する。`bash -c '...; pkill -f "tsx server.ts"'` のように同じシェルに入れると、
そのシェル自身のコマンドラインにも一致して自分ごと終了する（`Terminated`）。

## 人が使う場合

`npm run dev` → ブラウザで http://localhost:3000 。地図タイルはインターネットの OpenFreeMap から読む。

## 注意（ハマりどころ）

- **地図タイルはクラウドコンテナから取れない**（`tiles.openfreemap.org` がプロキシで403）。
  そのままだと MapLibre の `load` が来ず「地図を読み込めません」と出る。driver は
  OpenFreeMap へのリクエストを**白地の最小スタイル＋空タイル**に差し替えるので、ピン・ズーム・詳細パネルは本物のコードで動く。
  道路は描かれない（灰色の背景にピンだけ）のが正常。実タイルが取れる環境だけ `--real-tiles`。
- 最小スタイルにも `openmaptiles` ソースが必要。`googleLikeMapStyle()` が岩・湿地レイヤーを
  そのソースで足すため、無いと `source "openmaptiles" not found` エラーになる。
- 開発サーバーは HMR を切っている（`server.ts` の `hmr:false, ws:false`）ので、ブラウザに
  `WebSocket closed without opened` が出るが無害。driver は表示から除外する。
- 位置情報を許可しないと「位置情報が許可されていません（栄周辺を表示）」のトーストが出て、栄中心で表示される。
  起動直後の画面ではピンが画面端に寄って見えることがある（栄中心・ズーム16のため）。`detail` を使うと選んだスポットへ地図が移動する。
- 一覧の件数バッジ（24）はAPIの件数（25）と一致しない。初期の検索半径が3km（`src/lib/config.ts`）で、栄から約6kmの新瑞橋駅が外れるため。管理画面は全25件。
- リポジトリの `@playwright/test` 1.64.1 用ブラウザはコンテナに無い。driver と E2E は
  `/opt/pw-browsers/chromium` を指定して動かす（`npx playwright install` はしない）。
- `npm run test:e2e` を引数なしで実行すると、`playwright.config.ts` の webServer がビルド済みの `dist/` を
  `vite preview`（ポート4173）で配信する。先に `npm run build` が必要。起動済みのサーバーを使うなら `E2E_BASE_URL` を指定する。
- E2E は `/api/spots` などの応答を差し替えて動かす（`vite preview` にはAPIが無い）。ログイン後の操作はE2Eに無く、単体テスト（`tests/user-features.test.tsx`）で確かめている。
- driver.mjs は `npm run check` の ESLint／Prettier の対象。編集したら `npx prettier --write .claude/skills/run-lespot/` を実行する
  （先頭の `/* global process, Buffer, console */` は ESLint の no-undef 対策なので消さない）。

## トラブルシューティング

- `Cannot find package 'playwright'` → リポジトリ外に置いたスクリプトから import している。
  driver は `@playwright/test`（リポジトリの node_modules）を import するので、リポジトリ内で実行する。
- `EADDRINUSE` → 前のサーバーが残っている。`pkill -f "tsx server.ts"`。
- 管理画面のログインが通らない → サーバー起動時に `LESPOT_ADMIN_TOKEN` を渡していない（`/api/admin/spots` が常に401）。
