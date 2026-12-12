# 管理キーの総当たり対策と、短い管理キーの警告（改善案 E2）

日付：2026-12-12　担当：ざき（Claude）　ブランチ：suzaki　PR：未作成

オーナーが 2026-12-12 に改善案 E を推奨案で進めることを承認。計画は改善案 E の E2。E1（回数制限・HSTS・https への転送）の commit の上に作った。

## やったこと

- **管理キーの失敗の制限**：`worker/adminAuth.ts`（新規）の `adminAccess()` が、管理 API の認証を「通す（null）／401／429」で返す。
  - `Authorization: Bearer <値>` で値が違う要求だけを、送信元 IP ごとに数える。キーは E1 の `rateLimitKey()`（IPv6 は /64 に丸めて SHA-256）に固定の先頭を足したもの。数えるのはインスタンスのメモリ（1時間の窓。レビュー後は `worker/adminAuthFailures.ts`、下の「直した点」）。
  - 1時間に10回（仮。`ADMIN_AUTH_FAILURE_LIMIT`）失敗した IP からの Bearer の要求は、その窓が終わるまで、比較せずに 429 `{ error: "認証の失敗が多すぎます。しばらく待ってからもう一度お試しください" }`（`Cache-Control: no-store`）。正しい値でも 429。成功しても、ほかの失敗の数は戻さない。
  - Authorization が無い・`Bearer ` で始まらない要求は数えず、止めもしない（いつも 401）。`npm run check:live` を何回実行しても 429 にならない。
  - 管理キーが未登録なら数えない（試される値が無いため）。
  - 比較そのもの（`worker/http.ts` の `authorized()`、SHA-256 の2つを全バイト XOR）は変えていない（`git diff HEAD -- worker/http.ts` が空）。呼び出しは `adminAuth.ts` の1か所だけにした（`worker/index.ts` の `adminGet`・`adminPut`、`worker/submissionApi.ts` の `adminSubmissions`、`worker/userApi.ts` の `adminReviews` は `adminAccess()` を呼ぶ）。
  - 計画では新しい確認を `worker/http.ts` に置く予定だったが、`http.ts` → `rateLimit.ts` → `http.ts` の循環 import になるので、新しいファイルに分けた。
- `worker/limiter.ts`：最初は `exhausted()` を足したが、レビュー後に消した（下の「直した点」）。
- **短い管理キーの警告**：`LESPOT_ADMIN_TOKEN` が32文字未満なら、管理 API に Bearer の要求が来たときに `console.warn` で固定の文「[admin] LESPOT_ADMIN_TOKEN が32文字未満です。32文字以上のランダムな値に作り直してください（docs/CLOUDFLARE.md）」を、インスタンスごとに1回だけ出す。値・長さ・先頭は出さない。拒否はしない。
- テスト：`tests/admin-auth-limit.test.ts`（新規、再レビュー後 22件）、`tests/admin-auth-failures.test.ts`（新規、再レビュー後 9件）。
- 文書：`docs/CLOUDFLARE.md`（手順4に「32文字以上のランダムな値（`openssl rand -base64 32` など）」と作り直しの手順、新しい節「管理キーの失敗の制限」）、`docs/OPERATIONS.md`（429 の見分け方、警告が出たときの対応、ログ出力の決まり）、`docs/API.md`（管理 API の説明に1文）。

### レビューを受けて直した点（2026-12-12）

- **MUST M1（並列の要求で上限を超えて比較できた）**：「上限か見る（同期）→ 比較（非同期）→ 失敗なら数える」の順だったため、同じインスタンスに並列で届いた要求は全部が比較まで進んだ（200件並列で 429 が0件）。→ 比較の前に同期で1回分を先に数え（上限なら比較せず 429）、比較が成功したら自分の1回分だけを戻す。管理キーが未設定なら数える前に 401。テスト 5e（並列50件で 401 は10件、残り 429）・5f（正しいキーを並列に混ぜても 200 で、成功の分は数えない）。
- **SHOULD S1（利用者の回数制限と Map を共有していた）**：多くの送信元から1回ずつ送ると、`limiter.ts` の5000キーの全消去が走り、締め出しも利用者の1時間の上限も消えた。→ 管理の失敗は `worker/adminAuthFailures.ts`（新規）の別の Map で数える。あふれたら、期限切れを消し、それでも多ければ期限の早い順に消す（全消去しない）。`limiter.ts` の数え方は E1 のまま（上の `exhausted()` は消した）。`clearLimits()`（テストだけが使う）は管理の失敗の数も消すようにした（既存テストを変えずに通すため）。
- **SHOULD S2**：`tests/admin-auth-failures.test.ts`（新規、7件）。上限の境目・上限では数えない・期限ちょうどで数え直す・期間が変わった後の戻しは効かない・あふれたときは期限の早い順・期限切れを先に消す・管理の失敗のキーが大量でも利用者の上限は残る。
- **NIT N1**：`docs/OPERATIONS.md` に「1時間は最初の失敗から」「deploy・secret put で新しい版になると数が戻る」「共有 IP では他人の失敗で締め出されうる」を足した。
- **NIT N2**：短いキーの警告は、Bearer を付けた要求のときだけ確かめる（テスト 6d）。テスト 6 の2回目も Bearer にした。

### 再レビューを受けて直した点（2026-12-12）

