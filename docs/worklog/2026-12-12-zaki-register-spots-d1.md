# 2026-12-12 管理キーなしで data/spots を本番 D1 に登録するスクリプト（ざき／Claude）

目的：管理キー（`LESPOT_ADMIN_TOKEN`）が手元に無くても、オーナーの wrangler のログインで `data/spots/` の追加・更新を本番 D1 に登録できるようにする。

## 今日の手作業の登録（このスクリプトを作る前）

- 指揮役（Claude）が wrangler で一度だけ手で登録した。`npx wrangler d1 execute lespot --remote` で本番の spots と dataset_meta を読み、`backups/d1-before-noda-133.json`（Gitに入らない）へ保存してから、`replaceStored` と同じ書き込み（dataset_meta を revision+1・新しい write_token にし、追加・変わったスポットだけを INSERT … ON CONFLICT）をSQLファイルで流した。
- 結果：revision 1 → 2、追加133・更新0・削除0、書き込み267行、公開API `/api/spots` で158件を確認。
- そのときのSQLは各 INSERT に write_token の条件が付いていなかった（先頭の UPDATE が効かなくても INSERT が入りうる）。正式版では付けた。

## やったこと

- `scripts/spot-register-sql.ts`（新規）：差分の計算（`planRegistration`）と SQL の組み立て（`buildRegisterSql`、`sqlString`、`sqlNumber`）の純粋関数。
  - 並び順は既存の position のまま、新しいスポットを `data/spots` の順で末尾に足す（`register-prepared-spots.ts` と同じ）。DBにあってファイルに無いスポットは残す。DELETE は出さない。
  - 書く行は `replaceStored` と同じ判定（行が無い、position が違う、data の JSON が違う）。
  - 先頭は `UPDATE dataset_meta SET revision = N+1, write_token = <新>, updated_at = <今> WHERE id = 1 AND revision = N`。各 INSERT は `WHERE (SELECT write_token FROM dataset_meta WHERE id = 1) = <新>` のときだけ入る。dataset_meta が無い空のDBでは `INSERT … WHERE NOT EXISTS` で revision 1 を作る。
  - 文字列は単一引用符を二重にする。NUL文字と NaN・Infinity は拒否する。
- `scripts/register-spots-d1.ts`（新規）と `npm run data:register:d1`：
  - wrangler を `node node_modules/wrangler/bin/wrangler.js d1 execute lespot --remote --json` で動かす（シェルを通さない）。
  - 読み込みは1回の `--command`（dataset_meta と spots の id・position・data）。既定はドライランで、追加・更新の件数とID、保存後の件数、書く行数を表示する。変更が無ければ何も書かない。
  - `--apply` のとき：`backups/d1-remote-spots-<時刻>.json` に spots と dataset_meta を保存 → SQL を OS の一時フォルダのファイルに書き、1回の `--file --yes` で流す（本番は D1 の import で流れ、失敗すれば元に戻ると wrangler が表示している）→ 一時フォルダを消す → D1 の revision・write_token・件数を読み直して確かめる（write_token が自分のものでなければ「別の保存が先に入った」として失敗）→ 公開API `/api/spots` に data/spots の全IDが出ているか確かめる（出ていなければ Worker の60秒のキャッシュを待って1回だけ見直す）。
  - `--local` でローカルの D1、`--local --persist-to <フォルダ>` で検証用の別のDBに向ける。`LESPOT_SPOTS_DIR` で読むフォルダ、`LESPOT_BASE_URL` で公開APIの確認先を変えられる（`--local` では指定したときだけ確認）。
  - 秘密情報は扱わない。依存は追加していない。
- `tests/register-spots-d1.test.ts`（新規、13件）：追加のみ（末尾に data/spots の順）、更新（位置は変えない）、変化なし、DBだけにあるスポットを消さない、position の順に従う、並び順だけの書き直し、引用符のエスケープ、NUL・NaN の拒否。組み立てた SQL を migrations を当てた SQLite（node:sqlite）で実際に流し、追加・更新と revision、引用符・`;`・改行を含む値がそのまま入ること、revision が先に変わっていたら何も書かないこと、空のDBで dataset_meta を作ること、DELETE を出さないことを確かめた。
- `docs/ADDING_SPOTS.md`：「DBへの登録（オーナーだけ）」に方法1（wrangler のログイン）を足し、管理キー版を方法2として残した。
- `docs/OPERATIONS.md`：バックアップの表に、この登録の自動バックアップの行を1つ足した。
- `tests/register-spots-d1-extra.test.ts`（テスト役が追加）：本物の data/spots の3件で、`replaceStored` と同じ結果になることなどを確かめる。

