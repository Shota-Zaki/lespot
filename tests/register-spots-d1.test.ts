// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { Spot } from '../src/lib/validation';
import { createNodeD1 } from '../scripts/node-d1';
import {
  buildRegisterSql,
  describeWrite,
  judgeWrite,
  MAX_STATEMENT_BYTES,
  NOT_YET_CONFIRMED,
  parseWranglerJson,
  planRegistration,
  sqlNumber,
  sqlString,
  type StoredSpotRow,
} from '../scripts/spot-register-sql';
import { createMigratedD1 } from './helpers/migratedD1';
import { spots } from './fixtures';

const [a, b, c] = spots as [Spot, Spot, Spot];
const NOW = '2026-12-12T00:00:00.000Z';

function rowsOf(list: Spot[]): StoredSpotRow[] {
  return list.map((spot, position) => ({
    id: spot.id,
    position,
    data: JSON.stringify(spot),
  }));
}

/** migrations を当てたDBに、revision と spots を入れた状態を作る */
function seededDb(list: Spot[], revision = 1) {
  const db = createMigratedD1() as ReturnType<typeof createNodeD1>;
  db.sqlite
    .prepare(
      "INSERT INTO dataset_meta (id, revision, write_token, updated_at) VALUES (1, ?, 'seed', ?)",
    )
    .run(revision, NOW);
  const insert = db.sqlite.prepare(
    'INSERT INTO spots (id, position, category, lat, lon, data) VALUES (?, ?, ?, ?, ?, ?)',
  );
  list.forEach((spot, i) =>
    insert.run(
      spot.id,
      i,
      spot.category,
      spot.lat,
      spot.lon,
      JSON.stringify(spot),
    ),
  );
  return db;
}

function readDb(db: ReturnType<typeof createNodeD1>) {
  const meta = db.sqlite
    .prepare('SELECT revision, write_token FROM dataset_meta WHERE id = 1')
    .get() as { revision: number; write_token: string } | undefined;
  const rows = db.sqlite
    .prepare('SELECT id, position, data FROM spots ORDER BY position')
    .all() as StoredSpotRow[];
  return { meta, rows };
}

describe('planRegistration', () => {
  it('adds only new spots, appended in data/spots order', () => {
    const plan = planRegistration(rowsOf([a]), [c, b, a]);
    expect(plan.added).toEqual([c.id, b.id]);
    expect(plan.updated).toEqual([]);
    expect(plan.next.map((s) => s.id)).toEqual([a.id, c.id, b.id]);
    expect(plan.writes.map((w) => [w.spot.id, w.position])).toEqual([
      [c.id, 1],
      [b.id, 2],
    ]);
  });

  it('updates changed spots in place and keeps the DB order', () => {
    const changed = { ...b, name: '名前を変えたB' };
    const plan = planRegistration(rowsOf([a, b, c]), [changed, a]);
    expect(plan.added).toEqual([]);
    expect(plan.updated).toEqual([b.id]);
    expect(plan.next.map((s) => s.id)).toEqual([a.id, b.id, c.id]);
    expect(plan.next[1]).toEqual(changed);
    expect(plan.writes).toEqual([{ spot: changed, position: 1 }]);
  });

  it('writes nothing when nothing changed', () => {
    const plan = planRegistration(rowsOf([a, b, c]), [c, a, b]);
    expect(plan.added).toEqual([]);
    expect(plan.updated).toEqual([]);
    expect(plan.reordered).toEqual([]);
    expect(plan.writes).toEqual([]);
  });

  it('never deletes spots that are only in the DB', () => {
    const plan = planRegistration(rowsOf([a, b, c]), [b]);
    expect(plan.next.map((s) => s.id)).toEqual([a.id, b.id, c.id]);
    expect(plan.writes).toEqual([]);
  });

  it('follows stored positions, not the order the rows came in', () => {
    const rows = rowsOf([a, b]).reverse();
    const plan = planRegistration(rows, [c]);
    expect(plan.next.map((s) => s.id)).toEqual([a.id, b.id, c.id]);
    expect(plan.writes.map((w) => w.spot.id)).toEqual([c.id]);
  });

  it('rewrites only the position when a gap in positions is closed', () => {
    const rows = [
      { ...rowsOf([a])[0]!, position: 0 },
      { ...rowsOf([b])[0]!, position: 5 },
    ];
    const plan = planRegistration(rows, []);
    expect(plan.reordered).toEqual([b.id]);
    expect(plan.updated).toEqual([]);
    expect(plan.writes).toEqual([{ spot: b, position: 1 }]);
  });
});

