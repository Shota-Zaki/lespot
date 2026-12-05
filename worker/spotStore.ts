import bootstrap from '../data/bootstrap-spots.json' with { type: 'json' };
import {
  datasetSchema,
  parseDataset,
  type Dataset,
  type Spot,
} from '../src/lib/validation';
import type { D1Database, D1PreparedStatement } from './d1';

export type Stored = { revision: number; data: Dataset };

const INSERT_SPOT =
  'INSERT INTO spots (id, position, category, lat, lon, data) SELECT ?, ?, ?, ?, ?, ?';

function spotValues(spot: Spot, position: number): unknown[] {
  return [
    spot.id,
    position,
    spot.category,
    spot.lat,
    spot.lon,
    JSON.stringify(spot),
  ];
}

/**
 * 空のDBに data/bootstrap-spots.json を1回だけ入れる。
 * dataset_meta が既にあれば何もしない（運営者が変えたデータを上書きしない）。
 */
async function seed(db: D1Database, now: string): Promise<void> {
  const data = parseDataset(bootstrap);
  const notSeeded = 'WHERE NOT EXISTS (SELECT 1 FROM dataset_meta)';
  const statements: D1PreparedStatement[] = data.spots.map((spot, i) =>
    db.prepare(`${INSERT_SPOT} ${notSeeded}`).bind(...spotValues(spot, i)),
  );
  statements.push(
    db
      .prepare(
        'INSERT OR IGNORE INTO dataset_meta (id, revision, write_token, updated_at) VALUES (1, 1, ?, ?)',
      )
      .bind('seed', now),
  );
  await db.batch(statements);
}

async function readRevision(db: D1Database): Promise<number | null> {
  const row = await db
    .prepare('SELECT revision FROM dataset_meta WHERE id = 1')
    .first<{ revision: number }>();
  return row ? row.revision : null;
}

export async function loadStored(
  db: D1Database,
  now = new Date().toISOString(),
): Promise<Stored> {
  let revision = await readRevision(db);
  if (revision === null) {
    await seed(db, now);
    revision = await readRevision(db);
  }
  if (revision === null) throw new Error('DBの初期化に失敗しました');
  const { results } = await db
    .prepare('SELECT data FROM spots ORDER BY position')
    .all<{ data: string }>();
  const spots: unknown[] = results.map((row) => JSON.parse(row.data));
  return { revision, data: parseDataset({ schemaVersion: 1, spots }) };
}

/**
 * 管理画面からの更新。expectedRevision が今の revision と一致したときだけ反映する。
 * D1の無料枠（書き込み行数）を節約するため、変わったスポットだけを書き換える。
 * 1回の batch（トランザクション）の中で、先頭の UPDATE が成功した場合だけ
 * 後続の削除・追加が動くよう、毎回ちがう write_token で条件を付ける。
 */
export async function replaceStored(
  db: D1Database,
  expectedRevision: number,
  input: unknown,
  now = new Date().toISOString(),
  token: string = crypto.randomUUID(),
): Promise<Stored | null> {
  const revision = await readRevision(db);
  if (revision !== expectedRevision) return null;
  const data = parseDataset(datasetSchema.parse(input));
  const { results: rows } = await db
    .prepare('SELECT id, position, data FROM spots')
    .all<{ id: string; position: number; data: string }>();
  const existing = new Map(rows.map((row) => [row.id, row]));
  const next = expectedRevision + 1;
  const mine = 'WHERE (SELECT write_token FROM dataset_meta WHERE id = 1) = ?';
  const keep = new Set(data.spots.map((spot) => spot.id));
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        'UPDATE dataset_meta SET revision = ?, write_token = ?, updated_at = ? WHERE id = 1 AND revision = ?',
      )
      .bind(next, token, now, expectedRevision),
  ];
  for (const row of rows) {
    if (!keep.has(row.id))
      statements.push(
        db.prepare(`DELETE FROM spots ${mine} AND id = ?`).bind(token, row.id),
      );
  }
  data.spots.forEach((spot, i) => {
    const before = existing.get(spot.id);
    if (before && before.position === i && before.data === JSON.stringify(spot))
      return;
    statements.push(
      db
        .prepare(
          `${INSERT_SPOT} ${mine} ON CONFLICT(id) DO UPDATE SET position = excluded.position, category = excluded.category, lat = excluded.lat, lon = excluded.lon, data = excluded.data`,
        )
        .bind(...spotValues(spot, i), token),
    );
  });
  const [update] = await db.batch(statements);
  if (!update || update.meta.changes !== 1) return null;
  return { revision: next, data };
}
