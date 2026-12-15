# 2026-12-11 最初に開いたとき近くのピンが画面に入るようにする／ピンを押せる範囲を 44px にする（ざき／Claude）

位置情報を許可しないと栄のズーム16で開き、公開中の25件はどれも画面に入らなかった（一番近いピンでも約820m）。また、ピンのボタンは 34×40px で、`design.md` の「押せる範囲 44px 以上」に足りなかった。計画の「オーナー判断が要る点」はオーナーの指示で既定の案のまま実装した（`NEXT_WORK.md` のオーナー待ちに1行）。

## やったこと

作業1（初期表示）：

- `src/lib/initialView.ts`（新規）：起点を画面の中心にしたまま、近い順の先頭5件のピン（しずく形の svg。地点から見て左右17px・上24px・下16px）が、画面から部品の余白を除いた範囲に全部入る、いちばん大きいズームを返す純粋関数 `fitZoomAround`。最大16・最小13。対象が0件・画面の大きさが0・余白を除くと中心のピンも入らない画面では16。余白は `fitPaddingFor`（幅 799px 以下：上118・右66・下88・左12、800px 以上：上78・右72・下88・左16。実際の部品の位置を 1280×800・390×844・320×740 で測り、8px ほど足した値）。
- `src/components/map/MapView.tsx`：
  - `fitReady`（読み込みと共有URLの処理が終わった）が true になったときに1回だけ、`jumpTo` で起点を中心に合わせる。利用者が先に地図を動かしていた（originalEvent のあるドラッグ・ズーム、ズームのつまみ、ダブルタップのスライド）とき、スポットへ動かす指示が先に出ていたとき、確認待ちの投稿の「地図で見る」が先にあったときはしない。
  - `cameraKey` での移動は、`cameraFit` が true（現在地・地域）なら同じ決まりのズーム、false（共有URL・検索候補・保存済み）ならズーム16（今までどおり）。
  - 合わせ込み（起動時の `jumpTo`、現在地・地域の `flyTo`）は `{ originalEvent: undefined }` を付けて、「このエリアを検索」を出さない。スポットへの `flyTo` は今までどおり（下の「残り」）。
- `src/app/App.tsx`：`cameraFit` の状態を足し、`setCameraKey` の5か所で true／false を決める。`fitReady` には既存の `linkSettled` を渡す。
- 現在地は計算に使うだけで、URL・ログ・ストレージに書いていない（`initialView.ts` は値を返すだけ。E2E で `location.href`・`localStorage`・`sessionStorage` に座標の文字列が無いことを確かめた）。

作業2（押せる範囲）：

- `src/components/map/MapView.module.css`：`.pin` を 44×44（角の丸み 6px）にし、アイコン（34×40）は中央のまま。選択中（`.pin.active`）は 48×48（アイコンが 2px 上へ動いて 1.13 倍になるので、アイコンの中心の周り 44×44 が収まる大きさ）。アイコンの `translateY` は、ボタンを 4px 上げた分を引いた値にした（通常 −4→0、hover −5→−1、選択中 −6→−2）。
- `MapView.tsx`：スポットのピンの `Marker` に `offset: [0, -4]` を付け、押せる正方形の中心をアイコンの箱の中心（地点より4px 上）に合わせた。
- 凡例（`PinLegend.tsx`・`PinLegend.module.css`・`PinShape.module.css`）は変えていない。

文書：`design.md`（Initial viewport に2行、Place experience のピンの行、Viewport search）、`docs/DECISIONS.md`（2026-12-11 の節）、`NEXT_WORK.md`（候補20とオーナー待ち1行）。

## 計画と違う点