## レビュー・テストの結果と手直し（1回目）

レビューは REQUEST_CHANGES、テストは FAIL（一時フォルダが残る）だった。次を直した。

- M1：`--remote --file --json` では wrangler のアップロードのスピナーが stdout に出て、`JSON.parse` が失敗する（書き込みが成功しても失敗扱いになる）。
  - 指示の (a)「`WRANGLER_LOG=error` を渡す」は入れなかった。wrangler 4.171.0 では `--json` のとき内部でログの段階を下げ、終わってから元の段階に戻して JSON を `logger.log` で出す。このため `WRANGLER_LOG=error` にすると JSON そのものが出なくなる（`WRANGLER_LOG=error npx wrangler d1 execute lespot --local --json --command "SELECT 1"` の出力が空になることで確認）。
  - 代わりに `parseWranglerJson` で、stdout の行頭の `[` から最後までを JSON として読むようにした（スピナーの行を飛ばす）。単体テストあり。
  - (b)：書き込みの出力が読めなくても、終了コードが0でなくても、必ず D1 を読み直して write_token・revision・件数で判定する。反映していれば注意を出して成功扱いにする。`Rows written` は読めたときだけ表示する。
- S1：エラーは throw にし、`process.exit` はトップレベルの `main().catch` で1回だけ呼ぶ。`finally` で一時フォルダが必ず消える。
- S2：`docs/ADDING_SPOTS.md` の方法1に、import の間は本番 DB が数秒答えないこと（503）と、問い合わせの回数（ドライランは読み込み1回、`--apply` は読み込み1回・書き込み1回・確認の読み込み1回）を書いた。
- S3：`planRegistration` に正規化の関数を渡せるようにし、CLI は保存後の全スポット（DBにだけ残すものを含む）を `parseDataset` に通してから比べ、書く（`replaceStored` と同じ）。
- S4：`tests/register-spots-d1-extra.test.ts` を Prettier で整形し、含める。
- N1：競合のときの文言を「書き込みは反映されていません。書いた後の write_token が別のものになっています（revision X）。ドライランで確かめてください。」にした。「保存しました」は確かめた後に1回だけ出す。
- N2：公開APIの確認だけが失敗したときは「DB への書き込みは済んでいます。再実行は不要です。」を付ける。
- N4：`--persist-to` の値が無いときと `--` で始まるときは拒否する。
- N5：1件の SQL 文が 100,000 バイト（D1 の上限）を超えたら、組み立ての段階でスポットのIDを付けたエラーにする。
- N6：引用符のテストに `--`・`/*`・`$1`・`$`・`?1`・`:x` を足した。
- wrangler が無いときは「npm ci を実行してください」と案内する。
- N3（公開APIの確認がIDだけで、更新の中身までは見ない）：直さない。文書は「出ていなければ」と書いており矛盾が無く、レビューも今のままでよいとしたため。

## レビューの結果と手直し（2回目）

再レビューは REQUEST_CHANGES（コードは要件を満たしている）。次を直した。

- MUST：この作業記録の N6 の途中に、見出しと本文がもう一度入っていた（置き換えの文字列の `$` が特別な意味を持ったため）。重なりを消し、ファイル全体に重なりが無いことを確かめた。
- 書いた後の判定を純粋関数 `judgeWrite`・`describeWrite`（`scripts/spot-register-sql.ts`）にし、単体テストを付けた。区別は「反映済み」（出力が読めなかったときは注意を付ける）、「元のまま」（revision と write_token が書く前のまま。再実行してよい）、「競合」（別の write_token・revision）、「件数・revision の不一致」。
  - 出力が読めず元のままに見えるとき、と確認の読み込みそのものが失敗したときは、「まだ反映が確認できません。しばらくしてからドライランで差分を見てください（0なら再実行は不要、残っていれば --apply を再実行してよい）」と wrangler の出力を出す。
