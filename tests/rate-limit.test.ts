// @vitest-environment node
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import worker, {
  clearPublicSpotsCache,
  handleRequest,
  httpsRedirect,
  withHsts,
} from '../worker/index';
import type { Env, RateLimiter } from '../worker/d1';
import { HSTS_VALUE } from '../worker/http';
import { clearLimits } from '../worker/limiter';
import {
  RATE_LIMITED_MESSAGE,
  clientBucket,
  rateLimitKey,
} from '../worker/rateLimit';
import type { GetUser } from '../worker/session';
import { createMigratedD1 } from './helpers/migratedD1';

// E1：送信元 IP ごとの短い時間の回数制限（Workers Rate Limiting バインディング）と HSTS・https への転送。

const ORIGIN = 'https://lespot.example';
const TOKEN = 'test-admin-token';
const IP = '203.0.113.77';
const WRITE_LIMIT = 3;
const ADMIN_LIMIT = 2;

/** 呼ばれたキーを記録し、決めた回数を超えると success: false を返す偽のバインディング */
function fakeLimiter(limit: number) {
  const keys: string[] = [];
  const limiter: RateLimiter = {
    limit: vi.fn(async ({ key }: { key: string }) => {
      keys.push(key);
      return { success: keys.filter((k) => k === key).length <= limit };
    }),
  };
  return { limiter, keys };
}

let write: ReturnType<typeof fakeLimiter>;
let admin: ReturnType<typeof fakeLimiter>;
let tokenReads: number;
let env: Env;
let getUser: ReturnType<typeof vi.fn<GetUser>>;

function makeEnv(withLimiters = true): Env {
  const base: Env = {
    DB: createMigratedD1(),
    ASSETS: {
      fetch: async (request) =>
        new URL(request.url).pathname === '/'
          ? new Response('<!doctype html>index', {
              headers: { 'content-type': 'text/html' },
            })
          : new Response('Not Found', { status: 404 }),
    },
    ...(withLimiters
      ? {
          WRITE_RATE_LIMITER: write.limiter,
          ADMIN_RATE_LIMITER: admin.limiter,
        }
      : {}),
  };
  // 管理キーの比較（authorized）が LESPOT_ADMIN_TOKEN を読んだ回数を数える
  Object.defineProperty(base, 'LESPOT_ADMIN_TOKEN', {
    get: () => {
      tokenReads += 1;
      return TOKEN;
    },
    enumerable: true,
  });
  return base;
}

function send(
  path: string,
  init: RequestInit & { ip?: string } = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('cf-connecting-ip', init.ip ?? IP);
  return handleRequest(
    new Request(`${ORIGIN}${path}`, { ...init, headers }),
    env,
    getUser,
  );
}

beforeEach(() => {
  clearPublicSpotsCache();
  clearLimits();
  write = fakeLimiter(WRITE_LIMIT);
  admin = fakeLimiter(ADMIN_LIMIT);
  tokenReads = 0;
  getUser = vi.fn<GetUser>(async () => null);
  env = makeEnv();
});

