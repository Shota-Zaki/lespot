# 2026-12-06 ざき：地図スタイルの自前化と障害時の縮退（I-18）

## やったこと

オーナー決定（2026-12-06。`docs/DECISIONS.md`）に沿って実装した。

- **自前のスタイル**：`public/map-style.json` を追加。OpenFreeMap の bright を `src/lib/roadMapStyle.ts` の `googleLikeMapStyle`（今の公開版の見た目）で変換し、バス停を外したもの。tiles・glyphs・sprite の参照先は OpenFreeMap のまま。`metadata` に元の URL（`lespot:source`）・取得日（`lespot:fetchedOn`）・生成方法を入れた。
- **再生成**：`scripts/map-style.ts` と `npm run map:style`。bright を GET → `buildMapStyle`（`roadMapStyle.ts`）→ prettier で整形して書き出す。画面側の `transformStyle` はやめた。
- **バス停の判定**：OpenFreeMap の実タイル（栄周辺 z14 の9枚、`@mapbox/vector-tile` で中身を確認）では、バス停は `class: bus`／`subclass: bus_stop`（1,688件）、バスターミナルは `class: bus`／`subclass: bus_station`（15件。オアシス21・名古屋駅ハイウェイバスターミナルなど）、駅は `class: railway`／`subclass: station|subway`。bright では `poi_r1`・`poi_r7`・`poi_r20`（記号名は class）と `poi_transit`（class が airport・bus・rail）の4レイヤーにバス停が出る。4レイヤーすべてのフィルターに `["!=", ["get", "subclass"], "bus_stop"]` を足した（駐車場の除外と同じ仕組み `HIDDEN_POI`）。バスターミナルと駅は残した。
  - 最初は `class: bus` ごと外したが、オアシス21の名前まで消えたため「バス停」だけに絞った。バスターミナルも消す場合は `HIDDEN_POI` に `['class', 'bus']` を足して `npm run map:style` で作り直す。
- **MapView**：スタイルは `/map-style.json`（同じオリジン。CSP の `connect-src 'self'` で取れる）。`AttributionControl` に `customAttribution` を入れ、スタイルを読めなくても帰属表示が残るようにした（スタイル側の attribution と同じ文なので MapLibre が1つにまとめる。実ブラウザで1回だけの表示を確認）。状態を `ok | unavailable | tilesFailed` に分け、`tilesFailed` には「地図を再読み込み」（`setStyle(URL, { diff: false })`。次の `idle` までにエラーがなければ警告を消す）、`unavailable`（コンストラクタ例外）はボタンなし。警告文は今のまま。ピン・投稿・現在地の effect は変えていない。
- **MapBoundary**：「地図を再読み込み」ボタン（`location.reload()`）。
- **稼働点検**（`scripts/live-check.ts`）：「地図スタイル」は自サイトの `/map-style.json`（version 8 の JSON か。HTML が返ったら置かれていないので WARN。トップに届かなければ省略）、「TileJSON」は `vector_layers` に `transportation` があるかを見る。`styles/bright` の確認はやめた。
- **文書**：`docs/DECISIONS.md`（2026-12-06 の決定）、`AGENTS.md`・`design.md` の「道路だけ」の記述、`TASKS.md` の I-18、`docs/TEST_PLAN.md`、`docs/OPERATIONS.md`（再生成の手順と3つの状態）。

## 検証

