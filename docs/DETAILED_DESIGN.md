# 詳細設計 v2

2026-12-12 に「状態」「地図」をいまのコード（`src/hooks/useSpots.ts`・`src/hooks/useGeolocation.ts`・`src/app/App.tsx`・`src/components/map/MapView.tsx`・`src/lib/initialView.ts`）に合わせて書き直しました。置き換えた前の文は末尾の「旧い記述」に残しています。画面の操作（ピン・シート・一覧）の正本は [design.md](../design.md)、地図の見た目は [DECISIONS.md](DECISIONS.md) の 2026-12-06、タイルの障害は [OPERATIONS.md](OPERATIONS.md) の「タイル（地図）の障害」です。構成は [ARCHITECTURE.md](ARCHITECTURE.md)。

## 検索

searchSpotsは全条件のAND。検索語はtrim/NFKC/日本語小文字化し名称・住所へ部分一致。距離はHaversine、地球半径6,371,000m、計算誤差を0..1へclamp。未丸め距離が半径以下で一致。距離昇順→ID ASCII順。距離は徒歩経路を表さない。

表示は10m未満、10m単位、1km以上は小数1桁。unknownと無料を区別し、期限切れのfree/paidはその条件に一致させない。営業時間・料金計算・空席推定は実装しない。

## 状態

useSpotsはloading/error/readyを管理。`GET /api/spots`（[API.md](API.md)）を15秒で中断して再試行を提供。unmount時に中断。JSON不正は全体を拒否する。

useGeolocationは現在地ボタン・「現在地から探す」を押したときだけ要求する。まず高精度（timeout 8秒、キャッシュ15秒）で取り、取れない（POSITION_UNAVAILABLE）・時間切れのときは低精度（timeout 10秒、キャッシュ1分）でもう一度取る。取れた後は低精度の `watchPosition` で追い、一時的なエラーは無視して直前の現在地を保つ。地域選択時にrequest IDを更新し、遅れて返るGPS結果で地域を上書きしない。位置はメモリだけ。

Appが選択IDを保持。絞込で消えたIDは選択表示しない。ピン・カードを選んだときの概要・詳細のシートの動きは design.md（「Mobile bottom sheets」など）に従う。地図は最初の表示から読み込む（地図読込ボタンは無い）。

## 地図

MapLibre GL JSはMapViewごと遅延読込（`React.lazy`、読み込み中は「地図を準備しています…」）。MapViewのmountで地図作成、unmountでremove。スタイルは同じオリジンの自前の `public/map-style.json`（OpenFreeMap bright を `npm run map:style` で変換。駐車場・バス停などを外す。画面の中では書き換えない）。帰属表示はスタイルが読めなくても `customAttribution` で出す。検索結果変更はmarkerだけ更新。選択変更で地図を作り直さない。React Error Boundary（`MapBoundary`）とタイルエラー表示で一覧へ縮退。同座標の複数ピンは重なるが全カードから個別選択できる。密集時の専用クラスタリングは未実装。

最初の表示と、現在地・地域を選んだときは、起点を中心のまま、近い順の先頭5件のピンが入る所までだけズームを下げる（最大16、最小13。`src/lib/initialView.ts`。[DECISIONS.md](DECISIONS.md) の 2026-12-11）。絞り込みの変更ではカメラを動かさない。ピンの読み上げ名は「<スポット名>を選択」で、選択中は `aria-pressed`。ピンを押せる範囲は44×44px（選択中は48×48px）。施設代表位置と入口/席の違いを画面に明示。

## 外部リンク

固定HTTPSホスト＋URLSearchParams。Google Maps URLsのapi=1、徒歩はtravelmode=walking、Street Viewはmap_action=pano。originは常に省略。新規タブとnoopener/noreferrerを明示。Google検索結果とパノラマの場所・撮影日は保証しない。

## 旧い記述（2026-12-12 に置き換え）

上の「状態」「地図」で置き換えた前の文です。記録として残します。

- useGeolocationはボタン押下時だけ要求し、10秒timeout、キャッシュ1分、低精度で取得。
- カード選択はピンを強調・pan、ピン選択は一覧表示に戻してカードボタンへfocus。モバイル地図は明示操作後に読込。PCも地図読込ボタンにより初回通信を抑える。
- OpenFreeMap Positronのスタイルから背景・道路線だけを残し、ラベル/施設記号/建物と未使用sourceを除外（2026-12-06 に自前の bright ベースへ置き換え）。
- 検索起点と全結果をboundsに含め、ピンが欠けない余白・最大zoom15で表示。幅変更時も再調整する。可視番号をピンの読み上げ名に含め、音声操作と読み上げを一致させる（初期表示は 2026-12-11 に先頭5件に合わせる形へ置き換え。いまのピンの読み上げ名は上のとおりで、番号を外した時期は未確認）。
