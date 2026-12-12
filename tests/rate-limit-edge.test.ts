// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import worker, {
  clearPublicSpotsCache,
  httpsRedirect,
  withHsts,
} from '../worker/index';
import type { Env, RateLimiter } from '../worker/d1';
import { HSTS_VALUE } from '../worker/http';
import { clearLimits } from '../worker/limiter';
import { rateLimitKey, rateLimiterFor } from '../worker/rateLimit';
import { createMigratedD1 } from './helpers/migratedD1';

// E1 の境界（tests/rate-limit.test.ts の続き）：本物の変更できないヘッダー、数える・数えない要求の境目、
// バインディングの同期の例外、http→https 転送のパス・クエリの保ち方。

const ORIGIN = 'https://lespot.example';
const IP = '203.0.113.77';

function recorder(limit = Number.POSITIVE_INFINITY) {
  const keys: string[] = [];
  const limiter: RateLimiter = {
    limit: async ({ key }) => {
      keys.push(key);
      return { success: keys.length <= limit };
    },
  };
  return { limiter, keys };
}

let write: ReturnType<typeof recorder>;
let admin: ReturnType<typeof recorder>;
let env: Env;

beforeEach(() => {
  clearPublicSpotsCache();
  clearLimits();
  write = recorder();
  admin = recorder();
  env = {
    DB: createMigratedD1(),
    ASSETS: {
      fetch: async (request) =>
        new URL(request.url).pathname === '/'
          ? new Response('<!doctype html>index', {
              headers: { 'content-type': 'text/html' },
            })
          : new Response('Not Found', { status: 404 }),
    },
    WRITE_RATE_LIMITER: write.limiter,
    ADMIN_RATE_LIMITER: admin.limiter,
    LESPOT_ADMIN_TOKEN: 'test-admin-token',
  };
});

const req = (path: string, init: RequestInit = {}) => {
  const headers = new Headers(init.headers);
  if (!headers.has('cf-connecting-ip')) headers.set('cf-connecting-ip', IP);
  return new Request(`${ORIGIN}${path}`, { ...init, headers });
};

describe('数える・数えない要求の境目', () => {
  it.each([
    ['POST', '/api/reviews', 'write'],
    ['PUT', '/api/reviews/abc', 'write'],
    ['DELETE', '/api/favorites/x', 'write'],
    ['PATCH', '/api/submissions/x', 'write'],
    ['OPTIONS', '/api/reviews', 'write'],
    ['POST', '/api/auth-providers', 'write'], // /api/auth の下ではない
    ['POST', '/api/authx', 'write'],
    ['GET', '/api/admin', 'admin'],
    ['HEAD', '/api/admin/spots', 'admin'],
    ['DELETE', '/api/admin/reviews/1', 'admin'],
    ['POST', '/api/adminx', 'write'], // /api/admin の下ではない
    ['GET', '/api/reviews', null],
    ['HEAD', '/api/spots', null],
    ['POST', '/api/auth', null],
    ['POST', '/api/auth/sign-out', null],
    ['POST', '/some/path', null], // /api/ の外（静的ファイル）は数えない
    ['GET', '/', null],
  ] as const)('%s %s → %s', (method, path, expected) => {
    const limiter = rateLimiterFor(req(path, { method }), env);
    expect(limiter).toBe(
      expected === 'write'
        ? write.limiter
        : expected === 'admin'
          ? admin.limiter
          : null,
    );
  });

  it('管理用のバインディングだけ無いときは、管理 API を書き込み用で数えない', () => {
    const { ADMIN_RATE_LIMITER: _omit, ...rest } = env;
    void _omit;
    expect(
      rateLimiterFor(req('/api/admin/spots', { method: 'PUT' }), rest),
    ).toBeNull();
  });

  it('cf-connecting-ip が無いときも IP 由来でない固定のキー（64桁の16進）になる', async () => {
    const key = await rateLimitKey(new Request(`${ORIGIN}/api/reviews`));
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).not.toContain('unknown');
  });

  it('IPv6 の送信元でもキーに生の文字列が入らない', async () => {
    const ip = '2001:db8::abcd';
    const key = await rateLimitKey(
      new Request(ORIGIN, { headers: { 'cf-connecting-ip': ip } }),
    );
    expect(key).not.toContain('2001');
    expect(key).not.toContain('abcd');
  });
});