describe('planRegistration with normalize', () => {
  it('compares and writes DB-only spots in their normalized form', () => {
    const stale = { ...b, extra: 'old' };
    const rows: StoredSpotRow[] = [
      { id: a.id, position: 0, data: JSON.stringify(a) },
      { id: b.id, position: 1, data: JSON.stringify(stale) },
    ];
    const strip = (list: unknown[]) =>
      list.map((spot) => {
        const rest = { ...(spot as Spot & { extra?: string }) };
        delete rest.extra;
        return rest as Spot;
      });
    const plan = planRegistration(rows, [], strip);
    expect(plan.next[1]).toEqual(b);
    expect(plan.updated).toEqual([b.id]);
    expect(plan.writes).toEqual([{ spot: b, position: 1 }]);
  });

  it('passes every spot of the result through normalize once', () => {
    const seen: unknown[][] = [];
    planRegistration(rowsOf([a]), [b], (list) => {
      seen.push(list);
      return list as Spot[];
    });
    expect(seen).toHaveLength(1);
    expect((seen[0] as Spot[]).map((s) => s.id)).toEqual([a.id, b.id]);
  });
});

describe('sqlString / sqlNumber', () => {
  it('doubles single quotes', () => {
    expect(sqlString("O'Neil's")).toBe("'O''Neil''s'");
    expect(sqlString("'; DROP TABLE spots; --")).toBe(
      "'''; DROP TABLE spots; --'",
    );
    expect(sqlString("a -- b /* c */ $1 $ d'")).toBe(
      "'a -- b /* c */ $1 $ d'''",
    );
  });

  it('rejects NUL and non-finite numbers', () => {
    expect(() => sqlString('a\u0000b')).toThrow();
    expect(() => sqlNumber(Number.NaN)).toThrow();
    expect(() => sqlNumber(Number.POSITIVE_INFINITY)).toThrow();
    expect(sqlNumber(136.9084)).toBe('136.9084');
  });
});

describe('buildRegisterSql (run on SQLite with the real migrations)', () => {
  it('adds and updates like replaceStored, bumping the revision once', () => {
    const db = seededDb([a, b], 3);
    const changed = { ...a, conditions: '条件を変えた' };
    const plan = planRegistration(readDb(db).rows, [changed, c]);
    db.sqlite.exec(
      buildRegisterSql(plan.writes, {
        revision: 3,
        token: 'tok-1',
        now: NOW,
      }).join('\n'),
    );
    const { meta, rows } = readDb(db);
    expect(meta).toEqual({ revision: 4, write_token: 'tok-1' });
    expect(rows.map((r) => [r.id, r.position])).toEqual([
      [a.id, 0],
      [b.id, 1],
      [c.id, 2],
    ]);
    expect(JSON.parse(rows[0]!.data)).toEqual(changed);
    expect(rows[1]!.data).toBe(JSON.stringify(b));
  });

  it('stores values with quotes and semicolons exactly', () => {
    const db = seededDb([a]);
    const tricky = {
      ...b,
      name: "Joe's カフェ'; DROP TABLE spots; --",
      conditions:
        '引用符 \' と " と改行\nを含む -- 行コメント /* ブロック */ $1 $ ?1 :x',
    };
    const plan = planRegistration(readDb(db).rows, [tricky]);
    db.sqlite.exec(
      buildRegisterSql(plan.writes, {
        revision: 1,
        token: "t'o",
        now: NOW,
      }).join('\n'),
    );
    const { meta, rows } = readDb(db);
    expect(meta).toEqual({ revision: 2, write_token: "t'o" });
    expect(rows).toHaveLength(2);
    expect(JSON.parse(rows[1]!.data)).toEqual(tricky);
  });

  it('writes nothing when another save changed the revision first', () => {
    const db = seededDb([a], 2);
    const plan = planRegistration(rowsOf([a]), [b]);
    db.sqlite.exec(
      buildRegisterSql(plan.writes, {
        revision: 1,
        token: 'late',
        now: NOW,
      }).join('\n'),
    );
    const { meta, rows } = readDb(db);
    expect(meta).toEqual({ revision: 2, write_token: 'seed' });
    expect(rows.map((r) => r.id)).toEqual([a.id]);
  });

  it('creates dataset_meta on an empty DB', () => {
    const db = createMigratedD1() as ReturnType<typeof createNodeD1>;
    const plan = planRegistration([], [a, b]);
    db.sqlite.exec(
      buildRegisterSql(plan.writes, {
        revision: null,
        token: 'first',
        now: NOW,
      }).join('\n'),
    );
    const { meta, rows } = readDb(db);
    expect(meta).toEqual({ revision: 1, write_token: 'first' });
    expect(rows.map((r) => r.id)).toEqual([a.id, b.id]);
  });

  it('rejects a statement over the D1 limit with the spot id', () => {
    const huge = { ...a, conditions: 'あ'.repeat(40_000) };
    expect(() =>
      buildRegisterSql([{ spot: huge, position: 0 }], {
        revision: 1,
        token: 'x',
        now: NOW,
      }),
    ).toThrow(new RegExp(`${a.id}.*${MAX_STATEMENT_BYTES}`));
  });

  it('never emits DELETE', () => {
    const plan = planRegistration(rowsOf([a, b, c]), [{ ...a, name: '変更' }]);
    const sql = buildRegisterSql(plan.writes, {
      revision: 1,
      token: 'x',
      now: NOW,
    }).join('\n');
    expect(sql).not.toMatch(/DELETE/i);
    expect(sql.match(/^INSERT INTO spots/gm)).toHaveLength(1);
  });
});

