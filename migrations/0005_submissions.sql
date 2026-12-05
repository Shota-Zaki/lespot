-- 利用者によるスポットの投稿と、ほかの利用者の確認・報告（I-32）。
-- どのテーブルも user を参照し、アカウントを削除すると本人の投稿・確認・報告も消える。
-- 索引は書き込み行数を増やすため、検索に必要な最小限だけにする。

-- 投稿。author_name は投稿時の表示名の写し。
-- status：pending＝確認待ち、published＝公開、hidden＝非公開（運営者が判断する）。
-- published_by：users＝利用者3人の確認で公開、admin＝運営者の承認で公開。
-- 出典・確認日は持たない（画面で「確認済み」と表示しない）。
CREATE TABLE submissions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  author_name TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  cost TEXT NOT NULL DEFAULT 'unknown' CHECK (cost IN ('free', 'paid', 'unknown')),
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'hidden')),
  published_by TEXT CHECK (published_by IN ('users', 'admin')),
  created_at TEXT NOT NULL,
  published_at TEXT
);

-- 「公開済みの一覧」「確認待ちの古い順」「管理画面の状態ごとの一覧」を、全件を読まずに取り出すため。
CREATE INDEX submissions_status_created ON submissions (status, created_at);
-- 「本人の投稿（状態ごとの新しい順）」「本人の確認待ちの件数」と、アカウント削除のため。
CREATE INDEX submissions_user ON submissions (user_id, status, created_at);

-- 確認（confirm）と「間違っている」の報告（wrong）。
-- 同じ人は1つの投稿につき1票だけ。後から変えたら上書きする。
CREATE TABLE submission_votes (
  submission_id TEXT NOT NULL REFERENCES submissions (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('confirm', 'wrong')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (submission_id, user_id)
) WITHOUT ROWID;