- 条件4（栄の中心と約100m 以内のデータでズーム16のまま）は、幅 320 では満たさない（15.58 になる）。東へ約100m のピンがズーム16では右のズームのつまみ（とその上の右上の列）の余白に掛かるため。余白の決まりどおりの結果として、E2E は 320 幅だけ「15.5 以上で3件とも画面に入る」に置き換えた。既存の E2E（`pin-overlap.spec.ts` ほか）は 320 幅でも全部通る。テストで FAIL と判定されたが、指揮役の決定（2026-12-11）で今の動きを受け入れ、計画の条件4 を「幅320では 15.5 以上で、3件とも画面に入る」と読み替えた（`docs/DECISIONS.md` にも記載）。
- 「画面に入るピン」を測る E2E では、位置情報を断ったときの知らせ（8秒で自動で消える一時的な知らせ）を閉じてから測った。スマホ幅ではこの知らせが近いピンに重なることがある（合わせ込みの余白では一時的な知らせを避けない。`design.md` に書いた）。
- 条件11（地域「久屋大通」）は、最初は一覧を閉じてから測った。レビューの指摘で一覧の分も避けるようにし、今は一覧を閉じずに測る（下の「レビュー・テストの後の手直し」）。
- 初めは `markUserMove` を「originalEvent が有るときだけ数える」に変えたが、検索候補で開いたスポットへの `flyTo` の後に「このエリアを検索」が出る今の動きが変わり、既存の `notices.spec.ts` が落ちたので戻した。合わせ込みの移動にだけ空の originalEvent を渡す形にした。
- 計画の「既存 E2E の手直し」は0件（直さずに全部通った）。
- タイルは、`initial-view.spec.ts` ではテスト用の空のタイルを返した（タイルを止めると地図の警告が上 84px に出て、上の方のピンを覆うため。`map-load.spec.ts` と同じ方法）。`pin-hit-area.spec.ts` は既存の spec と同じくタイルを止めた。

## レビュー・テストの結果と手直し

- レビュー：APPROVE（SHOULD 1件、NIT 4件）。テスト：完了条件26件のうち、条件4の幅320だけ FAIL（15.58）、ほかは PASS。テスト役が `tests/e2e/initial-view-extra.spec.ts` と `tests/e2e/pin-visual-extra.spec.ts` を足した（このコミットに含める）。
- テスト役が noda の158件（`origin/noda` の `data/spots/` を合わせたデータ）で試した結果：3幅（desktop・mobile・narrow の順）のズーム／画面に入るピンは 14.62／20、14.07／7、13.52／15。3幅とも近い順5件は全部入る。
- 条件4：指揮役の決定で今の動きを受け入れた（上の「計画と違う点」）。`initial-view-extra.spec.ts` の条件4は、narrow だけ期待を「15.5 以上・16 未満で、3件とも画面に入る」に直した（位置情報の知らせを閉じてから見る）。
- SHOULD（地域を選ぶと一覧が開いて近いピンを隠す）：
  - `cameraFit` で動かすときに一覧（`#results`）が開いていれば、その分も避ける（`MapView` の `fitAvoidPanel`、`initialView.ts` の `addPanelRoom`）。スマホ幅は下に一覧の高さ＋8px、PC は左に一覧の右端＋16px。一覧を開いたまま現在地ボタン・「現在地から探す」を押したときも同じ。
  - 一覧の大きさは実際の要素を `offsetLeft`・`offsetWidth`・`offsetHeight` で測る（測れないときは CSS と同じ定数 `RESULTS_PANEL_FALLBACK`：高さ170px、左16px・幅412px）。理由：スマホ幅の一覧は peek・half・full で高さが変わり、定数では開いている大きさに合わないため。開いた直後の動き（transform）に左右されないよう、`getBoundingClientRect` ではなく offset の値を使う。
  - スマホ幅で地域を選んで一覧を新しく開くときは、小さい表示（peek、170px）で開くようにした（`chooseArea`）。half（画面の約68%）のままでは、起点を中心にしたまま一覧の上に近いピンを入れる場所が無いため。開いていた一覧の大きさは変えない（その場合、half・full では入らずズーム16のまま）。
  - E2E：地域「久屋大通」を選んだあと一覧を閉じずに、近い順5件が一覧に隠れずに画面に入ることを3幅で確かめた。
- NIT1：地図を作る effect の片付けで `initialFitDone`・`userMoved` を戻し、地図を作り直したとき（開発時の StrictMode）に起動時の合わせ込みをやり直す。スポット・確認待ちの投稿へ動かしたことは別の ref（`initialFitBlocked`）に持ち、作り直しでも消えない。
- NIT2：`tests/map.test.tsx` で、合わせ込みの `jumpTo`・`flyTo` の第2引数が `{ originalEvent: undefined }`、スポットへの `flyTo` は第2引数なしであることを確かめる。一覧を避ける合わせ込みの単体テストも足した。
- NIT3：`initial-view.spec.ts` の「16のまま」の試験は、`waitForTimeout` をやめ、`[data-map-state="loaded"]` と一覧の件数（現在地のときは現在地の印が画面の中心に来ること）を待ってから判定する。手直しの中で、「3km以内に無いデータ」の試験のスポット名に「テスト用」が入っていて、公開データとして読み込めず（読み込みの失敗の経路になり）、本来の場合を試していなかったことが分かった。名前を「検証専用の遠いスポット」、場所を栄の南約5.5km にして直した。
- NIT4：`App.module.css`・`WhooBottomDock.module.css`・`SlideZoomControl.module.css` に「`initialView.ts` の `fitPaddingFor` と合わせる」の1行コメントを足した。

