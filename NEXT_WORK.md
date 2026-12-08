# LeSpot — next work

Source repository: `Shota-Zaki/lespot`。変更は人ごとの固定ブランチ（ざき：`suzaki`、rikNoda2525：`noda`）から `main` への Pull Request で入れる（[CONTRIBUTING.md](CONTRIBUTING.md)）。旧 `suzaking/lespot` から移転済み。移転後のVercelのGit連携の状態は未確認。
Live: https://lespot.zakkolab.com/ （Cloudflare Workers ＋ D1、2026-12-05公開。旧サイト（停止はオーナーの判断待ち）：https://lespot.ai.studio/ （Google AI Studio）、https://lespot-lac.vercel.app/ （Vercel））
Design authority: [design.md](design.md).

## いまの状態と次の作業 — 2026-12-07（ざき担当分）

公開の状態（2026-12-07 に GET だけで確認。`npm run check:live` は OK 18件・WARN 0件・FAIL 0件）：

- 公開サイトは Cloudflare Workers ＋ D1 の https://lespot.zakkolab.com/ （2026-12-05 公開）。構成は [docs/CLOUDFLARE.md](docs/CLOUDFLARE.md)、運用は [docs/OPERATIONS.md](docs/OPERATIONS.md)。
- `/api/spots` は25件（`data/spots/` と一致。確認期限は全件 2027-01-04）。認証なしの `/api/admin/spots` は401。
- ログインは Google・LINE とも未設定（`/api/auth-providers` はどちらも false）。
- PR #27（画面の文言の事実合わせ）まで main へマージし、本番へ反映済み（2026-12-07）。

終わったもの（中身は `TASKS.md` の各節）：

- DONE：I-15・I-18・I-19・I-20・I-22・I-24・I-25・I-27。
- 実装済みで残りあり：I-21・I-26・I-28〜I-32・I-35。
- I-23（文書整合）は1本目を実施（`docs/worklog/2026-12-07-zaki-docs-sync.md`）。

次の作業の候補（ざき。オーナーの判断なしで進められるもの。**候補であり、台帳 `TASKS.md` に無いものを含む。タスク番号は振っていない**）：