describe('parseWranglerJson', () => {
  const result = [{ results: [{ 'Rows written': 3 }], success: true }];

  it('reads plain --json output', () => {
    expect(parseWranglerJson(JSON.stringify(result, null, 2))).toEqual(result);
  });

  it('skips spinner lines printed before the JSON (--remote --file)', () => {
    const stdout = [
      '╭ Checking if file needs uploading',
      '│ 🌀 Uploading abc.sql [x]',
      '╰ done',
      '',
      JSON.stringify(result, null, 2),
    ].join('\n');
    expect(parseWranglerJson(stdout)).toEqual(result);
  });

  it('returns null when there is no JSON array', () => {
    expect(parseWranglerJson('')).toBeNull();
    expect(parseWranglerJson('✘ [ERROR] Not logged in\n[oops')).toBeNull();
    expect(parseWranglerJson('{"error":{"text":"x"}}')).toBeNull();
  });
});

describe('parseWranglerJson (line endings and extra lines)', () => {
  const result = [{ results: [{ count: 158 }], success: true }];

  it('reads CRLF output with spinner lines', () => {
    const stdout = [
      '╭ Checking if file needs uploading',
      '╰ done',
      ...JSON.stringify(result, null, 2).split('\n'),
    ].join('\r\n');
    expect(parseWranglerJson(stdout)).toEqual(result);
  });

  it('reads the JSON when more lines follow it', () => {
    const stdout = [
      '│ 🌀 Uploading x.sql',
      JSON.stringify(result, null, 2),
      '🚣 Executed 3 queries',
      '[done]',
      '',
    ].join('\n');
    expect(parseWranglerJson(stdout)).toEqual(result);
  });

  it('reads single-line JSON between other lines', () => {
    const stdout = `note\n${JSON.stringify(result)}\ntrailer\n`;
    expect(parseWranglerJson(stdout)).toEqual(result);
  });
});

describe('judgeWrite / describeWrite', () => {
  const before = { revision: 2, write_token: 'old' };
  const base = {
    before,
    count: 160,
    expectedCount: 160,
    writeOk: true,
    token: 'mine',
  };

  it('applied: our token, revision+1 and the expected count', () => {
    const verdict = judgeWrite({
      ...base,
      after: { revision: 3, write_token: 'mine' },
    });
    expect(verdict).toEqual({
      kind: 'applied',
      revision: 3,
      count: 160,
      outputUnread: false,
    });
    expect(describeWrite(verdict, true)).toEqual({
      ok: true,
      message: '保存しました: revision 3、160件',
    });
  });

  it('applied with unreadable output adds a note but still succeeds', () => {
    const verdict = judgeWrite({
      ...base,
      writeOk: false,
      after: { revision: 3, write_token: 'mine' },
    });
    expect(verdict).toMatchObject({ kind: 'applied', outputUnread: true });
    const described = describeWrite(verdict, false);
    expect(described.ok).toBe(true);
    expect(described.message).toContain('反映されています');
  });

  it('unchanged: revision and token are as before', () => {
    const verdict = judgeWrite({ ...base, after: { ...before } });
    expect(verdict).toEqual({ kind: 'unchanged' });
    expect(describeWrite(verdict, true)).toEqual({
      ok: false,
      message:
        '書き込まれませんでした。D1 は元のままです。再実行してよいです。',
    });
  });

  it('unchanged with unreadable output gives the weaker guidance', () => {
    const verdict = judgeWrite({
      ...base,
      writeOk: false,
      after: { ...before },
    });
    expect(describeWrite(verdict, false)).toEqual({
      ok: false,
      message: NOT_YET_CONFIRMED,
    });
  });

  it('unchanged on an empty DB that is still empty', () => {
    expect(
      judgeWrite({ ...base, before: null, after: null, count: 0 }),
    ).toEqual({ kind: 'unchanged' });
  });

  it('conflict: another token and revision', () => {
    const verdict = judgeWrite({
      ...base,
      after: { revision: 3, write_token: 'someone-else' },
    });
    expect(verdict).toEqual({ kind: 'conflict', revision: 3 });
    const described = describeWrite(verdict, true);
    expect(described.ok).toBe(false);
    expect(described.message).toContain('write_token が別のもの');
    expect(described.message).toContain('revision 3');
  });

  it('conflict: dataset_meta created by someone else on an empty DB', () => {
    expect(
      judgeWrite({
        ...base,
        before: null,
        after: { revision: 1, write_token: 'seed' },
      }),
    ).toEqual({ kind: 'conflict', revision: 1 });
  });

  it('mismatch: our token but the count differs', () => {
    const verdict = judgeWrite({
      ...base,
      count: 159,
      after: { revision: 3, write_token: 'mine' },
    });
    expect(verdict).toEqual({
      kind: 'mismatch',
      revision: 3,
      expectedRevision: 3,
      count: 159,
      expectedCount: 160,
    });
    expect(describeWrite(verdict, true).ok).toBe(false);
  });

  it('mismatch: our token but the revision is not before+1', () => {
    expect(
      judgeWrite({ ...base, after: { revision: 5, write_token: 'mine' } }),
    ).toMatchObject({ kind: 'mismatch', revision: 5, expectedRevision: 3 });
  });
});