## 再レビュー・再テストの結果と手直し

- 再レビュー：APPROVE（SHOULD 1件、NIT 1件）。再テスト：PASS（E2E 537 passed・0 failed・351 skipped。dev の StrictMode の下でも initial-view 系 48 passed）。
- SHOULD：起動時の合わせ込みも、開いている一覧を避ける（`fitAvoidPanel` を起動時の effect でも使う。依存に足したが、`initialFitDone` で二重には動かない）。一覧が開いている例：読み込み中に一覧ボタンを押した、共有URLのスポットが絞り込みに合わず一覧を出した。`design.md` の Initial camera の行を合わせて直し、単体テストを1件足した。
- NIT：`chooseArea` の判定を `activePanel !== 'results'` にした（読み込みの失敗で一覧が出ているときに peek へ縮めない）。

## 測った値

初期表示（公開データ25件、位置情報なし。E2E の注記と手元の計測）：

| 画面                        | ズーム | 画面に入るピン | 近い順5件 |
| --------------------------- | ------ | -------------- | --------- |
| 1280×800（手元の計測）      | 14.47  | 12             | 全部入る  |
| 1280×720（E2E desktop）     | 14.26  | 12             | 全部入る  |
| 390×844（手元の計測）       | 13.65  | 8              | 全部入る  |
| 390×664（E2E mobile）       | 13.65  | 6              | 全部入る  |
| 320×740（手元・E2E narrow） | 13.31  | 7〜8           | 全部入る  |

手元の計測の数は、位置情報の知らせを閉じずに数えたもの（知らせに隠れたピンは数えない）。E2E は知らせを閉じてから数えた。

- 地図の中心は栄のまま（ピンの位置から求めた画面の中心が、栄から 0.0005 度以内）。「このエリアを検索」は出ない。一覧は24件のまま。
- 現在地を栄の西約1km（35.1700, 136.8975）にしたとき：desktop 16（7件）、mobile 15.38（6件）、narrow 14.84（7件）。現在地の印は画面の中心 ±2px。3km 以内にスポットが無い現在地（34.95, 137.17）では16。
- 合成データ150件（栄から3km以内、spec の中で作る）：desktop 15.42、mobile 14.14、narrow 13.6。開いてから `data-map-state="loaded"` まで 647ms・795ms・1029ms（並列実行中の値。合格の線は設けていない）。
- ピンのアイコンの見た目（条件17）：地図の中心のピン（ズーム16）の svg の箱は、変更前の main の build（作業ツリーは変えず、build のコピーを別ポートで配信）でも変更後でも 34×40px、地点に対する箱の中心のずれ (0, −4px)。同じ `pin-hit-area.spec.ts` を main の build に流すと、見た目の試験と28px の2件の試験は通り、押せる範囲の試験（9点・角・選択中・キーボードの枠）は落ちる（試験が違いを見分けている）。
- 画面写真（リポジトリに入れない）：`C:\Users\shota\AppData\Local\Temp\claude\s\688257869360\scratchpad\initial-view\final-1280x800.png`・`final-390x844.png`・`final-320x740.png`。目で見て、近い5件が部品に隠れずに見えること、「このエリアを検索」が出ないことを確かめた。

## 検証

- `npm run typecheck`：成功。
- `npm run lint`：成功（警告0）。
- `npx prettier --check . '!.claude/**'`：成功（`.claude/` は手元の作業用でコミットしないため外した）。
- `npm test`：37ファイル・1992件 成功（新規 `tests/initialView.test.ts` 9件、`tests/map.test.tsx` に5件）。
- `npm run build`：成功。
- E2E 全体（build の後）：513 passed・348 skipped・0 failed。skipped の348は変更前の main の build に同じ spec（新規2つを除く）を流したときと同じ数（WebGL の無い経路など既存のもの）。
- 新規2つの spec ＋ `pin-overlap`・`pin-icons-extra`・`spot-link` を `--repeat-each=3`：399 passed・24 skipped・0 failed。最後の状態で新規2つだけを `--repeat-each=3`：135 passed・0 skipped・0 failed。
- レビュー・テストの後の手直しの後（最終）：typecheck・lint・Prettier（`.claude/` を除く）成功。`npm test` 37ファイル・1995件 成功。`npm run build` 成功。E2E 全体（build の後）525 passed・348 skipped・0 failed（skipped は main と同じ数）。`initial-view`・`initial-view-extra`・`pin-hit-area`・`spot-link` を `--repeat-each=3`：342 passed・0 failed。
- 1回目の E2E 全体で、`spot-link.spec.ts` の「falls back to the normal screen for an unknown id」（narrow）が axe の `aria-prohibited-attr`（地図の入れ物 `div` の `aria-label`）で1回落ちた。その後の単独実行・`--repeat-each=3`・E2E 全体2回では再現しない。変更前からある `div` の `aria-label` なので、今回の変更とは別の揺れとして残りに書く。
- `npm ci`：NOT_RUN（依存は変えていない）。
- 初回表示の速さ（I-19、`npm run perf:map`）：NOT_RUN（手元の `cf:dev` は D1 が空で合わせ込みが起きない。本番へ反映した後に `--label after-initial-view` で測り、`docs/worklog/2026-12-06-zaki-map-performance.md` と比べる）。
- 実機（iOS Safari・Android Chrome）：NOT_RUN（I-11）。