1. I-23 の2本目：設計の文書（`docs/ARCHITECTURE.md`・`docs/API.md`・`docs/DATA_MODEL.md`・`docs/DETAILED_DESIGN.md` の本文、`design.md`・`docs/TEST_PLAN.md` ほかの旧構成の記述、`docs/DECISIONS.md` への 2026-12-05 の決定の追記）。
2. 公開前の画面の文言を要件書v3に合わせる（情報パネル、`index.html` の説明）。→ 実施済み（2026-12-07。情報パネル・`index.html` の説明・検索・詳細・現在地の知らせの24か所と、詳細の見出し「確認済み設備：」→「設備（出典の記載）：」。検索条件の選択中のボタンの配色（コントラスト不足）も直した。`docs/worklog/2026-12-07-zaki-ui-copy-facts.md`）。検索画面などの仮ボタン（近日公開の案内・LINE の案内・押した回数の計測を含む）は、オーナーの決定で 2026-12-07 に削除（`docs/worklog/2026-12-07-zaki-remove-fake-doors.md`）。
3. CI で E2E を動かす（I-35 の残り）。
4. スマートフォンでの重なりの残り（`docs/worklog/2026-12-06-zaki-pin-label-overlap.md`）。2026-12-08 に足した分：持ち上げた現在地ボタンがその場所のピンを覆う件と、320×740 で「投稿の続きを書く」と箱が重なる件（下の候補13 の「残り」）。 2026-12-08（知らせの置き場所）で分かった分：(a) 320×568 の画面では詳細のシートが高く、知らせはシートの上に置けず、既定の位置（画面の下から 146px。シートの中身に重なる）に出る。同じ画面でシートを出さずに書きかけの投稿があると、3行の知らせが「投稿の続きを書く」に 9px 重なる（実測。ボタンの中心は押せる）。(b) 800〜1111px の幅では、情報パネルを開いている間、知らせが情報パネルに重なる（800×720 で情報パネルの左端は 396px、知らせは 496〜784px）。背の低い横向きの画面は未計測（`docs/worklog/2026-12-08-zaki-notices.md`）。 修正1周目で分かった分：(c) スマホ幅で背の高い面（検索条件、全画面の検索、320×568 の詳細など）を出している間は、知らせが面の押せる部品をふさぐことがある。横向きの画面でも同じ。(d) 背の高いスマホ（390×844・393×852 など）の詳細の小さい表示では、2行の知らせが選んだスポットのピンの中心をふさぐ（1行なら押せる）。(e) パネルの上に置くと「投稿の続きを書く」か地図の中心のまわり（選んだスポットのピン・投稿する場所の十字）に重なるときは、パネルの上に置かず既定の位置に出すようにした（(d) はこれで解消。375×812・412×783・360×780・390×750・390×844・393×852 で確かめた）。残り（出典表示を避けると、知らせを下へ逃がせない）。修正2周目の後に実測（検証役）：320×480・書きかけあり・シートなしは、20字で知らせ (12,279,252,55) が「投稿の続きを書く」(94,274,132,40) の中心をふさぎ、39字ではボタン全体をふさいで十字に 1px 重なる。360×560 は 20字は重ならず、39字はボタンに 13px（中心は押せる）。320×568 は 20字は重ならず、39字は 9px（中心は押せる）。横向きの 664×390 は、ピンに 13px、十字と「投稿の続きを書く」に 15px（中心は押せる）。740×360 は、知らせ (197,172,302,42) が選んだピン (353,160,34,40) と十字の中心をふさぐ。390×664 で地図を動かすと、ピン (158,272,34,40) がシートの上の知らせに縦 18px 重なる（中心は押せる）。390×844・393×852 の一覧のシートでは、知らせが「地図で見る」1つの中心をふさぐ（計画が「重ねる」と決めた状態）。修正1周目の時点の実測（いまは未計測）：80字ほどの長い知らせは 320×568・390×520 でボタンの中心をふさいだ。見込み（未計測）：390×420 でも「投稿の続きを書く」に重なる。441〜799px の幅は未計測。知らせの戻り先でモーダルのシートを探すとき、DOM の最後の `[role="dialog"]` を「いちばん手前」としている。(f) 知らせの置き場所を決めるとき、ほかの部品を `aria-label`・`role`・DOM の構造で探している（`data-` 属性にそろえるのは今後）。
5. 現在地の更新で遠くのスポットの詳細が消える件（`TASKS.md` I-22 の「残り」）。検索候補・保存済み・共有URLからスポットを開くと、起点はそのスポットへ移るのに一覧の見出しが「栄から近い順」のままになる件も、同じ状態（`area`・`origin`）の話なので一緒に扱う。→ 実施済み（2026-12-07。起点の種類に「スポット」を足し、現在地の継続更新は起点が現在地のときだけ起点を動かす。共有URLの読み込み失敗→絞り込み変更→再試行で何も出ない件も直した。`docs/worklog/2026-12-07-zaki-origin-and-filter-consistency.md`。main へのマージと本番への反映はまだ）。
6. （候補）「？」と表示されたスポットが「充電」「屋内」の条件で結果に出る場合がある件（絞り込みとバッジの判定をそろえる。`src/lib/search.ts`。公開中の25件では起きていない。`docs/worklog/2026-12-07-zaki-ui-copy-facts.md`）。→ 実施済み（2026-12-07。屋根・電源の区分をスポットごとに1つ決め、バッジ・ワンタップ・検索条件・設備タグが同じ判定を使う。設備の文1件は、区切りで分けた節のすべてが屋根・電源の決まった形（「屋根あり」「屋根付きベンチ」「屋根はありません」「電源：なし」「コンセント利用可」など）に合うときだけ「あり」「なし」の根拠にする。屋根・電源の語を含むのに、形に合わない節が1つでも混ざる文（「屋根（未確認）」「屋根裏」「電源あり ※故障中」「電源あり・Wi-Fiなし」など）があれば「？」。肯定と打ち消しの根拠が両方あっても「？」。「コンセント有料」は「電源あり」ではなく「有料充電あり」、「充電スポット」は有料と書いていなければ「？」。公開中の25件の結果は変わらない。同じ作業記録）。
7. （候補）管理画面の入力欄の名前「確認済み設備テキスト」を、利用者向けの表示（設備（出典の記載））に合わせる（`src/admin/Admin.tsx`）。
8. （候補）現在地の許可を断った直後の知らせ（トースト）が検索バーに重なる（4秒で消える。390px に限らず 320px・PC でも検索欄の上に出る）。置き場所を変えるなら候補4と一緒に3幅で測り直す。起動時に現在地を求める動きと `design.md`（明示の操作のときだけ求める）のどちらを正とするかはオーナー待ち。2026-12-08 に足した「絞り込みを外して表示しました」も同じ場所に出て、出ている間（4秒）は検索欄・「検索条件を開く」・ワンタップ（PC では「充電」など）の上に重なる。置き場所は変えていない。 → 置き場所は実施済み（2026-12-08。知らせを1つの部品にして下へ移した。PC は下のドックの 12px 上（横は中央。中心は左から 640px より左へ行かない。最大幅 288px）。スマホ幅は、左端 12px・右端は 56px あけ、下端は画面の下から 146px。一覧・詳細・投稿の詳細・情報パネルの上に置けるときは、その上端の 12px 上（持ち上げた現在地ボタンがあれば、その 8px 上）。3幅の E2E で、検索欄・「検索条件を開く」・ワンタップ・右上の列を押せることを確かめた。`docs/worklog/2026-12-08-zaki-notices.md`。main へのマージと本番への反映はまだ）。残り：スマホ幅で背の高い面（一覧の既定・最大、「詳細を見る」、情報パネル、検索条件、全画面の検索、モーダルのシート）を出している間は、知らせが面の中身（画面の下から 146px の帯）に重なる。知らせの下にあるピンは、出ている間は押せない。位置情報を断っている利用者には、起動のたびに8秒出る。起動時に現在地を求める動きと `design.md` のどちらを正とするかは、今までどおりオーナー待ち。
9. （候補）検索候補・保存済みから開いたスポットが、いまの絞り込み（例：ワンタップ「充電」）に合わないと、詳細も一覧も出ない（検索語と半径だけを変え、ほかの絞り込みを残すため）。絞り込みを外して開くかの判断が要る。一緒に直す点：この「何も描かれない」状態のとき、起動時の最初の現在地が届いても起点が動かなくなった（2026-12-07 の起点の変更で、検索候補・保存済みから開いたスポットも「詳細を出している」扱いになったため。変更前は起点が現在地へ動いた）。→ 実施済み（2026-12-08。名前で選んだスポット（検索候補・Enter・検索履歴・保存済み）は必ず開く。いまの絞り込みに合わないときだけ、検索語と半径以外の絞り込みを既定に戻して「絞り込みを外して表示しました」と知らせる。合うときは絞り込みを残し、知らせない。「何も描かれないのに、詳細を出している扱いになる」状態に入る経路は、直した後のコードでたどり直して残っていないことを確かめた。共有URL・戻る進むは今までどおり。`docs/worklog/2026-12-08-zaki-chosen-spot-and-locate-button.md`。main へのマージと本番への反映はまだ）。
10. （候補）設備の文の「トイレなし」「机なし」「自販機なし」などの打ち消しが、トイレ・机・自販機の絞り込みと設備タグに一致する（屋根・電源は 2026-12-07 に直した）。
11. （候補）アプリの知らせ（「リンクをコピーしました」など）は自動で消えず、×を押すまで検索欄の上に残る（現在地の知らせだけ4秒で消える）。2026-12-08 に足した「絞り込みを外して表示しました」は4秒で消える（名前で次のスポットを選んだとき・絞り込みを変えたときにも消える）。知らせの×にキーボードのフォーカスがある間に自動で消えると、フォーカスが失われる（次の Tab は検索欄へ行く）。4秒は拡大表示や読むのが遅い利用者には短い恐れもある。消える長さ、フォーカス中は消さないか、を知らせ全体で決める。ほかの知らせは今までどおり残る。 → 実施済み（2026-12-08。自動で消すのは、読み逃しても困らない知らせだけ：「絞り込みを外して表示しました」「リンクをコピーしました」と現在地の4文。長さは8秒。失敗と、次の操作が要る知らせ（見つからない／合わないため表示していません／お気に入りの失敗／コピーできません／目印を出しました）は × まで残す。ポインターが載っている間と、× にフォーカスがある間は消さず、外れてから8秒を数え直す。知らせの中にフォーカスがある状態で知らせが無くなったら、直前にフォーカスがあった要素（無ければ、開いているモーダルのシートの見出し。それも無ければ「スポット一覧を開く」）へ移す。知らせの文は変えていない。`docs/worklog/2026-12-08-zaki-notices.md`）。残り：「通知を閉じる」の × は 22×22px のまま（下の候補16）。実機の読み上げソフトでの確認は NOT_RUN。現在地ボタンの上の吹き出しは今までどおり（失敗の文は次に現在地を求めるまで残り、成功の文は 3.5 秒）。 修正1周目（同じ作業記録）：タブを離れて戻っても戻り先を忘れない、モーダルのシートを開いている間は戻り先が無ければシートの見出しへ移す、現在地の再取得が成功したら失敗の知らせを消す、を直した。直していない点：モーダルのシートを開いている間、Tab はシートの中で折り返すので、キーボードでは × に届かない（以前から。Escape でシートを閉じれば届く）。× にフォーカスして Escape を押しても知らせは閉じない。タブが見えていない間も8秒を数える。同じ文を続けて出すと、読み上げソフトは2回目を読まない見込み（未確認）。
12. （候補）管理画面は、チェックを入れていない屋内・電源を `false` として保存する（未確認と「なし」を区別できない。画面は 2026-12-07 から `false` だけでは「屋根なし」「電源なし」と出さず「？」にする）。
13. （候補）スマホ幅では、詳細のシートが右下の現在地ボタンを覆っていて押せない（以前からの動き。詳細を閉じるか、検索条件の「現在地から探す」を使う）。候補4（スマートフォンでの重なりの残り）と一緒に扱う。→ 一部を実施（2026-12-08。799px 以下で、詳細のシートを小さい表示で出している間は、現在地ボタンをシートの上端の 12px 上・右端から 56px の位置へ持ち上げる。E2E で 390×664 と 320×740 を測り、検索・右上の列・名前のボタン・地図の警告・出典・知らせ・ズームのつまみ・シートと重ならないことを確かめた。PC は変えていない。`docs/worklog/2026-12-08-zaki-chosen-spot-and-locate-button.md`）。残り：「詳細を見る」で開いた間と、一覧のシートを出している間は、今までどおりボタンが隠れる。背の低い画面（持ち上げると右上の列に 8px より近づく高さ）では持ち上げない。名前が長い・設備タグが多いスポット、文字を大きくした端末、実機（iOS Safari・Android Chrome）では未確認。スマホ幅では、詳細のシートが下の「投稿」「保存済みの場所」も覆う（以前からの動き）。検証で分かった点（直していない）：(a) 持ち上げた現在地ボタンが、その場所にあるピンを覆う。例：390×664 で `/?spot=osm-bench-6344772940` を開くと「白川公園・科学館南側のベンチ」のピンがボタンの下になり、押すと現在地の取得が動く。320×740 の `/?spot=shimozono-park-bench-northwest` でも同じ。地図を動かせば押せる。(b) 320×568 の画面では、25件中24件でシートが高く、持ち上がらない（今までどおりシートの下）。(c) 320×740 で書きかけの投稿があると、「投稿の続きを書く」と持ち上げたボタンの箱が横 20px・縦 10px 重なる（どちらも中心は押せる）。 2026-12-08（知らせの置き場所）：持ち上げた現在地ボタンを出している間、知らせはそのボタンの上端の 8px 上に出る（390×664 で知らせ 12,235,322,55、ボタンの上端 298。320×740 で知らせ 12,265,252,73、ボタンの上端 346）。ボタンの中心は押せるまま（`docs/worklog/2026-12-08-zaki-notices.md`）。
14. （候補）屋根・電源の設備の文の読み方の残り（2026-12-08。経緯は `docs/worklog/2026-12-07-zaki-origin-and-filter-consistency.md` の3周目の節と `docs/worklog/2026-12-08-zaki-facility-remark-lines.md`）。→ 一部を実施（2026-12-08）。済み：設備の文は、どの行も「屋根の決まった形」「電源の決まった形」「設備の名前だけの行」のどれかでなければ、屋根・電源の両方を「？」にする（別の行・かっこの中に書いた料金・故障・時間・利用者の限定で「あり」「なし」と出さない）。`USBなし` は USB が無いとだけ読む。`屋根 あり`・`東屋`・`スマホ充電可` を読める形に足した。書き方を `docs/ADDING_SPOTS.md` と `docs/GEMINI_SPOT_PROMPT.md` に載せた。公開中の25件の結果は変わらない。残り：(1) 管理画面で屋根の区分・電源の種類を選んであるスポットは、設備の文が読めない・注記がある（別の行の「故障中」、同じ行の「※故障中」「有料」）だけでは「？」にしない（はっきり矛盾する文があるときだけ「？」。オーナー判断待ち）。(2) 「？」のままの書き方（`Wi-Fi・電源あり`・`屋内・冷暖房あり`・`屋根付きベンチ（3人掛け）`・`USB Type-Cあり`・`充電スポット`・`充電コーナー`・`屋内フードコート`）と、一覧に無い設備の名前の行（`ロッカー` など。行があるだけで屋根・電源が「？」）。読める形・設備の名前を足すかの判断。(3) `['電源なし', 'カウンター席あり']` は「電源なし」と読む（「カウンター席には電源あり」の意味で書かれた場合は読み違える）。`0席` も設備の行として通る。(4) 管理画面の設備の入力欄に、書き方の説明が無い。(5) `noritake-garden` の設備の行は文で書いてあるので、屋根・電源の行を足しても「？」になる（足すときは行を `椅子`・`ベンチ` に分けるか `amenities` を使う）。(6) `power: true` と `['有料充電スポット']` の組み合わせが「電源あり」になる件、`屋根なし・電源` と `屋根・電源なし` で結果が違う件。
15. （候補）スマホ幅の「詳細を見る」で、詳細の中身の入れ物がシートの下端からはみ出している恐れ（2026-12-08 の計測で、390×664 は入れ物の下端 757・画面の下端 664、320×740 は 839 と 740）。最後の部分が読めない恐れがある。未調査（`docs/worklog/2026-12-08-zaki-notices.md`）。 → 実施済み（2026-12-08。調べると、390×664・320×740・320×568・375×812 では「出典・確認日」が画面の外で、指やホイールでは届かなかった（412×915 は下が 6px ほど切れる）。799px 以下の「詳細を見る」だけ、シートを縦に並べ、詳細の入れ物がシートの残りの高さを使って、その中だけスクロールするようにした。見出し・×・「詳細を閉じる」は動かない。E2E で、スマホの5つの大きさ・2つのスポットで、いちばん下まで送ると「出典・確認日」とその中の座標の行が画面の中に見え、押せることを確かめた。PC と小さい表示は変えていない。`docs/worklog/2026-12-08-zaki-notice-close-and-detail-overflow.md`）。残り：320×568 では入れ物が 84px ほどしかなく、読みにくい（オーナー判断で今の形のまま）。起動時の現在地の知らせ（8秒）が出ている間は、320×568 で「詳細を閉じる」に重なる（知らせの既知の制限）。実機（iOS Safari・Android Chrome、安全域のある端末）は未確認。検証で見つかった残り（どれも直す前から同じかもっと悪く、今回の変更による悪化ではない）：(1) 740×360（スマホの横向き）では入れ物が 27px しかなく、「出典・確認日」の中心を押せない（25件中24件。以前はまったく届かなかった。664×390 は今回届くようになった）。(2) 文字を大きくした状態（`font-size: 200%`）やズーム 200% 相当（195×332）では、見出しとボタンの列でシートが埋まり、入れ物が 1px になって詳細が読めない。ズーム 200% 相当では「詳細を見る」にフォーカスした時点でシート自体がスクロールし、見出しが画面の外へ出る（以前も届かなかった。150% は今回届くようになった）。(3) 844×390（PC の作り）の「詳細を見る」で、シートの上端が画面の外（-77〜-51px）に出て、見出し・「スポット詳細を閉じる」・つまみが見えない（PC の CSS は変えていないので以前から）。
16. （候補）知らせの「通知を閉じる」の × が 22×22px で、`design.md` の 44px（WCAG 2.5.8 の 24px）より小さい。大きくすると知らせの高さが変わり、スマホ幅で詳細の上に置くときの上の余裕（390×664 で 15px、320×740 で 13px）が減るので、置き場所と一緒に測り直す。 消すまで残る知らせが、スマホ幅で面の中身に重なるようになったので、優先度は上がった。 → 実施済み（2026-12-08。見た目は直径 22px の円のまま、押せる範囲を 44×44px の四角に広げた。外側の余白を負にしたので、知らせの高さ・幅・置き場所は変わらない（E2E で、3幅の知らせの箱が直す前と同じことを確かめた）。E2E で、6つの画面の大きさで、× の箱の四隅から 2px 内側と中心で × が押せることを確かめた。`docs/worklog/2026-12-08-zaki-notice-close-and-detail-overflow.md`）。残り：1行の知らせでは、押せる箱が知らせの上下に 1px はみ出す。フォーカスの枠は 44px の箱のまわりに出る（オーナー判断で今の形のまま）。実機・読み上げソフトでの確認は未実施。
17. （候補）利用者の投稿の詳細が、320×568 で最後まで届かない（最後の行が画面の下で切れる。以前から。2026-12-08 の検証で見つかった。スポットの「詳細を見る」と同じ直し方が使えるかを測る。`docs/worklog/2026-12-08-zaki-notice-close-and-detail-overflow.md`）。