- **S-1（並列のテストが修正前の順でも通った）**：テスト 5e に、管理キーの比較で使う SHA-256 の回数（送信元のキー `lespot-rl-v1:` の分を除く）が `2 × 10` であることの確認を足した（`crypto.subtle.digest` を見張る）。
- **N-1（期間が「最初の Bearer の要求（成功を含む）」から始まっていた）**：成功で戻した結果0になったら、その送信元の記録を消す（`releaseFailure`）。これで期間はその IP の最初の失敗から始まり、文書（`docs/CLOUDFLARE.md`・`docs/OPERATIONS.md`・`worker/adminAuth.ts` のコメント）の「最初の失敗から数える」のとおりになる。テスト：`tests/admin-auth-failures.test.ts` に2件（0で消える・失敗が残っていれば消さない）、`tests/admin-auth-limit.test.ts` に 4b（10:00 に成功、10:55 から10回失敗 → 11:01 も 429、11:55 に 200）。
- **壊して確かめた**（スクラッチの `git worktree`。確かめた後 `git worktree remove --force` で消した）：
  - 修正前の順（上限かを見る → 比較 → 失敗なら数える）に戻すと、5e が失敗（比較の SHA-256 が 100 回、期待 20）。
  - 0 になっても消さないように戻すと、3件が失敗（4b と単体テスト2件）。

## 完了条件（計画 E2）

| 番号 | 結果                          | 確かめ方                                                                                                                                                                                                                                            |
| ---- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | OK                            | テスト「1. 違う Bearer は10回とも 401、11回目は正しいキーでも 429…別の IP は 200」（3つの管理 API それぞれ）                                                                                                                                        |
| 2    | OK                            | テスト「2. Authorization が無い・Basic の要求は数えない（30回の後でも正しいキーで 200）」。止められた IP からでもヘッダー無しは 401                                                                                                                 |
| 3    | OK                            | テスト「3. 失敗が9回あった後でも、正しいキーは 200」                                                                                                                                                                                                |
| 4    | OK                            | テスト「4. 1時間が過ぎると…200」（`vi.setSystemTime` で窓の1ミリ秒前は 429、窓の終わりで 200）                                                                                                                                                      |
| 5    | OK                            | 1〜3 を `/api/admin/spots`・`/reviews`・`/submissions` で実行（`describe.each`）。`git grep -n "authorized(" worker/` は `worker/http.ts` の定義と `worker/adminAuth.ts` の呼び出しだけ。テスト 5d で3ファイルに `authorized(` が無いことを確かめる |
| 6    | OK                            | テスト「6. 31文字なら2回呼んでも console.warn は1回…」「6b. 32文字なら警告しない」「6c. 管理 API 以外では警告しない」                                                                                                                               |
| 7    | OK                            | `git diff HEAD -- worker/http.ts` が空                                                                                                                                                                                                              |
| 8    | NOT_RUN（デプロイ後に指揮役） | 代わりにテスト「8. 失敗で止められた IP から check:live を2回続けて実行しても、管理 API の「認証」は 401 で OK」（`runLiveChecks` の要求を、止められた IP からの要求として Worker に渡す）                                                           |

## 検証

- `npx vitest run tests/admin-auth-limit.test.ts tests/limiter.test.ts tests/rate-limit.test.ts tests/rate-limit-edge.test.ts tests/worker*.test.ts tests/submissions-api.test.ts tests/user-api.test.ts tests/admin-api.test.tsx`：最初の実行で自分のテストの誤り1件（既定の引数で「未登録」を作れていなかった）→ 直して `tests/admin-auth-limit.test.ts` 18件 成功。
- `npm ci`：終了コード 0。
- `npm run check`：終了コード 0（56ファイル 2744件 成功、build 成功）。テストのログに管理キーの値は出ていない（`test-admin-token`・`MARKER-TOKEN` を grep して0件）。
- `npx wrangler deploy --dry-run --outdir <一時フォルダ>`：成功（D1、Rate Limit 2つ、ASSETS）。
- レビュー後：関係する単体テスト（上と同じ＋`tests/admin-auth-failures.test.ts`・`tests/user-content-rules*.test.ts`）15ファイル 567件 成功。最初は既存の `tests/worker-http-extra.test.ts` が、テストの間で管理の失敗の数が残って26件失敗 → `clearLimits()` で管理の失敗の数も消すようにして、既存テストを変えずに成功。`npm run check` 終了コード 0（57ファイル 2754件、build 成功。ログに管理キーの値は0件）。`npx wrangler deploy --dry-run` 成功。
- 再レビュー後：関係する単体テスト 15ファイル 570件 成功。`npm run check` 終了コード 0（57ファイル 2757件、build 成功。ログに管理キーの値は0件）。
- `npx playwright test`：NOT_RUN（画面の変更なし。E2E は `vite preview` で Worker を通らない。CI で実行）。
- 本番の確認（`npm run check:live` を2回）：NOT_RUN（デプロイ前）。

## 残り作業・気づいた点

- デプロイ後に `npm run check:live` を2回続けて実行し、2回とも「認証」が OK（401）であることを確かめる（完了条件8）。
- **オーナーの作業**：今の管理キーが32文字以上のランダムな値かを手元で確かめる。短ければ `docs/CLOUDFLARE.md` の手順4で作り直す（値はチャット・Git に書かない）。デプロイ後に Workers Logs に警告が出るかでも分かる。
- 管理の失敗の数は5000の送信元まで覚え、あふれると期限の早い順に消す。5000を超える送信元から試されると、古い締め出しから消えて数え直しになる（インスタンスのメモリで数える以上の限界。E1 のバインディングが前の層として残る）。
- 止めるのは Bearer の要求だけ（ヘッダー無しは止めても 401 と変わらないため）。計画の「その IP からの `/api/admin/*` は 429」より狭いが、総当たりの要求はすべて Bearer なので効果は同じ。