describe('バインディングの失敗', () => {
  it('limit() が同期で例外を投げても、通して今の応答（403）を返す', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    env = {
      ...env,
      WRITE_RATE_LIMITER: {
        limit: () => {
          throw new Error('sync failure');
        },
      },
    };
    const res = await worker.fetch(
      req('/api/reviews', { method: 'POST', body: '{}' }),
      env,
    );
    expect(res.status).toBe(403);
    expect(res.headers.get('strict-transport-security')).toBe(HSTS_VALUE);
    expect(error.mock.calls.flat().join(' ')).not.toContain(IP);
    error.mockRestore();
  });

  it('limit() が success の無い値を返したときは 429（success が真でなければ超えたとみなす。今の振る舞いの記録）', async () => {
    // success が undefined の応答は「超えた」とみなされる（今の実装の振る舞いを記録する）
    env = {
      ...env,
      WRITE_RATE_LIMITER: {
        limit: async () => ({}) as { success: boolean },
      },
    };
    const res = await worker.fetch(
      req('/api/reviews', { method: 'POST', body: '{}' }),
      env,
    );
    expect(res.status).toBe(429);
  });
});

describe('HSTS（本物の変更できないヘッダー）', () => {
  it('Response.redirect（ヘッダーが immutable）でも例外にならず、Location と状態を保って付く', () => {
    const original = Response.redirect('https://lespot.example/next', 302);
    expect(() => original.headers.set('x-test', '1')).toThrow();
    const res = withHsts(original);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('https://lespot.example/next');
    expect(res.headers.get('strict-transport-security')).toBe(HSTS_VALUE);
  });

  it('ASSETS が immutable なヘッダーの応答を返しても、fetch の応答に HSTS が付く', async () => {
    env = {
      ...env,
      ASSETS: {
        fetch: async () => {
          const r = Response.redirect('https://lespot.example/', 307);
          return r;
        },
      },
    };
    const res = await worker.fetch(req('/some/path'), env);
    expect(res.status).toBe(307);
    expect(res.headers.get('strict-transport-security')).toBe(HSTS_VALUE);
  });

  it('ログイン未設定の /api/auth/* の 503、GET 以外の静的パス、管理 API の 405 にも付く', async () => {
    const responses = [
      await worker.fetch(req('/api/auth/get-session'), env),
      await worker.fetch(req('/some/path', { method: 'POST', body: 'x' }), env),
      await worker.fetch(req('/api/admin/spots', { method: 'DELETE' }), env),
      await worker.fetch(req('/api/spots', { method: 'POST' }), env),
    ];
    expect(responses.map((r) => r.status)).toEqual([503, 404, 405, 405]);
    for (const res of responses)
      expect(res.headers.get('strict-transport-security')).toBe(HSTS_VALUE);
  });

  it('Worker の中で例外が投げられても、記録して HSTS 付きの 500 を返す（IP は記録しない）', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    env = {
      ...env,
      ASSETS: {
        fetch: async () => {
          throw new Error('assets down');
        },
      },
    };
    const res = await worker.fetch(req('/some/path'), env);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: '処理できませんでした' });
    expect(res.headers.get('strict-transport-security')).toBe(HSTS_VALUE);
    expect(errorLog).toHaveBeenCalledTimes(1);
    expect(String(errorLog.mock.calls[0]?.[0])).toContain('assets down');
    errorLog.mockRestore();
  });

  it('既に HSTS がある応答でも値は1つ（重ならない）', () => {
    const res = withHsts(
      new Response('x', {
        headers: { 'strict-transport-security': 'max-age=1' },
      }),
    );
    expect(res.headers.get('strict-transport-security')).toBe(HSTS_VALUE);
  });
});

describe('http → https の転送', () => {
  it('エンコードされたパス・複数のクエリ・空のクエリを変えずに転送する', () => {
    for (const path of [
      '/api/reviews?spotId=a%20b&x=%E3%81%82',
      '/api/a%2Fb/c',
      '/path?',
      '/api/spots?a=1&a=2',
    ]) {
      const res = httpsRedirect(
        new Request(`http://lespot.zakkolab.com${path}`, {
          headers: { 'cf-connecting-ip': IP },
        }),
      );
      expect(res?.status).toBe(301);
      expect(res?.headers.get('location')).toBe(
        `https://lespot.zakkolab.com${path}`,
      );
    }
  });

  it('本番相当（公開の送信元・cf-connecting-ip なし）の http は転送する', () => {
    for (const headers of [
      {} as Record<string, string>,
      { 'cf-connecting-ip': '8.8.8.8' },
      { 'cf-connecting-ip': '100.64.0.1' }, // CGNAT はプライベート扱いにしない
      { 'cf-connecting-ip': '2a06:98c0:3600::103' }, // 別ゾーンの Worker から
      { 'cf-connecting-ip': '::ffff:8.8.8.8' },
      { 'cf-connecting-ip': '240.0.0.1' }, // Pseudo IPv4（Class E）
    ])
      expect(
        httpsRedirect(
          new Request('http://lespot.zakkolab.com/api/spots', { headers }),
        )?.status,
      ).toBe(301);
  });

  it('http の POST は 308 で転送し、回数制限・D1 に進まない（書き込みでも数えない）', async () => {
    const res = await worker.fetch(
      new Request('http://lespot.zakkolab.com/api/reviews', {
        method: 'POST',
        headers: { 'cf-connecting-ip': IP },
        body: '{}',
      }),
      env,
    );
    expect(res.status).toBe(308);
    expect(res.headers.get('location')).toBe(
      'https://lespot.zakkolab.com/api/reviews',
    );
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(write.keys).toHaveLength(0);
  });
});