オーナー待ち：

- 2026-12-07 の「起点と絞り込みの一貫性」は既定の案で実装した。違えば直す：(1) 見出しは「<スポット名>から近い順」（別案「選んだスポットから近い順」）。(2) 詳細を閉じても起点はスポットのまま（別案：閉じたら現在地へ戻す）。(3) 共有URLのスポットが絞り込みに合わないときは、絞り込みを変えずに知らせるだけ（別案：絞り込みを外して開く）。(4) 管理画面のチェックなし（`indoor: false`・`power: false`）は「未確認」として扱う（別案：「なし」）。(5) 設備の文の「地下」だけ（地下街でない）は屋内としない。(6) 屋根・電源で、肯定の根拠と打ち消しの根拠が両方あるときは「？」（管理画面で選んだ区分・種類と、設備の文が矛盾するときも「？」。別案：管理画面で選んだ値を優先する）。
- 2026-12-08 の「名前で選んだスポットを必ず開く／スマホ幅の現在地ボタン」は既定の案で実装した。違えば直す：(1) 共有URL・戻る進むのスポットが絞り込みに合わないときは今までどおり（絞り込みを残す。別案：名前で選んだときと同じく外して開く）。(2) 外すのは検索語と半径以外の全部（別案：原因の絞り込みだけ）。(3) 知らせの文は「絞り込みを外して表示しました」（別案：「いまの絞り込みに合わないため、絞り込みを外して表示しました」）。(4) 持ち上げた現在地ボタンは、ズームのつまみを避けて右端から 56px あける（別案：右端 12px のまま）。(5) 詳細を開いた状態では、今までどおり現在地ボタンは隠れる（別案：開いた状態でも押せる場所を作る）。(6) 一覧のシートでは持ち上げない（別案：一覧の小さい表示でも持ち上げる）。
- 2026-12-08 の「知らせの置き場所と消え方」は既定の案で実装した。違えば直す：(1) 自動で消す長さは8秒（別案：6秒、10秒）。(2) 現在地の失敗の知らせも8秒で自動で消す（同じ文が吹き出しに残るため。別案：× まで残す）。(3) 「共有されたスポットは、いまの検索条件に合わないため表示していません」は × まで残す（別案：自動で消す）。(4) スマホ幅で背の高い面を出している間は、知らせを既定の位置（面の中身の上）に重ねる（別案：一覧・詳細・情報パネルの中に知らせの行を入れる／その間だけ今までどおり上に出す）。(5) PC の知らせの最大幅は 288px（今までは 440px。40字で3行になる。別案：幅を広げ、検索条件を開いている間の重なりを認める）。(6) × を押した後のフォーカスの戻り先が無いときは、開いているモーダルのシートがあればその見出し、無ければ「スポット一覧を開く」（別案：検索欄）。(7) スマホ幅でパネルの上に置くと「投稿の続きを書く」や地図の中心のまわりに重なるときは、既定の位置（シートの中身の上）に出す（別案：ボタンや中心の上に重ねてでもシートの上に置く）。
- I-26：管理キー `LESPOT_ADMIN_TOKEN` の登録（登録済みかは未確認）、旧サイト2つを止める時期（止める前に Upstash Redis のバックアップを取るか）、旧サイトにだけあるスポット1件の扱い。
- I-26 の後：旧構成のファイル（`api/`・`server/`・`server.ts`・`vercel.json`・`.vercelignore`・`docs/VERCEL_DEPLOYMENT.md`・`docs/DB_OPERATIONS.md`）を消すか。消すなら `npm run dev` と `tests/database.test.ts` も変わり、`allow-removal` が要る。
- I-28：Google の OAuth クライアント、LINE Login チャネル、シークレットの登録。
- I-21：無料枠の5割・8割の目安の確定、ダッシュボードの使用量確認、`wrangler d1 export`。
- I-29：規約・ポリシーの文面の確認、運営窓口の記載。（ポリシー4章の「準備中の機能を押した回数」は、オーナーの承認で 2026-12-07 に外し、以前の版の記録が端末に残る場合の消し方を足した。）
- I-31・I-32：口コミ・投稿の仮の件数、公開済みスポットの修正を3人確認で反映する件。
- I-34：AdSense の申請。
- 番号なし：Cloudflare Web Analytics を使うか、`task-progress.html` が読む節（下の `## Current handoff`）を今の節に変えるか。