- 正規化の関数 `normalizeSpots`（`parseDataset` と同じ）を `scripts/spot-register-sql.ts` から export し、CLI とテストで共有した。`tests/register-spots-d1-extra.test.ts` に、DB に旧形式の行（旧カテゴリ `park`、`seatScale: 'many'`、`amenities.crowdLevel`）があるとき、結果が `replaceStored` と一致するテストを足した。
- `parseWranglerJson` を、JSON の後に行が続いても読めるようにした（行頭の `[` から行末の `]` までを外側から試す）。CRLF と、後ろに行が続くケースのテストを足した。
- `docs/ADDING_SPOTS.md` に「空の DB では bootstrap を入れず、data/spots を revision 1 で入れる」を書いた。

## 検証

| コマンド                                                                                                         | 結果                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `npm ci`                                                                                                         | 成功（workerd の postinstall を許可していない旨の警告あり。wrangler の local 実行は動いた）                         |
| `npm run typecheck`                                                                                              | 成功                                                                                                                |
| `npm run lint`                                                                                                   | 成功                                                                                                                |
| `npx prettier --check . '!.claude/**'`                                                                           | 成功（`npm run format:check` は Git に入らない `.claude/` の19ファイルだけで警告。リポジトリのファイルは問題なし）  |
| `npm test`                                                                                                       | 1回目：成功（38ファイル、2009件）。手直し後：成功（39ファイル、2021件）                                             |
| `npm run build`                                                                                                  | 成功（500kB を超えるチャンクの警告は以前から）                                                                      |
| `npm run cf:migrate:local -- --persist-to <一時フォルダ>` → `data:register:d1 -- --local --persist-to … --apply` | 空のDBから追加158件。revision 1、158件を確認                                                                        |
| 同じ DB でもう一度 `--apply`                                                                                     | 追加0・更新0。「変更がないため保存しません」                                                                        |
| data/spots の一時コピーで1件の conditions に「`'` と `;`」を足して `--apply`（`LESPOT_SPOTS_DIR`）               | 更新1件・書き込み1行、revision 2。再実行で更新0（保存された JSON がファイルと完全に一致）。2回目の変更で revision 3 |
| 一時フォルダ `lespot-register-*` が残っていないか                                                                | 残っていない                                                                                                        |
| 手直し後：新しい空のDBで 追加 → 変化なし → 更新（一時コピー）→ 変化なし                                          | 追加158・revision 1 → 保存しない → 更新1・revision 2 → 保存しない                                                   |
| 手直し後：書き込みを失敗させる（`spots.category` の列名を変えた一時DB）                                          | 終了コード1、wrangler のエラー（no column named category）を表示。一時フォルダは前後とも0個。D1 は何も変わらない    |
| 手直し後：`--persist-to --apply`（値が無い）                                                                     | 拒否                                                                                                                |
| 本番のドライラン `npm run data:register:d1`（1回目・手直し後の2回）                                              | 今のD1：revision 2、158件。追加0・更新0、保存後158件、書き込む行0。「変更がないため保存しません」                   |
| 本番への `--apply`                                                                                               | NOT_RUN（指揮役が行う。変更が無いので今は書くものも無い）                                                           |
| E2E（`npm run test:e2e`）                                                                                        | NOT_RUN（画面の変更なし）                                                                                           |

## 残り作業

- 本番での `--apply` は、次に data/spots に追加・更新が入ったときに初めて流れる。そのとき `--remote --file --json` の出力（`Rows written` など）と、公開APIの確認が通るかを見る。
- 管理API の `MAX_BODY = 300_000`（`worker/index.ts`）に対して、本番の /api/spots が約309KB あり、管理画面からの保存が 413 になる見込み（ローカル159件で 413 を確認。本番は未確認）。別の PR で直す。
- このブランチの差分には、PR #49 の本番反映の記録（`docs/worklog/2026-12-11-zaki-initial-view-and-pin-hit-area.md` への追記、コミット d3f0526）も入っている。
- `register-prepared-spots.ts`（管理キー版）の差分計算は、今回の純粋関数と同じ考え方だが共通化はしていない（1PR1目的のため）。