| コマンド                                                                               | 結果                                                                                                                        |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`                                                                               | 成功                                                                                                                        |
| `npm run check`                                                                        | 成功（typecheck・lint・format・Vitest 21ファイル219件・build）                                                              |
| `npx playwright test`（`npm run build` 後、手元の chromium_headless_shell-1243）       | 85 passed、2 skipped（既存の `keyboard-sheets.spec.ts` の PC 幅だけのテスト）                                               |
| `npx playwright test tests/e2e/map-degraded.spec.ts --repeat-each=3`                   | 18 passed（3幅×2件×3回。WebGL は headless でも使えたので skip なし）                                                        |
| 実通信の画面確認（`vite preview` ＋ Playwright、1280×800、位置情報オフの初期表示 z16） | バス停の記号・名前が消え、駅（栄・栄町・久屋大通）とオアシス21は残る。警告なし、帰属表示は1回だけ。本番も同条件で撮影し比較 |

画面写真（手元の一時フォルダ。リポジトリには入れていない）：新 `lespot-map-new.png`、本番 `lespot-map-prod.png`。

E2E の新しい spec（`tests/e2e/map-degraded.spec.ts`）は、タイルを止めた状態で警告・再読み込み・帰属表示・一覧・スポット選択・外部地図リンク（Google Maps の経路は差し替え）・axe 違反0・横はみ出しなしを確かめ、タイルを「取れる」状態（空のタイル・テスト用の TileJSON）に戻して再読み込みすると警告が消えることも確かめる。スタイルを止めた場合も、帰属表示と再読み込みボタンが出る。実タイルには繋がない。

## OpenFreeMap の利用条件（2026-12-06 確認）

- https://openfreemap.org/ ：公開インスタンスは無料、表示回数・リクエスト数の上限なし、登録・APIキー・Cookie なし。
- https://openfreemap.org/quick_start/ ：スタイルを手直しするときは、スタイル JSON を自分で置き、その URL を MapLibre に渡す。
- https://openfreemap.org/tos/ ：現状のまま提供。自動的なデータ収集は禁止（オフライン保存の例外あり）。スタイル JSON は `npm run map:style` を人が実行したときに1回取るだけで、タイルは集めない。
- 有料の地図サービスへは切り替えていない。

## NOT_RUN・残り

- 本番反映（`npm run build && npx wrangler deploy`）と公開URLでの確認：NOT_RUN（commit・デプロイしない指示のため）。反映後に `npm run check:live` の「地図スタイル」が OK になることを確かめる。
- 実機（iOS Safari・Android Chrome）での表示：NOT_RUN。
- MapLibre の `error` は、通信以外（スタイルとタイルの食い違いなど）でも来る。今は全部 `tilesFailed` にしている。実タイルでは警告が出ないことを確認済み。
- commit・PR：まだ（オーナーの確認待ち）。`tests/SheetGrip.test.tsx` の改行コードだけの差分は対象外。

## レビュー指摘への対応（2026-12-06）

- **design.md**：38行目の「light neutral road-only map base」を、自前の bright ベース（駐車場・バス停なし。2026-12-06 決定）に書き換え、旧表現を「replaces the earlier …」で残した。77行目に「2026-12-06 self-hosted bright map」節を新設し、84行目の「2026-10-27 road-only map」節は「replaced on 2026-12-06, see `docs/DECISIONS.md`」と書いて過去の内容（Positron を実行時に変換、ラベル等を消す）をそのまま残した（前回の差分で書き換えていた1行目も元の文に戻した）。
- **README.md:39**：地図の説明を bright ベース・自前スタイル・`npm run map:style` に合わせた。
- **TASKS.md:181**（I-16 の制約）：「道路のみのベースマップを維持する」を、2026-12-06 決定の自前スタイルを維持する、に変更（旧表現を括弧で残した）。
- **NEXT_WORK.md:30・40・44**：git blame で3行ともざき側（zaki／Claude）の記述と確認したため、過去の記述は残し、2026-12-06 以降は自前スタイルである旨の注記だけを足した。
- **sprite の版固定への備え**：`scripts/live-check.ts:418-460` 付近。スタイルの形式が正しいとき、`sprite` に `.json` を付けた URL を GET（ヘッダーなし）し、200 かつ HTML でなく JSON のオブジェクトなら OK、それ以外（404・HTML・解析失敗・配列・通信失敗・sprite の URL なし）は「記号画像（sprite）」の WARN（FAIL にしない）。WARN の文に `npm run map:style` での作り直しを書いた。テストは `tests/live-check.test.ts:368-420` に3件（OK・WARN 6通り・スタイル不正時は取りに行かない）。既存の「GET だけ・ヘッダーなし」のテストも sprite の呼び出しを含めて通る。実際の `https://tiles.openfreemap.org/sprites/ofm_f384/ofm.json` は 200 `application/json`（2026-12-06 確認）。
- **docs/OPERATIONS.md**：点検表に sprite の行、表の下に説明（58行目）、「タイル（地図）の障害」に「記号画像の版」（141行目。WARN が出たら `npm run map:style` で再生成し `git diff public/map-style.json` を確かめる）を追加。
- **MapView のフォーカスと status**：`src/components/map/MapView.tsx`。`role="status"` を警告の `<p>` に移し（661行目）、ボタンは status の外に出した。再読み込みが成功して警告を消すとき、ボタンにフォーカスがあれば、MapLibre がキーボード操作用にフォーカス可能にした canvas（`getCanvas()`、tabIndex>=0）へ、なければ地図の要素に `tabIndex=-1` を付けてフォーカスを移す（317-334行目）。ボタンにフォーカスがなければ動かさない。単体テストを `tests/map.test.tsx:332-388` に4件（status は `<p>` でボタンを含まない・地図の要素へ移る・canvas があれば canvas へ・フォーカスがほかにあれば動かさない）。
- **E2E**（`tests/e2e/map-degraded.spec.ts`）：ボタンを status の外から探すように直し、status の中にボタンがないこと（107行目付近）と、タイル復旧後の再読み込みで警告が消えた後にフォーカスが地図の中にあること（153-160行目）を足した。