公開前に必ず行うもの：I-11 実機QA（NOT_RUN）。

rikNoda2525 の担当（I-33・I-36）：状態は `TASKS.md` の各節と `origin/noda` を見る。

未確認：

- 旧サイト2つを今後も動かし続ける予定か（分かっているのは、2026-12-07 に GET で 200 が返り、Vercel の `/api/spots` が2件だったことだけ）。`lespot.ai.studio` のいまの件数（8件は 2026-12-05 の記録）。
- Upstash Redis の中身（公開APIの2件以外）、Vercel の環境変数・Blob ストアの状態、移転後の Vercel の Git 連携。
- I-25 の「API の処理が1回10msに収まることの計測」が行われたか（記録が見つからない）。
- `noda` 側の手元の作業（`origin/noda` に無いもの）。

これより下は 2026-11-14 以前の記録です（Vercel ＋ Upstash Redis で公開していた時期。「Redis が正本」「次は I-15→I-14/I-12」「道路だけの地図」は当時の内容で、いまの構成・予定ではありません）。経緯として残しています。

## 最新登録状況 — 2026-11-14（街中ベンチ15件追加）

- ユーザー要請：**スポットを優先的に増やす**。本Work Unitで名古屋市のOSM個別ベンチ15地点を`data/bootstrap-spots.json`に追加。直前に加えた交通局公式の駅ベンチ3件と合わせ新規18件。現時点のbootstrapは**合計25件**、GitHubで管理する初期登録候補。
- **データ品質の重要事項**：15件のノード番号・座標・`amenity=bench`はMobility Sim Labの名古屋市用OSM PBF（2025-06-30更新）由来。古いOSM記録のため2026年11月現在の実在を検証したものではない。料金・現況・利用可否は不明。駅ベンチ3件は交通局の公式設置案内に基づくが座標は駅代表であり個別座標ではない。根拠と全IDは`docs/DATA_EVIDENCE.md`に記録。
- **本番公開は別**：2026-11-14の`GET /api/spots`で確認できたのは鶴舞公園・ノリタケの森の2件。Upstash Redisは未変更。bootstrapの25件を`公開25件`と混同しない。旧データ15件と期限切れベンチ5件はまず出典再検証する。
- **次のWork Unit：I-15→I-14/I-12**。現況を再確認できた地点を管理者がバックアップ・差分確認後に認証付きでUpstash Redisへ**追加のみ**反映する。新たな街路ベンチは最新OSMデータで検証して増やす。公開キー・課金は触らない。
- Vercel/Hobbyのサイト公開・本番DB更新・デプロイは本Work Unitでは未実施。GitHub APIのみの作業につきnpm/check/E2EはNOT_RUN、JSON必須項目・一意性・座標・期限は静的確認済み。
- 直下の「現行スポット追加」節は今回より前の3件登録時の**中間報告**（当時10件）。最新数は本節の25件を優先。

