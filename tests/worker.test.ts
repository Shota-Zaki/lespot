// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import worker, { clearPublicSpotsCache } from '../worker/index';
import type { Env } from '../worker/d1';
import { replaceStored } from '../worker/spotStore';
import { createMigratedD1 } from './helpers/migratedD1';
import { parseDataset } from '../src/lib/validation';
import { loadSpotDataset, SPOTS_DIR } from '../scripts/spot-files';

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

  it('accepts a full save of all data/spots (over 300KB) and rejects bodies over 2MB', async () => {
    await request('/api/spots');
    const data = parseDataset(loadSpotDataset(SPOTS_DIR));
    const bytes = new TextEncoder().encode(
      JSON.stringify({ revision: 1, data }),
    ).length;
    // 2026-12-12 に158件で約309KBになり、以前の上限（300KB）では 413 だった。
    // ブラウザは Content-Length（バイト数）を付けて送るので、同じ値を付ける。
    expect(bytes).toBeGreaterThan(300_000);
    const saved = await adminPut(
      { revision: 1, data },
      { 'content-length': String(bytes) },
    );
    expect(saved.status).toBe(200);
    const listed = (await (await request('/api/spots')).json()) as {
      spots: unknown[];
    };
    expect(listed.spots).toHaveLength(data.spots.length);

    const tooLarge = await adminPut(
      { revision: 2, data },
      { 'content-length': '2000001' },
    );
    expect(tooLarge.status).toBe(413);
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

  it('keeps an unknown amenity as a missing key and rejects null', async () => {
    const stored = (await (
      await request('/api/admin/spots', {
        headers: { authorization: `Bearer ${TOKEN}` },
      })
    ).json()) as {
      revision: number;
      data: { schemaVersion: 1; spots: { id: string; amenities?: unknown }[] };
    };
    const targetId = stored.data.spots[0]!.id;
    const withAmenities = (amenities: unknown) => ({
      ...stored.data,
      spots: stored.data.spots.map((s, i) =>
        i === 0 ? { ...s, amenities } : s,
      ),
    });

    // 未確認の indoor はキーを持たないまま保存され、false で埋めない
    const saved = await adminPut({
      revision: 1,
      data: withAmenities({ power: true }),
    });
    expect(saved.status).toBe(200);
    const after = (await (
      await request('/api/admin/spots', {
        headers: { authorization: `Bearer ${TOKEN}` },
      })
    ).json()) as typeof stored;
    const spot = after.data.spots.find((s) => s.id === targetId)!;
    expect(spot.amenities).toEqual({ power: true });
    expect('indoor' in (spot.amenities as object)).toBe(false);

    // 未確認を null で送るのは検査で弾く
    expect(
      (
        await adminPut({
          revision: after.revision,
          data: withAmenities({ indoor: null }),
        })
      ).status,
    ).toBe(400);
  });

  it('passes non-API paths to static assets and 404s unknown APIs', async () => {
    expect(await (await request('/')).text()).toBe('asset');
    expect((await request('/api/unknown')).status).toBe(404);
    expect((await request('/api/spots', { method: 'DELETE' })).status).toBe(
      405,
    );
  });

  it('serves index.html for page URLs and an uncached 404 for a missing /assets/* file', async () => {
    // not_found_handling: "none" の静的ファイル配信のまね：dist/ にあるのは / と /assets/main-abc.js だけ
    const seen: string[] = [];
    env.ASSETS = {
      fetch: async (req) => {
        const { pathname } = new URL(req.url);
        seen.push(pathname);
        if (pathname === '/')
          return new Response('<!doctype html>', {
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-cache',
            },
          });
        if (pathname === '/assets/main-abc.js')
          return new Response('js', {
            headers: {
              'Content-Type': 'text/javascript',
              'Cache-Control': 'public, max-age=31536000, immutable',
            },
          });
        return new Response(null, { status: 404 });
      },
    };
    const missing = await request('/assets/MapView-OLDHASH.js', {
      headers: { 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'script' },
    });
    expect(missing.status).toBe(404);
    expect(missing.headers.get('cache-control')).toBe('no-store');
    expect(missing.headers.get('x-content-type-options')).toBe('nosniff');
    expect(missing.headers.get('content-type')).not.toContain('text/html');
    expect(seen).toEqual(['/assets/MapView-OLDHASH.js']);

    // /assets/ の外（画面の URL）は今までの SPA の設定と同じく index.html
    seen.length = 0;
    const page = await request('/some/path', {
      headers: { 'sec-fetch-mode': 'navigate' },
    });
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(page.headers.get('cache-control')).toBe('no-cache');
    expect(seen).toEqual(['/some/path', '/']);

    // ある /assets/* はそのまま返す
    const js = await request('/assets/main-abc.js');
    expect(js.status).toBe(200);
    expect(await js.text()).toBe('js');
  });

  it('does not fail on non-GET/HEAD requests to missing paths and keeps conditional headers on the index.html refetch', async () => {
    // 静的ファイル配信のまね：本文を読み切り（本番の ASSETS も要求を消費する）、If-None-Match が合えば 304
    const seen: {
      pathname: string;
      method: string;
      ifNoneMatch: string | null;
    }[] = [];
    env.ASSETS = {
      fetch: async (req) => {
        const { pathname } = new URL(req.url);
        seen.push({
          pathname,
          method: req.method,
          ifNoneMatch: req.headers.get('if-none-match'),
        });
        await req.text();
        if (pathname !== '/') return new Response(null, { status: 404 });
        if (req.headers.get('if-none-match') === '"idx"')
          return new Response(null, {
            status: 304,
            headers: { ETag: '"idx"' },
          });
        return new Response(req.method === 'HEAD' ? null : '<!doctype html>', {
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache',
            ETag: '"idx"',
          },
        });
      },
    };

    // GET・HEAD 以外は index.html を返さず、500 にもしない（本文付き POST、本文なし POST、PUT、OPTIONS）
    for (const [path, init] of [
      ['/some/path', { method: 'POST', body: 'a=1' }],
      ['/some/path', { method: 'POST' }],
      ['/favicon.ico', { method: 'POST', body: 'x' }],
      ['/some/path', { method: 'PUT', body: '{}' }],
      ['/some/path', { method: 'OPTIONS' }],
    ] as const) {
      seen.length = 0;
      const res = await request(path, init);
      expect([404, 405]).toContain(res.status);
      expect(res.headers.get('content-type') ?? '').not.toContain('text/html');
      expect(seen.map((s) => s.pathname)).toEqual([path]);
    }

    // HEAD でも index.html
    seen.length = 0;
    const head = await request('/some/path', { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(head.headers.get('content-type')).toContain('text/html');
    expect(seen.map((s) => [s.pathname, s.method])).toEqual([
      ['/some/path', 'HEAD'],
      ['/', 'HEAD'],
    ]);

    // 取り直しに元の If-None-Match が引き継がれ、304 がそのまま返る
    seen.length = 0;
    const revalidated = await request('/some/path', {
      headers: { 'If-None-Match': '"idx"' },
    });
    expect(revalidated.status).toBe(304);
    expect(seen).toEqual([
      { pathname: '/some/path', method: 'GET', ifNoneMatch: '"idx"' },
      { pathname: '/', method: 'GET', ifNoneMatch: '"idx"' },
    ]);
  });

  it('does not keep an HTML fallback under /assets/ even if the asset server returns one', async () => {
    // not_found_handling を "single-page-application" に戻した場合のまね（index.html に /assets/* の1年キャッシュ）
    env.ASSETS = {
      fetch: async () =>
        new Response('<!doctype html>', {
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'public, max-age=31536000, immutable',
          },
        }),
    };
    const missing = await request('/assets/MapView-OLDHASH.js');
    expect(missing.status).toBe(404);
    expect(missing.headers.get('cache-control')).toBe('no-store');
  });
});