## 残り

- ピンの先が地点を指していない：ボタンの中心（アイコンの箱の中心より4px 下）が地点で、しずく形の先は地点の約14px 下、内側の丸の中心は約8px 上。直すとアイコンが約14px 上へ動くので、別の PR で決める（オーナー待ち）。
- 検索候補・保存済み・共有URLでスポットへ `flyTo` した後に「このエリアを検索」が出る（以前からの動き。プログラムの移動を利用者の移動として数えている。既存の `notices.spec.ts` がこの動きを前提にしている）。直すなら別の PR で。
- 利用者の投稿のピン（30×30px）と確認待ちの投稿の目印は 44px 未満のまま。
- 中心どうしが 17〜22px の近さの2件では、下のピンの中心が上のピンの範囲に入って押せない（拡大すれば押し分けられる）。公開データの下園公園の3件（15〜45m）はズーム13〜14.5 で見た目も重なる。クラスタは作らない決まり。
- 縮尺が下がるので初回に取るタイルが増える（本番で `perf:map` を測って量を書く）。
- `design.md` の Initial viewport の「現在地の許可はボタンを押したときだけ求める」と、起動時に求めているコードの食い違い（`NEXT_WORK.md` 候補8 で既出）。今回の決まりは起動時に求める今の動きを前提に書いた。
- `spot-link.spec.ts`（narrow）の axe の揺れ（上の「検証」）。
- スマホ幅で一覧（peek を含む）が開いていると、右下の現在地ボタンがシートの下に隠れて押せない（main でも half で同じ。検索条件の「現在地から探す」なら押せる）。
- PR 作成・main へのマージ・本番への反映はまだ。

## 本番への反映（2026-12-12）

- PR #49 をマージ（CI 緑：`npm run check`・削除と巻き戻しの確認）。`npm run build && npx wrangler deploy`、Version ID `2fb03e2a-682e-4b12-afb2-7583c0e6196e`。D1 の変更なし。
- `npm run check:live`：OK 18・WARN 0・FAIL 0。
- 公開URLを手元のブラウザ（1179×1248、位置情報なし）で開き、地図は loaded・ズーム 15.28 で、近くのピンが画面に入ること、ピンのボタンが 44×44 であることを確かめた（反映前は同じ画面にピンが0件だった）。
- 初回表示の速さ（`npm run perf:map -- --label after-pr49`、各条件5回の中央値）。2026-12-06 の変更前の値と比べる。

| 条件         | 操作できるまで | タイルが揃う | 転送量（kB） | 2026-12-06（操作／タイル／転送量） |
| ------------ | -------------- | ------------ | ------------ | ---------------------------------- |
| mobile cold  | 1229           | 7192         | 1225.6       | 1191 ／ 9081 ／ 1602.3             |
| mobile warm  | 218            | 815          | 7.2          | 391 ／ 1202 ／ 14.0                |
| desktop cold | 289            | 2607         | 2798.1       | 284 ／ 2071 ／ 2132.5              |
| desktop warm | 80             | 380          | 7.2          | 123 ／ 419 ／ 12.5                 |

- 操作できるまでの時間は変わらない（差は5%以内）。desktop cold は縮尺が下がって pbf が6件になり、転送量が約666kB 増え、タイルが揃うまで約540ms 遅くなった。mobile cold は 12-06 の改善の後なので、転送量・時間とも12-06の変更前より小さい。
- 上の「残り」の「PR 作成・main へのマージ・本番への反映はまだ」と「本番で `perf:map` を測って量を書く」は、この節で済んだ。