## 現行スポット追加 — 2026-11-14

- ユーザーからスポット拡充を最優先する指示あり。名古屋市交通局の一次情報で設置を確認した駅の親子ベンチ（名城公園駅・新瑞橋駅・名古屋駅）3件を`data/bootstrap-spots.json`へ新規登録。既存7件と合わせ**10件**。いずれも**ベンチ実位置ではなく駅の概略座標**で、現況・空席・料金は不明、出典は`docs/DATA_EVIDENCE.md`を参照。
- 公開`https://lespot-lac.vercel.app/api/spots`は2026-11-14時点で既存の鶴舞公園とノリタケの森の**2件**。bootstrapの更新は初期化済みRedisに反映されない。運営者の認証付き管理画面からバックアップを取得した後、差分/重複/期限を確認して追加する（元データ全上書き厳禁）。
- 既存ベンチ5件は`validUntil`が11月9日/10日で期限切れ。期限を延長していないので再点検が必要。
- 街中の個別ベンチ10件追加目標 I-17 は**部分完了（3件）**。次Work Unitはread-only OSMデータソースから再調査し、確度を記録して地図上の実座標を持つベンチを追加。今回Overpass公開APIはタイムアウト/502、Chubu広域extractは取得・処理が短時間で完了せず、新たなOSM地点を検証できなかった。未検証ノードや推測座標は登録しない。
- このWork UnitはGitHub文書と初期データの更新のみ。デプロイ・Redis書込・課金追加なし。GitHub API操作のため全`npm run check`/E2EはNOT_RUN、JSONの静的検査のみ。

