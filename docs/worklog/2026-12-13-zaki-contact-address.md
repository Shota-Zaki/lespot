# 2026-12-13 ざき：お問い合わせ先の掲載

- 担当：ざき（Claude）
- ブランチ：`suzaki`
- PR：未作成

## やったこと

オーナーが LeSpot 用の Google アカウントを作ったので、利用規約とプライバシーポリシーの「9. お問い合わせ」の「準備中」を、そのメールアドレス（`lespot.app@gmail.com`、`mailto:` のリンク）に置き換えた。両方の最終更新日を 2026年12月13日（案）にした。

- `public/terms.html`：規約やサービスについての問い合わせ（スポットの情報の誤り、口コミや投稿についての申し出を含む）
- `public/privacy.html`：ポリシーや個人情報の扱いについての問い合わせ

## 検証

- `npx prettier --check public/terms.html public/privacy.html`：成功
- `npm run check`：結果は PR に書く

## 残り作業

- 文書の「（案）」を外す時期はオーナーの判断待ち（変えていない）。