### 検証（指摘対応後）

| コマンド                                                                                                                                                                                           | 結果                                                                        |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `npm ci`                                                                                                                                                                                           | 成功                                                                        |
| `npm run check`                                                                                                                                                                                    | 成功（終了コード0。typecheck・lint・format・Vitest 21ファイル226件・build） |
| `E2E_CHROMIUM_PATH=%LOCALAPPDATA%\ms-playwright\chromium_headless_shell-1243\chrome-headless-shell-win64\chrome-headless-shell.exe npx playwright test tests/e2e/map-degraded.spec.ts`（build 後） | 6 passed（3幅×2件。skip なし）                                              |

### NOT_RUN・残り（指摘対応分）

- E2E の全件（`npx playwright test`）：今回は `map-degraded.spec.ts` だけ実行。全件は NOT_RUN（前回の全件実行は上の表）。
- `npm run check:live` の本番での「記号画像（sprite）」：NOT_RUN（デプロイしていないため。本番の `/map-style.json` は反映後に sprite が付く）。
- 実機での再読み込み後のフォーカスと読み上げ：NOT_RUN。
- 文書の「道路だけ」の残り：`NEXT_WORK.md` の「2026-10-27 道路のみの地図」節（103行目〜）と `AI_WORK_STATE.md` の「最新状態 — 2026-10-27 道路のみの地図」節（143行目）は、日付つきの過去の記録なので直していない。文書全体の整合は I-23 で扱う。

## バスターミナルも消す（2026-12-06 オーナー決定）

- 画面を見たオーナーの判断で、バスターミナル（`class: bus`／`subclass: bus_station`。オアシス21など）も消す。`src/lib/roadMapStyle.ts` の `HIDDEN_POI` に `['class', 'bus']` を足し、`npm run map:style` で `public/map-style.json` を作り直した。`class: bus` をまとめて外すため、オアシス21などの名前も地図から消える（了承済み）。駅（`class: railway`）は残す。
- `tests/roadMapStyle.test.ts` の期待値を合わせた（`poi_transit` に `class: bus` を外す条件が入る）。`docs/DECISIONS.md`・`TASKS.md`（I-18）・`docs/TEST_PLAN.md` を更新。
- 上の「バス停の判定」の節で「バスターミナルは残した」とある部分は、この決定で置き換え。

## 本番反映（2026-12-06）

- PR #22（I-18・I-21・I-35 と docs をまとめたもの）を CI 緑でマージ（`a9448e2`）。新しいマイグレーションは無し（`wrangler d1 migrations list lespot --remote` で「No migrations to apply」）。`npm run build && npx wrangler deploy` で Version `08d68e20-cca3-469b-9eea-93cc65b9ffbb`。
- `npm run check:live`：OK 18件、WARN 0件、FAIL 0件（地図スタイル 123 レイヤー、sprite 264 記号、TileJSON に transportation、手元のビルドと同じ版）。
- 公開URLの画面：栄周辺の初期表示でバス停・バスターミナルの記号なし、駅は表示、警告なし、帰属表示1回。コンソールのエラーは Cloudflare Web Analytics の `beacon.min.js` が CSP（`script-src 'self'`）で止められる件だけ（反映前からあるもの。計測を使うかはオーナー判断）。
- NOT_RUN：実機（iOS・Android）、本物の OAuth。