## 追加改善タスクの引継ぎ — 2026-11-14

- タスク正本`TASKS.md`にI-14〜I-23の10件（P0=2 / P1=6 / P2=2）を追加。既存I-11実機QA、I-12ベンチ5地点の本番反映は引き続き未完了。I-13の45件Vitest・9件E2E成功は既存のローカル検証記録であり、新改善タスクの実装・テスト完了ではない。
- 調査時点の`data/bootstrap-spots.json`は7件。ベンチ5件の`validUntil`が2026-11-09/10で期限切れ、元の2地点は2026-11-21が期限。現時点の本番Redis件数は改めて公開APIで確認する必要がある。
- **次のWork Unit 1（P0）：I-15**。出典・座標・rights・現況の確認可能な範囲を調査し、確認した事実だけで`docs/DATA_EVIDENCE.md`とデータを更新する。期限を自動延長しない。
- **Work Unit 2（P0）：I-14 → I-12**。公開APIとbootstrapの差分を読み取り専用で可視化し、管理者がバックアップ・revision検証・プレビュー後に本番反映する。認証情報がなくても報告側は進められる。本番Redisの変更は管理者の明示操作が前提。
- **並行検証：I-11**。iOS Safari/Android Chrome、実GPS許可/拒否、実タイル（2026-12-06以降は自前スタイル `public/map-style.json`。bright ベース、駐車場・バス停なし。旧：道路のみ。docs/DECISIONS.md）・帰属、ピン・タッチ・読み上げを実機で確認。モックE2Eの成功をもって代替しない。
- **次段階：I-16/I-17** ベンチ絞り込みと実地点拡充。**品質・運用：I-18〜I-21** 障害耐性・速度・CI・稼働/コスト点検。**後続：I-22/I-23** 共有URL・文書整合。
- 本タスク登録で変更するのはタスク/引継ぎ文書のみ。アプリコード、Vercelデプロイ、Redis、依存、課金設定は未変更。GitHub APIからの文書更新のみなので`npm run check`・E2EはNOT_RUNと記録する。

