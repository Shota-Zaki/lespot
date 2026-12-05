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

type Row = { id: string; position: number; data: string };

async function loadRows(
  db: D1Database,
  now: string,
): Promise<{ revision: number; rows: Row[] }> {
  let revision = await readRevision(db);
  if (revision === null) {
    await seed(db, now);
    revision = await readRevision(db);
  }
  if (revision === null) throw new Error('DBの初期化に失敗しました');
  const { results } = await db
    .prepare('SELECT id, position, data FROM spots ORDER BY position')
    .all<Row>();
  return { revision, rows: results };
}

function toStored(revision: number, rows: Row[]): Stored {
  const spots: unknown[] = rows.map((row) => JSON.parse(row.data));
  return { revision, data: parseDataset({ schemaVersion: 1, spots }) };
}

export async function loadStored(
  db: D1Database,
  now = new Date().toISOString(),
): Promise<Stored> {
  const { revision, rows } = await loadRows(db, now);
  return toStored(revision, rows);
}

/**
 * 管理画面・登録スクリプトからの全件更新。expectedRevision が今の revision と一致したときだけ反映する。
 * D1 無料枠の書き込み行数を抑えるため、今のDBと比べて変わったスポットだけを書く
 * （追加・内容や並び順の変更は UPSERT、無くなったものは DELETE）。変更が無ければ何も書かない。
 * 1回の batch（トランザクション）の中で、先頭の UPDATE が成功した場合だけ
 * 後続の書き込みが動くよう、毎回ちがう write_token で条件を付ける。
 */
export async function replaceStored(
  db: D1Database,
  expectedRevision: number,
  input: unknown,
  now = new Date().toISOString(),
  token: string = crypto.randomUUID(),
): Promise<Stored | null> {
  const current = await loadRows(db, now);
  if (current.revision !== expectedRevision) return null;
  const data = parseDataset(datasetSchema.parse(input));
  const mine = 'WHERE (SELECT write_token FROM dataset_meta WHERE id = 1) = ?';

  const before = new Map(current.rows.map((row) => [row.id, row]));
  const writes: D1PreparedStatement[] = [];
  data.spots.forEach((spot, position) => {
    const old = before.get(spot.id);
    before.delete(spot.id);
    if (old && old.position === position && old.data === JSON.stringify(spot))
      return;
    writes.push(
      db
        .prepare(
          `${INSERT_SPOT} ${mine} ON CONFLICT(id) DO UPDATE SET position = excluded.position, category = excluded.category, lat = excluded.lat, lon = excluded.lon, data = excluded.data`,
        )
        .bind(...spotValues(spot, position), token),
    );
  });
  for (const id of before.keys())
    writes.push(
      db.prepare(`DELETE FROM spots ${mine} AND id = ?`).bind(token, id),
    );
  if (writes.length === 0) return { revision: expectedRevision, data };

  const next = expectedRevision + 1;
  const [update] = await db.batch([
    db
      .prepare(
        'UPDATE dataset_meta SET revision = ?, write_token = ?, updated_at = ? WHERE id = 1 AND revision = ?',
      )
      .bind(next, token, now, expectedRevision),
    ...writes,
  ]);
  if (!update || update.meta.changes !== 1) return null;
  return { revision: next, data };
}
