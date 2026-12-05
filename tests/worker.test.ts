// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import worker, { clearPublicSpotsCache } from '../worker/index';
import type { Env } from '../worker/d1';
import { replaceStored } from '../worker/spotStore';
import { createMigratedD1 } from './helpers/migratedD1';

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
  clearPublicSpotsCache();
  env = {
    DB: createMigratedD1(),
    ASSETS: { fetch: async () => new Response('asset') },
    LESPOT_ADMIN_TOKEN: TOKEN,
  };
});

describe('Cloudflare Worker API (D1)', () => {
  it('seeds an empty DB once from bootstrap and serves public spots', async () => {
    const first = await request('/api/spots');
    expect(first.status).toBe(200);
    expect(first.headers.get('cache-control')).toBe('public, max-age=60');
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

  it('rewrites only changed spots to save D1 writes', async () => {
    const stored = (await (
      await request('/api/admin/spots', {
        headers: { authorization: `Bearer ${TOKEN}` },
      })
    ).json()) as {
      revision: number;
      data: { schemaVersion: 1; spots: { id: string; name: string }[] };
    };
    const batches: number[] = [];
    const db = env.DB;
    env.DB = {
      ...db,
      prepare: db.prepare.bind(db),
      batch: async (statements) => {
        batches.push(statements.length);
        return db.batch(statements);
      },
    };
    // 変更なしの保存は revision の更新1文だけ
    await adminPut({ revision: 1, data: stored.data });
    // 1件だけ名前を変えると、revision＋その1件の2文
    const spots = stored.data.spots.map((s, i) =>
      i === 0 ? { ...s, name: `${s.name}（改）` } : s,
    );
    await adminPut({ revision: 2, data: { ...stored.data, spots } });
    expect(batches).toEqual([1, 2]);
    const pub = (await (await request('/api/spots')).json()) as {
      spots: { name: string }[];
    };
    expect(pub.spots[0]!.name).toMatch(/（改）$/);
  });

  it('passes non-API paths to static assets and 404s unknown APIs', async () => {
    expect(await (await request('/')).text()).toBe('asset');
    expect((await request('/api/unknown')).status).toBe(404);
    expect((await request('/api/spots', { method: 'DELETE' })).status).toBe(
      405,
    );
  });
});