## Current handoff — 2026-11-14

The latest main UI browser pass is complete. `npm run check` passed, followed by 9 Playwright tests on desktop, 390px mobile, and 320px narrow viewports. The tests verify map/list flows, search and filters, denied geolocation, retry, axe on sampled states, and horizontal overflow. Map tiles and the spots API were deliberately stubbed/blocked in these tests; they do not verify live tile rendering or production API behavior. Desktop and narrow screenshots were reviewed.

The run fixed stale two-spot expectations, blocked controls caused by overlay hit testing, the search input's combobox semantics, active filter contrast, and the browse button's accessible name. Prettier now uses `endOfLine: auto` so the check works with Windows CRLF checkouts.

Next work is manual device QA: iOS Safari and Android Chrome, allowed/denied real GPS, real OpenFreeMap rendering (roads-only at the time; since 2026-12-06 the self-hosted Bright-based style, see docs/DECISIONS.md) and attribution, touch/keyboard/screen-reader behavior. Do not report these as complete until tested. Keep production Redis unchanged; its staged bench records still need the separately documented administrator backup/import step.

## 2026-10-24 Google Maps-style map refinement

- Main screen is a full-viewport, edge-to-edge OpenFreeMap/MapLibre map (road-only at the time; replaced on 2026-12-06 by the self-hosted Bright-based style without parking or bus stops, see docs/DECISIONS.md) without any header or persistent results panel.
- Floating search top left, minimal information/geolocation controls top right.
- Search/filters open contextual results; clicking a pin or row opens a place peek with optional detailed sheet.
- Upstash Redis remains the only live data source; management remains `/admin.html`. Vercel Blob connected for future binary storage but unused. No additional paid map APIs.

## Next verification

1. Run `npm run check` and current Playwright E2E. Review desktop/mobile screen captures, keyboard and no-overflow behavior.
2. Test iOS Safari/Android Chrome, denied/accepted GPS, OpenFreeMap tile/network failures and selected marker navigation.
3. Confirm production `/`, `/api/spots`, `/admin.html`, request headers and no secret leakage.
4. Validate admin create/update/delete on production with authorized test record and safe cleanup only after confirming owner access; do not fabricate success.
5. Keep source/evidence freshness (the 2 current seed places need review by 2026-11-21).
6. Do not incur additional service costs or silently enable Google Maps Platform APIs.

## 最新公開確認 2026-10-24

- 実装Commit `0ee4bf916251252c867b70182e0e3221ad11fc43`、Vercel `dpl_ESPq55ySbNAuPVAmco32LfHp6CWX` READY。
- Vitest 40/40、型/Lint/Prettier/Viteビルド成功、本番HTML/JS/CSS/API HTTP200。
- 次の品質ゲート：最新版のPlaywright/実機ビジュアルQA、モバイルのボトムシート操作、オーバーレイと地図の重なり、結果/地点のフォーカス移動、外部地図、アクセシビリティ、画面スクロール。

## 2026-10-24 操作改善の次の検証

