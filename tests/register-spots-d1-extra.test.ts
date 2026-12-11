// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseDataset, type Spot } from '../src/lib/validation';
import { createNodeD1 } from '../scripts/node-d1';
import { loadSpotDataset } from '../scripts/spot-files';
import {
  buildRegisterSql,
  normalizeSpots,
  planRegistration,
  type StoredSpotRow,
} from '../scripts/spot-register-sql';
import { loadStored, replaceStored } from '../worker/spotStore';
import { createMigratedD1 } from './helpers/migratedD1';

type NodeD1 = ReturnType<typeof createNodeD1>;

// fixtures は fixture: true で parseDataset を通らないので、本物の data/spots から3件使う
const REAL = parseDataset(loadSpotDataset('data/spots')).spots;
const [a, b, c] = REAL.slice(0, 3) as [Spot, Spot, Spot];
const NOW = '2026-12-12T00:00:00.000Z';

/** 引用符・改行・絵文字・SQLの区切りに見える文字を含む値 */
const TRICKY = [
  "Joe's 🍵カフェ'; DELETE FROM spots; --",
  '二重引用符 " とバックスラッシュ \\ と改行\nと\r\nとタブ\tと /* コメント */',
  '行区切り 段落区切り 絵文字👨‍👩‍👧‍👦と結合文字が́',
].join(' | ');

function seededDb(rows: StoredSpotRow[], revision: number | null): NodeD1 {
  const db = createMigratedD1() as NodeD1;
  if (revision !== null)
    db.sqlite
      .prepare(
        "INSERT INTO dataset_meta (id, revision, write_token, updated_at) VALUES (1, ?, 'seed', ?)",
      )
      .run(revision, NOW);
  const insert = db.sqlite.prepare(
    'INSERT INTO spots (id, position, category, lat, lon, data) VALUES (?, ?, ?, ?, ?, ?)',
  );
  for (const row of rows) {
    const spot = JSON.parse(row.data) as Spot;
    insert.run(
      row.id,
      row.position,
      spot.category,
      spot.lat,
      spot.lon,
      row.data,
    );
  }
  return db;
}

function rowsOf(list: Spot[]): StoredSpotRow[] {
  return list.map((spot, position) => ({
    id: spot.id,
    position,
    data: JSON.stringify(spot),
  }));
}

function dump(db: NodeD1) {
  return {
    revision: (
      db.sqlite
        .prepare('SELECT revision FROM dataset_meta WHERE id = 1')
        .get() as { revision: number } | undefined
    )?.revision,
    spots: db.sqlite
      .prepare(
        'SELECT id, position, category, lat, lon, data FROM spots ORDER BY position',
      )
      .all(),
  };
}

/** 同じ状態のDB2つに、スクリプトのSQLと replaceStored をそれぞれ当てて結果を比べる */
async function compareWithReplaceStored(
  rows: StoredSpotRow[],
  revision: number,
  prepared: Spot[],
) {
  const viaScript = seededDb(rows, revision);
  const viaWorker = seededDb(rows, revision);
  const plan = planRegistration(rows, prepared);
  viaScript.sqlite.exec(
    buildRegisterSql(plan.writes, { revision, token: 'script', now: NOW }).join(
      '\n',
    ),
  );
  const saved = await replaceStored(
    viaWorker,
    revision,
    { schemaVersion: 1, spots: plan.next },
    NOW,
    'worker',
  );
  expect(saved).not.toBeNull();
  expect(dump(viaScript)).toEqual(dump(viaWorker));
  return { plan, db: viaScript };
}

