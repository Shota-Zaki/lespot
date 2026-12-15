# 2026-12-12 ざき：公開URLを iPhone・Android の端末エミュレーションで確認

実機の確認（iOS Safari・Android Chrome・文字の拡大）の代わりに、Playwright の端末エミュレーションで公開URL（`https://lespot.zakkolab.com/?spot=noritake-garden`）を確かめた。実機ではないため、実機の確認は引き続き NOT_RUN。

## やったこと

- Playwright 1.64.1 の WebKit（iOS Safari と同じ描画エンジン）を入れ、`devices` の iPhone 13（縦 390×664・横 750×342）、iPhone SE（320×568）で開いた。
- Chromium で Pixel 7（縦 412×839・横 863×360）を開いた。
- 文字の拡大の代わりに、`html { font-size: 200% }` を足した状態（iPhone 13・Pixel 7 の縦）も試した。OS の文字サイズ設定と同じではない。
- それぞれで次を確かめた。
  - 「詳細を見る」を開き、「スポット詳細を閉じる」の中心を `elementFromPoint` で調べ、ボタン自身に当たるか
  - 詳細を閉じて一覧を開き、「結果一覧を閉じる」に同じく当たるか
  - 横スクロールが出ないか（`scrollWidth - innerWidth`）
  - ページのエラー

## 結果

7つの組み合わせすべてで、× は2つとも当たった。横スクロールは 0、ページのエラーは 0 件。

## 残り

- 実機（iOS Safari・Android Chrome）、OS の文字サイズ設定での確認：NOT_RUN。オーナーが手元の端末で見る。
- アドレスバーの伸び縮み・セーフエリア・慣性スクロールなど、エミュレーションで再現できない動き：NOT_RUN。