- リリースコード: `17b60e6`、Vercel `dpl_4kMs1bMfCLxroXRW5RrVdmrEG2Gn` READY。44件のVitestと本番ビルドは成功。
- Playwright E2Eで、実マウス・タッチのパン/ズーム→このエリアを検索、サジェストのキーボード操作、ボトムシートのスワイプ、ピンとの連動を検証。
- PCの各幅とiPhone Safari/Android Chromeで実際の地図表示・スクロール干渉・シート位置・タップ領域・MapLibre操作を視覚検証。未実施を成功として記録しない。
- 施設の追加は管理画面で実在・出典・休憩条件を確認して行う。Googleデータの無断取得や有料APIの導入は行わない。

## 2026-10-26 街なかベンチの追加

- 白川公園・科学館南側のベンチ1地点を、OpenStreetMap node 6344772944の座標と名古屋市公式案内で根拠付けし、`data/bootstrap-spots.json`へ追加。料金区分はunknown、現況・空席・個別利用条件は未確認としている。
- 証跡と限界は`docs/DATA_EVIDENCE.md`。Street Viewは2016年撮影のため現況保証に使わない。
- 本番の正本はUpstash Redis。bootstrap更新は既存DBを上書きしないため、公開APIは未更新。次は運営者が管理画面へ認証キーを入力し、バックアップ後にこの1件を追加してGET `/api/spots`で反映を確認する。キーはチャットやRepositoryに書かない。

## Current state — 2026-10-27

- `data/bootstrap-spots.json` now has 7 records: the original two parks, Shirakawa Park bench, three mapped points in Shimozono Park, and one mapped point in Nishi-Osu Park.
- This data is staged for an empty Redis database only. The production API uses Upstash Redis as its sole source; bootstrap commits do not update an initialized database.
- Four new points were checked against OSM amenity=bench nodes, park boundaries, and Nagoya City’s public park list. Each has OSM attribution and cost=unknown. Street View was contextual research only, not evidence of an individual bench’s current status.
- Before treating these points as live, back up Redis, add the four records through `/admin.html` using the authorized admin key, then verify `GET /api/spots`. Do not put the key in chat, URL, or repository.

## 2026-10-27 地図種類の変更

- 標準地図を初期表示にし、MapView右下に地理院標準地図／淡色地図の切替ボタンを追加。Leafletインスタンスは再生成しない。
- GSIの公式標準・淡色タイル一覧に沿い、既存の地理院タイル利用を維持。外部地図タイル提供者は追加していない。
- テストを追加したが、GitHub API経由の作業環境にRepository checkout/依存がないため実行はNOT_RUN。Vercel/GitHubのビルド結果は未確認。

## Gemini共同作業と公開反映 — 2026-10-27

- `GEMINI.md`を共同作業の入口にし、`docs/README.md`へ設計・データ・運用・検証文書を役割別に整理。AGENTS.mdとの優先順位とブランチ/PRの流れを明記。
- 地図切替の実装、Prettier整形、公開データ7件に合わせたテスト修正をCommit `1c9a34736dd0ea46121c8393a27a9c574fe9d4c6`まで反映。
- Vercel production `dpl_56pr9uXam7Z6nxBscXgaX32U8TA9` READY。公開URLは https://lespot-lac.vercel.app/ 。
- 次の品質作業は最新版Playwright E2E、実端末での地図タイル・ボタン・レスポンシブ/読み上げ確認。Redisの本番データを編集する場合は管理者のバックアップと安全なキー入力が必要。

## 次の作業 — 2026-10-27

1. 最新UIに対するPlaywright E2Eを実行し、PC/スマホの地図切替、外部リンク、検索操作を確認する。
2. 実iOS/Android、スクリーンリーダー、実GPS、OpenFreeMapタイルの読込と操作を確認する。未実施のまま完了扱いにしない。
3. ベンチデータを本番Redisへ追加するときは、運営者が管理画面で安全に認証し、先にバックアップ、反映後に公開APIを確認する。

## 2026-10-27 道路のみの地図

- OpenFreeMapのベクタータイルから背景と道路線だけを描画。地名ラベル、施設記号、建物等を除去。
- APIキーやアカウント不要の公開タイルを利用。地図表示時にのみ読み込み、失敗時も一覧/外部リンクを維持。
- GitHub main反映とVercel本番配信は完了。実端末で文字/記号がない道路表示、ピン操作、帰属の視認性を確認する。公開タイルにはSLA保証がなく、閲覧時にIPアドレスと地図範囲が提供元へ送信される。

## 現行公開状態 — 2026-10-27

- 道路だけのMapLibre/OpenFreeMap地図を本番公開済み。Commit `8030ee5918f64fa95b1ff433ac43021a7b81110d`、Deployment `dpl_EtxpyYbKXjVSGHb81zrj5FhSbjeq` READY。
- 公開HTMLはHTTP 200、CSPはOpenFreeMap hostを許可し、配信された遅延地図JSに新しい地図提供元・スタイル変換を確認。
- Playwrightは環境にChromiumがなく未検証。ブラウザ導入後、PC/モバイルで実タイル描画、文字/記号が出ないこと、ピン・検索・外部リンク、CSPを再検証する。
