-- スポットの正本（Cloudflare D1）。Upstash Redis の lespot:spots:v1 を置き換える。
-- dataset_meta は1行だけ持ち、管理画面からの更新を revision で楽観ロックする。
CREATE TABLE dataset_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  write_token TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- data は src/lib/validation.ts の Spot を JSON で保存する。
-- category / lat / lon は今後の絞り込み・範囲検索用に列としても持つ。
CREATE TABLE spots (
  id TEXT PRIMARY KEY,
  position INTEGER NOT NULL,
  category TEXT NOT NULL,
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  data TEXT NOT NULL
);

CREATE INDEX spots_category ON spots (category);
CREATE INDEX spots_lat_lon ON spots (lat, lon);
