# 2026-12-12 ざき：一覧ボタンの件数の数字が下にずれていたのを直す

## きっかけ

オーナーが iPhone（Safari）の実機の画面写真で「右上の数字がズレてる」と報告した。右上の一覧ボタンの件数の丸（`.railCount`）で、数字が丸の下に寄っていた。

## 原因

`src/styles/global.css` で全要素が `box-sizing: border-box`。件数の丸は高さ19px・上下の枠2pxずつなので中身は15pxなのに、`line-height: 19px` にしていたため、数字が約2px下にずれていた。

## 直したこと

- `src/app/App.module.css` の `.railCount` の `line-height` を `15px` にした（理由をコメントに書いた）。
- `tests/e2e/list-count-badge.spec.ts` を足した。「行の高さ＋上下の枠＋上下の余白＝丸の高さ」を desktop・mobile・narrow で確かめる。

## 確認

- 新しいテスト：変更前のビルドで mobile・narrow が落ち、変更後は3件とも通った。
- WebKit（iPhone 13 のエミュレーション）で丸を撮って並べ、変更前は数字が下に寄り、変更後は真ん中に来ることを目で確かめた。
- `npm run typecheck`・`npm run lint`・`npx prettier --check . '!.claude/**'`・`npm test`・`npm run build`：成功。
- 実機での確認：NOT_RUN（反映後にオーナーが見る）。

## 本番への反映（2026-12-12）

- PR #64 をマージ（CI 緑。E2E を含む）。`npm run build && npx wrangler deploy`、Version ID `17471756-3c6e-4a1e-8a93-3ee66ec89dcf`。`npm run check:live`：OK 18・WARN 0・FAIL 0。
- 公開URLで件数の丸の `line-height` が `15px` になっていることを確かめた。

## 実機での確認（2026-12-12）

- 反映後、オーナーが手元の iPhone（Safari）で確かめ、「実機OK」と答えた。