describe('E1 回数制限（Workers Rate Limiting バインディング）', () => {
  it('1. Origin なしの POST /api/reviews は、上限内は今と同じ 403、超えた後は 429（JSON・no-store）で getUser を呼ばない', async () => {
    const post = () =>
      send('/api/reviews', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
    for (let i = 0; i < WRITE_LIMIT; i++) {
      const res = await post();
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: '不正な送信元です' });
    }
    const over = await post();
    expect(over.status).toBe(429);
    expect(over.headers.get('cache-control')).toBe('no-store');
    expect(over.headers.get('content-type')).toContain('application/json');
    expect(await over.json()).toEqual({ error: RATE_LIMITED_MESSAGE });
    // 403（送信元）で止まる要求も、429 の要求も、ログイン確認（D1）に進まない
    expect(getUser).not.toHaveBeenCalled();
    expect(admin.limiter.limit).not.toHaveBeenCalled();
  });

  it('1b. ログイン中の書き込みも、超えた後は getUser より前に 429', async () => {
    getUser.mockResolvedValue({ id: 'u1', name: 'u1さん' });
    for (let i = 0; i < WRITE_LIMIT; i++)
      await send('/api/favorites', {
        method: 'POST',
        headers: { origin: ORIGIN, 'content-type': 'application/json' },
        body: '{"spotId":"x"}',
      });
    const callsBefore = getUser.mock.calls.length;
    const over = await send('/api/favorites', {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: '{"spotId":"x"}',
    });
    expect(over.status).toBe(429);
    expect(getUser.mock.calls.length).toBe(callsBefore);
  });

  it('2. 書き込みの上限を超えた後も、GET の公開 API は 429 にならない。/api/auth/* は数えない', async () => {
    for (let i = 0; i <= WRITE_LIMIT; i++)
      await send('/api/reviews', { method: 'POST', body: '{}' });
    expect(
      (await send('/api/reviews', { method: 'POST', body: '{}' })).status,
    ).toBe(429);
    const before = write.keys.length;
    expect((await send('/api/spots')).status).toBe(200);
    expect((await send('/api/reviews?spotId=abc')).status).not.toBe(429);
    expect((await send('/api/submissions')).status).not.toBe(429);
    expect((await send('/api/spots', { method: 'HEAD' })).status).not.toBe(429);
    expect(write.keys.length).toBe(before);

    await send('/api/auth/sign-in/social', { method: 'POST', body: '{}' });
    await send('/api/auth/get-session');
    await send('/api/auth', { method: 'POST', body: '{}' });
    expect(write.keys.length).toBe(before);
    expect(admin.keys).toHaveLength(0);
  });

  it('3. /api/admin/* は GET も管理用で数え、超えた後は正しいトークンでも 429。管理キーを読む前に返る', async () => {
    const auth = { authorization: `Bearer ${TOKEN}` };
    expect((await send('/api/admin/spots', { headers: auth })).status).toBe(
      200,
    );
    expect((await send('/api/admin/reviews', { headers: auth })).status).toBe(
      200,
    );
    const readsBefore = tokenReads;
    expect(readsBefore).toBeGreaterThan(0);
    for (const path of [
      '/api/admin/spots',
      '/api/admin/reviews',
      '/api/admin/submissions',
    ]) {
      const res = await send(path, { headers: auth });
      expect(res.status).toBe(429);
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
    const put = await send('/api/admin/spots', {
      method: 'PUT',
      headers: { ...auth, origin: ORIGIN },
      body: '{}',
    });
    expect(put.status).toBe(429);
    expect(tokenReads).toBe(readsBefore);
    expect(admin.keys).toHaveLength(ADMIN_LIMIT + 4);
    expect(write.keys).toHaveLength(0);
  });

  it('3b. IP が違えば別に数える', async () => {
    for (let i = 0; i <= ADMIN_LIMIT; i++) await send('/api/admin/spots');
    expect((await send('/api/admin/spots')).status).toBe(429);
    expect(
      (await send('/api/admin/spots', { ip: '198.51.100.9' })).status,
    ).toBe(401);
  });

  it('4. バインディングが無いときは数えず、今のまま（上限を超える回数でも 403・401）', async () => {
    env = makeEnv(false);
    for (let i = 0; i < 10; i++) {
      expect(
        (await send('/api/reviews', { method: 'POST', body: '{}' })).status,
      ).toBe(403);
      expect((await send('/api/admin/spots')).status).toBe(401);
    }
  });

  it('4b. バインディングの呼び出しが失敗したら、通して今の応答を返す（ログに IP を出さない）', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    env = {
      ...makeEnv(false),
      WRITE_RATE_LIMITER: {
        limit: async () => {
          throw new Error('binding down');
        },
      },
    };
    const res = await send('/api/reviews', { method: 'POST', body: '{}' });
    expect(res.status).toBe(403);
    const logged = error.mock.calls.flat().join(' ');
    expect(logged).toContain('binding down');
    expect(logged).not.toContain(IP);
    error.mockRestore();
  });

  it('5. バインディングに渡すキーに IP の文字列が含まれない', async () => {
    await send('/api/reviews', { method: 'POST', body: '{}' });
    await send('/api/admin/spots');
    const keys = [...write.keys, ...admin.keys];
    expect(keys).toHaveLength(2);
    for (const key of keys) {
      expect(key).not.toContain(IP);
      expect(key).not.toContain('203.0.113');
      expect(key).toMatch(/^[0-9a-f]{64}$/);
    }
    // 同じ IP なら同じキー、違う IP なら違うキー
    const make = (ip: string) =>
      rateLimitKey(
        new Request(ORIGIN, { headers: { 'cf-connecting-ip': ip } }),
      );
    expect(await make(IP)).toBe(write.keys[0]);
    expect(await make('198.51.100.9')).not.toBe(write.keys[0]);
  });

  it('5b. IPv6 は /64 で数える（同じ /64 は同じキー、別の /64 は別のキー）', async () => {
    const make = (ip: string) =>
      rateLimitKey(
        new Request(ORIGIN, { headers: { 'cf-connecting-ip': ip } }),
      );
    const a = await make('2001:db8:1:2:aaaa:bbbb:cccc:1');
    expect(await make('2001:db8:1:2::ffff')).toBe(a);
    expect(await make('2001:0DB8:0001:0002:0:0:0:0')).toBe(a);
    expect(await make('2001:db8:1:3:aaaa:bbbb:cccc:1')).not.toBe(a);
    expect(await make('2001:db8:2:2::1')).not.toBe(a);
    for (const key of [a, await make('2001:db8:1:3::1')])
      expect(key).not.toContain('2001');
  });

  it('5c. clientBucket：:: の省略形・IPv4 射影アドレス・IPv4・読めない値', () => {
    expect(clientBucket('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64');
    expect(clientBucket('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(clientBucket('::1')).toBe('0:0:0:0::/64');
    expect(clientBucket('::')).toBe('0:0:0:0::/64');
    expect(clientBucket('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
    expect(clientBucket('2001:db8:1:2:3:4::')).toBe('2001:db8:1:2::/64');
    // IPv4 射影アドレスは IPv4 として数える（別の IPv4 は別の単位）
    expect(clientBucket('::ffff:203.0.113.77')).toBe('203.0.113.77');
    expect(clientBucket('::FFFF:cb00:714d')).toBe('203.0.113.77');
    expect(clientBucket('::ffff:203.0.113.78')).toBe('203.0.113.78');
    // 射影ではない埋め込み IPv4 は普通の IPv6 として /64
    expect(clientBucket('64:ff9b::203.0.113.77')).toBe('64:ff9b:0:0::/64');
    // IPv4 は従来どおり（/32）
    expect(clientBucket('203.0.113.77')).toBe('203.0.113.77');
    expect(clientBucket('203.0.113.78')).toBe('203.0.113.78');
    // 読めない値はそのまま（小文字）
    for (const bad of [
      '1::2::3',
      '1:2:3:4:5:6:7:8:9',
      '1:2:3',
      'g::1',
      '::ffff:1.2.3.999',
      '12345::1',
      '1:2:3:4:5:6:7::8',
    ])
      expect(clientBucket(bad)).toBe(bad.toLowerCase());
  });
});

describe('E1 HSTS（default export の fetch）', () => {
  const fetchVia = (path: string, init: RequestInit = {}) =>
    worker.fetch(new Request(`${ORIGIN}${path}`, init), env);

  it('6. API・401・429・静的ファイル・404 のすべてに HSTS（includeSubDomains・preload なし）', async () => {
    expect(HSTS_VALUE).toBe('max-age=31536000');
    for (let i = 0; i < ADMIN_LIMIT; i++) await fetchVia('/api/admin/spots');
    const responses = [
      await fetchVia('/api/spots'),
      await fetchVia('/api/auth-providers'),
      await fetchVia('/api/admin/spots'), // 上限を超えて 429
      await fetchVia('/assets/missing-123.js'), // 保存しない 404
      await fetchVia('/some/path'), // index.html
      await fetchVia('/api/no-such'), // 404 JSON
    ];
    expect(responses.map((r) => r.status)).toEqual([
      200, 200, 429, 404, 200, 404,
    ]);
    for (const res of responses)
      expect(res.headers.get('strict-transport-security')).toBe(
        'max-age=31536000',
      );
  });

  it('6b. 管理 API の 401 にも HSTS', async () => {
    env = makeEnv(false);
    const res = await fetchVia('/api/admin/spots');
    expect(res.status).toBe(401);
    expect(res.headers.get('strict-transport-security')).toBe(HSTS_VALUE);
  });

  it('6c. ヘッダーを変えられない応答は作り直して付け、状態と本文と元のヘッダーを保つ', async () => {
    const original = new Response('body', {
      status: 404,
      statusText: 'Not Found',
      headers: { 'content-type': 'text/plain', 'x-keep': '1' },
    });
    const frozen = new Headers(original.headers);
    frozen.set = () => {
      throw new TypeError('immutable');
    };
    Object.defineProperty(original, 'headers', { value: frozen });
    const res = withHsts(original);
    expect(res).not.toBe(original);
    expect(res.status).toBe(404);
    expect(res.statusText).toBe('Not Found');
    expect(res.headers.get('x-keep')).toBe('1');
    expect(res.headers.get('strict-transport-security')).toBe(HSTS_VALUE);
    expect(await res.text()).toBe('body');
  });

  it('6d. public/_headers の /* に同じ値があり、includeSubDomains・preload が無い', () => {
    // コメント行を除き、改行を \n にそろえる（Windows の作業ツリーでも同じに読む）
    const headers = readFileSync('public/_headers', 'utf8')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .filter((line) => !line.startsWith('#'))
      .join('\n');
    expect(headers).toMatch(
      /^\/\*\n(?: {2}.+\n)*? {2}Strict-Transport-Security: max-age=31536000\n/m,
    );
    expect(headers.match(/Strict-Transport-Security/g)).toHaveLength(1);
    expect(headers).not.toMatch(/includeSubDomains|preload/i);
  });

  it('7. wrangler.jsonc に ratelimits が2つあり、period が 60', () => {
    const text = readFileSync('wrangler.jsonc', 'utf8');
    const block = /"ratelimits":\s*\[([\s\S]*?)\n {2}\]/.exec(text)?.[1] ?? '';
    const names = [...block.matchAll(/"name":\s*"([A-Z_]+)"/g)].map(
      (m) => m[1],
    );
    expect(names).toEqual(['WRITE_RATE_LIMITER', 'ADMIN_RATE_LIMITER']);
    const periods = [...block.matchAll(/"period":\s*(\d+)/g)].map((m) => m[1]);
    expect(periods).toEqual(['60', '60']);
    const ids = [...block.matchAll(/"namespace_id":\s*"(\d+)"/g)].map(
      (m) => m[1],
    );
    expect(new Set(ids).size).toBe(2);
  });
});

describe('http から https への転送', () => {
  it('http の要求は同じパス・クエリの https へ 301（API でも、ほかのパスでも）', async () => {
    for (const path of ['/api/spots?x=1&y=2', '/some/path?q=a', '/']) {
      const res = await worker.fetch(
        new Request(`http://lespot.zakkolab.com${path}`),
        env,
      );
      expect(res.status).toBe(301);
      expect(res.headers.get('location')).toBe(
        `https://lespot.zakkolab.com${path}`,
      );
    }
    // 転送では D1・回数制限に進まない
    expect(write.keys).toHaveLength(0);
    expect(admin.keys).toHaveLength(0);
  });

  it('GET・HEAD 以外の http は、メソッドと本文を保つ 308 で転送し、回数制限に数えない', async () => {
    for (const method of ['POST', 'PUT', 'DELETE']) {
      const res = await worker.fetch(
        new Request('http://lespot.zakkolab.com/api/admin/spots?a=1', {
          method,
          ...(method === 'DELETE' ? {} : { body: '{}' }),
        }),
        env,
      );
      expect(res.status).toBe(308);
      expect(res.headers.get('location')).toBe(
        'https://lespot.zakkolab.com/api/admin/spots?a=1',
      );
    }
    const head = await worker.fetch(
      new Request('http://lespot.zakkolab.com/api/spots', { method: 'HEAD' }),
      env,
    );
    expect(head.status).toBe(301);
    expect(admin.keys).toHaveLength(0);
    expect(write.keys).toHaveLength(0);
  });

  it('手元（localhost・127.0.0.1・[::1]）の http は転送しない', async () => {
    for (const host of [
      'localhost:8787',
      '127.0.0.1:8787',
      '[::1]:8787',
      'localhost',
    ]) {
      expect(httpsRedirect(new Request(`http://${host}/api/spots`))).toBeNull();
      const res = await worker.fetch(
        new Request(`http://${host}/api/spots`),
        env,
      );
      expect(res.status).toBe(200);
    }
  });

  it('wrangler dev（URL は routes のホスト、送信元はループバック・プライベート）の http は転送しない', async () => {
    for (const ip of [
      '127.0.0.1',
      '::1',
      '10.0.0.5',
      '192.168.1.20',
      '172.16.0.1',
      '172.31.255.1',
      'fd12:3456::1',
      'fe80::1',
    ]) {
      const request = new Request('http://lespot.zakkolab.com/api/spots', {
        headers: { 'cf-connecting-ip': ip },
      });
      expect(httpsRedirect(request)).toBeNull();
    }
    const res = await worker.fetch(
      new Request('http://lespot.zakkolab.com/api/spots', {
        headers: { 'cf-connecting-ip': '127.0.0.1' },
      }),
      env,
    );
    expect(res.status).toBe(200);
    // 公開のアドレスからは転送する（172.32.x はプライベートではない）
    for (const ip of [IP, '172.32.0.1', '2001:db8::1'])
      expect(
        httpsRedirect(
          new Request('http://lespot.zakkolab.com/api/spots', {
            headers: { 'cf-connecting-ip': ip },
          }),
        )?.status,
      ).toBe(301);
  });

  it('https の要求は転送しない', () => {
    expect(httpsRedirect(new Request(`${ORIGIN}/api/spots`))).toBeNull();
  });
});
