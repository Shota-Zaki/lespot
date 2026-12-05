-- ログインした利用者のデータ（お気に入り・口コミ・口コミの通報）。I-29〜I-31。
-- どのテーブルも user を参照し、アカウントを削除すると本人のデータも消える。
-- 索引は書き込み行数を増やすため、検索に必要な最小限だけにする。

-- お気に入り。主キー（user_id, spot_id）がそのまま「本人の一覧」の検索に使える。
CREATE TABLE favorites (
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  spot_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, spot_id)
) WITHOUT ROWID;

-- 口コミ。1人につき1スポット1件まで（UNIQUE が「本人の口コミ」の検索も兼ねる）。
-- author_name は投稿時の表示名の写し。status が hidden のものは公開APIに出さない。
CREATE TABLE reviews (
  id TEXT PRIMARY KEY,
  spot_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  author_name TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden')),
  created_at TEXT NOT NULL,
  UNIQUE (user_id, spot_id)
);

CREATE INDEX reviews_spot_created ON reviews (spot_id, created_at);

-- 口コミの通報。同じ人が同じ口コミを2回通報しても1件として数える。
CREATE TABLE review_reports (
  review_id TEXT NOT NULL REFERENCES reviews (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (review_id, user_id)
) WITHOUT ROWID;