describe('register-spots-d1 matches replaceStored', () => {
  it('add + update + keep DB-only spots gives the same rows and revision', async () => {
    const changed = { ...b, name: TRICKY, conditions: TRICKY };
    const { plan, db } = await compareWithReplaceStored(rowsOf([a, b]), 7, [
      c,
      changed,
    ]);
    expect(plan.added).toEqual([c.id]);
    expect(plan.updated).toEqual([b.id]);
    const stored = await loadStored(db);
    expect(stored.revision).toBe(8);
    expect(stored.data.spots).toEqual([a, changed, c]);
    expect(stored.data.spots[1]!.name).toBe(TRICKY);
  });

  it('closing a gap in positions gives the same rows as replaceStored', async () => {
    const rows = [
      { ...rowsOf([a])[0]!, position: 3 },
      { ...rowsOf([b])[0]!, position: 9 },
    ];
    await compareWithReplaceStored(rows, 2, [c]);
  });

  it('the real data/spots from an empty DB reads back unchanged through loadStored', async () => {
    const prepared = REAL;
    const db = seededDb([], null);
    const plan = planRegistration([], prepared);
    db.sqlite.exec(
      buildRegisterSql(plan.writes, {
        revision: null,
        token: 'first',
        now: NOW,
      }).join('\n'),
    );
    const stored = await loadStored(db);
    expect(stored.revision).toBe(1);
    expect(stored.data.spots).toEqual(prepared);
    // 2回目は何も書かない
    const again = planRegistration(dump(db).spots as StoredSpotRow[], prepared);
    expect(again.writes).toEqual([]);
  });

  it('does not seed bootstrap over the registered data on the next read', async () => {
    const db = seededDb([], null);
    const plan = planRegistration([], [c]);
    db.sqlite.exec(
      buildRegisterSql(plan.writes, {
        revision: null,
        token: 'first',
        now: NOW,
      }).join('\n'),
    );
    const stored = await loadStored(db);
    expect(stored.data.spots.map((s) => s.id)).toEqual([c.id]);
  });

  it('writes nothing on an empty DB when the Worker seeded it first', async () => {
    const db = seededDb([], null);
    const plan = planRegistration([], [c]);
    await loadStored(db); // Worker が先に bootstrap を入れる
    const before = dump(db);
    db.sqlite.exec(
      buildRegisterSql(plan.writes, {
        revision: null,
        token: 'late',
        now: NOW,
      }).join('\n'),
    );
    expect(dump(db)).toEqual(before);
  });

  it('a later admin save via replaceStored still works after the script wrote', async () => {
    const db = seededDb(rowsOf([a]), 1);
    const plan = planRegistration(rowsOf([a]), [b]);
    db.sqlite.exec(
      buildRegisterSql(plan.writes, {
        revision: 1,
        token: 'script',
        now: NOW,
      }).join('\n'),
    );
    expect(await replaceStored(db, 1, { schemaVersion: 1, spots: [a] })).toBe(
      null,
    );
    const saved = await replaceStored(db, 2, {
      schemaVersion: 1,
      spots: [b, a],
    });
    expect(saved?.revision).toBe(3);
    expect((await loadStored(db)).data.spots).toEqual([b, a]);
  });
});

describe('legacy rows in the DB are normalized like replaceStored', () => {
  it('rewrites a DB-only legacy row the same way replaceStored does', async () => {
    const legacy: Record<string, unknown> = {
      ...b,
      category: 'park',
      seatScale: 'many',
      amenities: { ...(b.amenities ?? {}), crowdLevel: 'busy' },
    };
    delete legacy.seatCapacity;
    const rows: StoredSpotRow[] = [
      ...rowsOf([a]),
      { id: b.id, position: 1, data: JSON.stringify(legacy) },
    ];
    const revision = 4;
    const viaScript = seededDb(rows, revision);
    const viaWorker = seededDb(rows, revision);

    const plan = planRegistration(rows, [c], normalizeSpots);
    viaScript.sqlite.exec(
      buildRegisterSql(plan.writes, {
        revision,
        token: 'script',
        now: NOW,
      }).join('\n'),
    );
    // 管理画面は DB の内容（旧形式のまま）に新しいスポットを足して送る
    const saved = await replaceStored(
      viaWorker,
      revision,
      {
        schemaVersion: 1,
        spots: [...rows.map((row) => JSON.parse(row.data) as unknown), c],
      },
      NOW,
      'worker',
    );
    expect(saved).not.toBeNull();
    expect(dump(viaScript)).toEqual(dump(viaWorker));

    expect(plan.added).toEqual([c.id]);
    expect(plan.updated).toEqual([b.id]);
    const normalized = plan.next[1]!;
    expect(normalized.category).toBe('rest');
    expect(normalized.seatCapacity).toBe('10+');
    expect(normalized).not.toHaveProperty('seatScale');
    expect(normalized.amenities ?? {}).not.toHaveProperty('crowdLevel');
  });

  it('normalizeSpots is the same check as parseDataset', () => {
    expect(normalizeSpots([a, b])).toEqual(
      parseDataset({ schemaVersion: 1, spots: [a, b] }).spots,
    );
    expect(() => normalizeSpots([a, a])).toThrow();
  });
});
