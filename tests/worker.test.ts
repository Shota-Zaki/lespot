// @vitest-environment node
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import worker from '../worker/index';
import type {
  D1Database,
  D1PreparedStatement,
  D1Result,
  Env,
} from '../worker/d1';
import { replaceStored } from '../worker/spotStore';

/** node:sqlite で D1 の使う部分だけを再現するテスト用アダプター */
function createD1(): D1Database {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync('migrations/0001_spots.sql', 'utf8'));
  const statement = (sql: string, params: unknown[] = []) => {
    const args = params as SQLInputValue[];
    const runSync = (): D1Result => ({
      results: [],
      meta: { changes: Number(sqlite.prepare(sql).run(...args).changes) },
    });
    const stmt: D1PreparedStatement & { runSync: () => D1Result } = {
      bind: (...values) => statement(sql, values),
      first: async <T>() =>
        (sqlite.prepare(sql).get(...args) as T | undefined) ?? null,
      all: async <T>() => ({
        results: sqlite.prepare(sql).all(...args) as T[],
        meta: { changes: 0 },
      }),
      run: async () => runSync(),
      runSync,
    };
    return stmt;
  };
  return {
    prepare: (sql) => statement(sql),
    batch: async (statements) => {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map((s) =>
          (s as D1PreparedStatement & { runSync: () => D1Result }).runSync(),
        );
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

const ORIGIN = 'https://lespot.example';
const TOKEN = 'test-admin-token';
let env: Env;

function request(path: string, init: RequestInit = {}) {
  return worker.fetch(new Request(`${ORIGIN}${path}`, init), env);
}

function adminPut(body: unknown, headers: Record<string, string> = {}) {
  return request('/api/admin/spots', {
    method: 'PUT',
    headers: {
      authorization: `Bearer ${TOKEN}`,
      origin: ORIGIN,
      'content-type': 'application/json',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  env = {
    DB: createD1(),
    ASSETS: { fetch: async () => new Response('asset') },
    LESPOT_ADMIN_TOKEN: TOKEN,
  };
});

describe('Cloudflare Worker API (D1)', () => {
  it('seeds an empty DB once from bootstrap and serves public spots', async () => {
    const first = await request('/api/spots');
    expect(first.status).toBe(200);
    expect(first.headers.get('cache-control')).toBe('no-store');
    const data = (await first.json()) as { spots: { category: string }[] };
    expect(data.spots).toHaveLength(25);
    expect(new Set(data.spots.map((s) => s.category))).toEqual(
      new Set(['rest']),
    );
    const again = (await (await request('/api/spots')).json()) as {
      spots: unknown[];
    };
    expect(again.spots).toHaveLength(25);
  });

  it('requires the admin token', async () => {
    expect((await request('/api/admin/spots')).status).toBe(401);
    const wrong = await request('/api/admin/spots', {
      headers: { authorization: 'Bearer wrong' },
    });
    expect(wrong.status).toBe(401);
    const ok = await request('/api/admin/spots', {
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { revision: number }).revision).toBe(1);
  });

  it('updates with optimistic locking and rejects stale or invalid writes', async () => {
    const current = (await (
      await request('/api/admin/spots', {
        headers: { authorization: `Bearer ${TOKEN}` },
      })
    ).json()) as { revision: number; data: { spots: { id: string }[] } };
    const kept = { ...current.data, spots: current.data.spots.slice(0, 3) };

    const saved = await adminPut({ revision: 1, data: kept });
    expect(saved.status).toBe(200);
    expect(((await saved.json()) as { revision: number }).revision).toBe(2);
    const pub = (await (await request('/api/spots')).json()) as {
      spots: { id: string }[];
    };
    expect(pub.spots.map((s) => s.id)).toEqual(kept.spots.map((s) => s.id));

    expect((await adminPut({ revision: 1, data: kept })).status).toBe(409);
    expect(
      (await adminPut({ revision: 2, data: { schemaVersion: 1, spots: [{}] } }))
        .status,
    ).toBe(400);
    expect(
      (
        await adminPut(
          { revision: 2, data: kept },
          { origin: 'https://evil.example' },
        )
      ).status,
    ).toBe(403);
  });

  it('does not apply a write whose revision was taken by another writer', async () => {
    await request('/api/spots');
    const data = { schemaVersion: 1, spots: [] };
    // 古い revision を前提にした書き込みは反映しない
    expect(await replaceStored(env.DB, 1, data, undefined, 'a')).not.toBeNull();
    expect(await replaceStored(env.DB, 1, data, undefined, 'b')).toBeNull();
  });

  it('writes only the spots that changed (D1 free-tier row writes)', async () => {
    const current = (await (
      await request('/api/admin/spots', {
        headers: { authorization: `Bearer ${TOKEN}` },
      })
    ).json()) as {
      revision: number;
      data: { schemaVersion: 1; spots: { id: string; name: string }[] };
    };
    const real = env.DB;
    const batches: number[] = [];
    env.DB = {
      prepare: (sql) => real.prepare(sql),
      batch: (statements) => {
        batches.push(statements.length);
        return real.batch(statements);
      },
    };

    // 変更なし：何も書かず、revision も進めない
    const same = await replaceStored(env.DB, 1, current.data);
    expect(same?.revision).toBe(1);
    expect(batches).toEqual([]);

    // 1件の内容変更＋末尾の1件削除：meta更新 + UPSERT 1 + DELETE 1 の3文だけ
    const spots = current.data.spots.slice(0, -1);
    spots[0] = { ...spots[0]!, name: '名前を変えたスポット' };
    const saved = await replaceStored(env.DB, 1, { ...current.data, spots });
    expect(saved?.revision).toBe(2);
    expect(batches).toEqual([3]);
    const pub = (await (await request('/api/spots')).json()) as {
      spots: { id: string; name: string }[];
    };
    expect(pub.spots.map((s) => s.id)).toEqual(spots.map((s) => s.id));
    expect(pub.spots[0]!.name).toBe('名前を変えたスポット');
  });

  it('passes non-API paths to static assets and 404s unknown APIs', async () => {
    expect(await (await request('/')).text()).toBe('asset');
    expect((await request('/api/unknown')).status).toBe(404);
    expect((await request('/api/spots', { method: 'DELETE' })).status).toBe(
      405,
    );
  });
});