describe('http → https：メソッドごとの状態（GET・HEAD は 301、それ以外は 308）', () => {
  it.each([
    ['GET', 301],
    ['HEAD', 301],
    ['POST', 308],
    ['PUT', 308],
    ['PATCH', 308],
    ['DELETE', 308],
    ['OPTIONS', 308],
  ] as const)('%s → %i（Location はパス・クエリを保つ）', (method, status) => {
    const res = httpsRedirect(
      new Request('http://lespot.zakkolab.com/api/admin/spots?a=1&b=%20', {
        method,
        headers: { 'cf-connecting-ip': IP },
      }),
    );
    expect(res?.status).toBe(status);
    expect(res?.headers.get('location')).toBe(
      'https://lespot.zakkolab.com/api/admin/spots?a=1&b=%20',
    );
  });
});

describe('IPv6 の /64 での数え方（キーの外から見た振る舞い）', () => {
  const keyOf = (ip: string) =>
    rateLimitKey(new Request(ORIGIN, { headers: { 'cf-connecting-ip': ip } }));

  it('同じ /64 は、書き方（大文字・先頭の0・:: の位置）やインターフェース部が違っても同じキー', async () => {
    const base = await keyOf('2001:db8:1:2::5');
    for (const ip of [
      '2001:DB8:0001:0002:aaaa:bbbb:cccc:dddd',
      '2001:db8:1:2:ffff::',
      '2001:0db8:0001:0002:0:0:0:1',
    ])
      expect(await keyOf(ip)).toBe(base);
  });

  it('/64 が違えば別のキー。IPv4 射影は同じ IPv4 と同じキー', async () => {
    expect(await keyOf('2001:db8:1:3::5')).not.toBe(
      await keyOf('2001:db8:1:2::5'),
    );
    expect(await keyOf('::ffff:198.51.100.9')).toBe(
      await keyOf('198.51.100.9'),
    );
    expect(await keyOf('198.51.100.9')).not.toBe(await keyOf('198.51.100.10'));
  });

  it('同じ /64 の別アドレスから送っても、合わせて上限で 429 になる', async () => {
    const limited = recorder(2);
    const sameKeyLimiter: RateLimiter = {
      limit: async ({ key }) => {
        limited.keys.push(key);
        return {
          success: limited.keys.filter((k) => k === key).length <= 2,
        };
      },
    };
    env = { ...env, WRITE_RATE_LIMITER: sameKeyLimiter };
    const statuses: number[] = [];
    for (const ip of [
      '2001:db8:9:9::1',
      '2001:db8:9:9::2',
      '2001:db8:9:9:ffff:ffff:ffff:ffff',
    ])
      statuses.push(
        (
          await worker.fetch(
            req('/api/reviews', {
              method: 'POST',
              body: '{}',
              headers: { 'cf-connecting-ip': ip },
            }),
            env,
          )
        ).status,
      );
    expect(statuses).toEqual([403, 403, 429]);
    // 別の /64 は別に数える
    const other = await worker.fetch(
      req('/api/reviews', {
        method: 'POST',
        body: '{}',
        headers: { 'cf-connecting-ip': '2001:db8:9:a::1' },
      }),
      env,
    );
    expect(other.status).toBe(403);
  });

  it('読めない値（壊れた IPv6・255 を超える射影）でも例外にならず 64桁の16進', async () => {
    for (const ip of [
      '1::2::3',
      '::ffff:999.1.1.1',
      'zz::1',
      '1:2:3:4:5:6:7:8:9',
    ])
      expect(await keyOf(ip)).toMatch(/^[0-9a-f]{64}$/);
  });
});
