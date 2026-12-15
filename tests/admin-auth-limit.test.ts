// @vitest-environment node
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runLiveChecks } from '../scripts/live-check';
import {
  ADMIN_AUTH_FAILURE_LIMIT,
  ADMIN_AUTH_LOCKED_MESSAGE,
  ADMIN_TOKEN_MIN_LENGTH,
  SHORT_ADMIN_TOKEN_WARNING,
  resetAdminTokenWarning,
} from '../worker/adminAuth';
import {
  adminAuthFailureKeyCount,
  clearAdminAuthFailures,
} from '../worker/adminAuthFailures';
import type { Env } from '../worker/d1';
import { HOUR_MS } from '../worker/http';
import { clearPublicSpotsCache, handleRequest } from '../worker/index';
import { clearLimits } from '../worker/limiter';
import type { GetUser } from '../worker/session';
import { createMigratedD1 } from './helpers/migratedD1';

// E2：管理キーの総当たり対策（値が違う Bearer の失敗を IP ごとに数えて 429）と、短い管理キーの警告。
// E1 の Rate Limiting バインディングは渡さない（この層だけを確かめる）。

const ORIGIN = 'https://lespot.example';
const TOKEN = 'test-admin-token';
const IP = '203.0.113.50';
const OTHER_IP = '198.51.100.20';
const ADMIN_PATHS = [
  '/api/admin/spots',
  '/api/admin/reviews',
  '/api/admin/submissions',
] as const;

let env: Env;
const getUser: GetUser = async () => null;

/** token が null なら LESPOT_ADMIN_TOKEN を設定しない */
function makeEnv(token: string | null = TOKEN): Env {
  return {
    DB: createMigratedD1(),
    ASSETS: { fetch: async () => new Response('Not Found', { status: 404 }) },
    ...(token === null ? {} : { LESPOT_ADMIN_TOKEN: token }),
  };
}

function send(
  path: string,
  authorization?: string,
  ip = IP,
  testEnv = env,
): Promise<Response> {
  const headers = new Headers({ 'cf-connecting-ip': ip });
  if (authorization !== undefined) headers.set('authorization', authorization);
  return handleRequest(
    new Request(`${ORIGIN}${path}`, { headers }),
    testEnv,
    getUser,
  );
}

const wrong = (i: number) => `Bearer wrong-token-${i}`;
const right = `Bearer ${TOKEN}`;

beforeEach(() => {
  clearPublicSpotsCache();
  clearLimits();
  clearAdminAuthFailures();
  resetAdminTokenWarning();
  env = makeEnv();
  // テストの管理キーは短いので警告が出る。出力を汚さないよう黙らせる（中身は 6 のテストで確かめる）
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

describe.each(ADMIN_PATHS)('E2 管理キーの失敗の制限（%s）', (path) => {
  it('1. 違う Bearer は10回とも 401、11回目は正しいキーでも 429（比較しない）。別の IP は 200', async () => {
    for (let i = 0; i < ADMIN_AUTH_FAILURE_LIMIT; i++) {
      const res = await send(path, wrong(i));
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: '認証が必要です' });
    }
    const locked = await send(path, right);
    expect(locked.status).toBe(429);
    expect(locked.headers.get('cache-control')).toBe('no-store');
    expect(locked.headers.get('content-type')).toContain('application/json');
    expect(await locked.json()).toEqual({ error: ADMIN_AUTH_LOCKED_MESSAGE });
    expect((await send(path, wrong(99))).status).toBe(429);
    expect((await send(path, right, OTHER_IP)).status).toBe(200);
  });

  it('2. Authorization が無い・Basic の要求は数えない（30回の後でも正しいキーで 200）', async () => {
    for (let i = 0; i < 15; i++) {
      expect((await send(path)).status).toBe(401);
      expect((await send(path, `Basic ${btoa(`admin:${TOKEN}`)}`)).status).toBe(
        401,
      );
    }
    expect((await send(path, right)).status).toBe(200);
    // ロックされた IP からでも、ヘッダーの無い要求は 401 のまま（check:live の点検を 429 にしない）
    for (let i = 0; i < ADMIN_AUTH_FAILURE_LIMIT; i++)
      await send(path, wrong(i));
    expect((await send(path)).status).toBe(401);
  });

  it('3. 失敗が9回あった後でも、正しいキーは 200（成功しても数は戻さない）', async () => {
    for (let i = 0; i < ADMIN_AUTH_FAILURE_LIMIT - 1; i++)
      expect((await send(path, wrong(i))).status).toBe(401);
    expect((await send(path, right)).status).toBe(200);
    expect((await send(path, wrong(100))).status).toBe(401);
    expect((await send(path, right)).status).toBe(429);
  });
});

describe('E2 窓と数え方', () => {
  it('4. 1時間が過ぎると、同じ IP から正しいキーで 200', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T00:00:00Z'));
    for (let i = 0; i < ADMIN_AUTH_FAILURE_LIMIT; i++)
      await send('/api/admin/spots', wrong(i));
    vi.setSystemTime(Date.now() + HOUR_MS - 1);
    expect((await send('/api/admin/spots', right)).status).toBe(429);
    vi.setSystemTime(Date.now() + 1);
    expect((await send('/api/admin/spots', right)).status).toBe(200);
  });

  it('4b. 1時間は最初の失敗から数える（先に成功した要求では始まらない）', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const start = new Date('2026-12-12T10:00:00Z').getTime();
    vi.setSystemTime(start);
    expect((await send('/api/admin/spots', right)).status).toBe(200);
    vi.setSystemTime(start + 55 * 60 * 1000);
    for (let i = 0; i < ADMIN_AUTH_FAILURE_LIMIT; i++)
      expect((await send('/api/admin/spots', wrong(i))).status).toBe(401);
    // 成功から1時間を過ぎても（11:01）、最初の失敗（10:55）から1時間たつまでは 429
    vi.setSystemTime(start + 61 * 60 * 1000);
    expect((await send('/api/admin/spots', right)).status).toBe(429);
    vi.setSystemTime(start + 115 * 60 * 1000);
    expect((await send('/api/admin/spots', right)).status).toBe(200);
  });

  it('5. 3つの管理 API の失敗は同じ IP の数としてまとめて数える', async () => {
    for (let i = 0; i < ADMIN_AUTH_FAILURE_LIMIT; i++)
      await send(ADMIN_PATHS[i % ADMIN_PATHS.length]!, wrong(i));
    for (const path of ADMIN_PATHS)
      expect((await send(path, right)).status).toBe(429);
  });

  it('5b. IPv6 は /64 で数える（E1 と同じキー）', async () => {
    for (let i = 0; i < ADMIN_AUTH_FAILURE_LIMIT; i++)
      await send('/api/admin/spots', wrong(i), `2001:db8:1:2::${i + 1}`);
    expect(
      (await send('/api/admin/spots', right, '2001:db8:1:2::ffff')).status,
    ).toBe(429);
    expect(
      (await send('/api/admin/spots', right, '2001:db8:1:3::1')).status,
    ).toBe(200);
  });

  it('5c. 管理キーが未設定なら数えない（401 のまま）', async () => {
    const unset = makeEnv(null);
    for (let i = 0; i < ADMIN_AUTH_FAILURE_LIMIT + 5; i++)
      expect((await send('/api/admin/spots', wrong(i), IP, unset)).status).toBe(
        401,
      );
    expect(adminAuthFailureKeyCount()).toBe(0);
  });

  it('5e. 同じ IP から違う Bearer を並列に50件送っても、比較まで進む（401）のは10件で、残りは 429', async () => {
    // 管理キーの比較（authorized）は、管理キーと送られた値の2つを SHA-256 にする。
    // 送信元のキー（rateLimitKey。'lespot-rl-v1:' で始まる）の SHA-256 は除いて数える
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    let comparisonDigests = 0;
    vi.spyOn(crypto.subtle, 'digest').mockImplementation((algorithm, data) => {
      const text = new TextDecoder().decode(data as Uint8Array);
      if (!text.startsWith('lespot-rl-v1:')) comparisonDigests += 1;
      return digest(algorithm, data);
    });
    const statuses = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        send('/api/admin/spots', wrong(i)).then((res) => res.status),
      ),
    );
    expect(comparisonDigests).toBe(2 * ADMIN_AUTH_FAILURE_LIMIT);
    expect(statuses.filter((s) => s === 401)).toHaveLength(
      ADMIN_AUTH_FAILURE_LIMIT,
    );
    expect(statuses.filter((s) => s === 429)).toHaveLength(
      50 - ADMIN_AUTH_FAILURE_LIMIT,
    );
    expect((await send('/api/admin/spots', right)).status).toBe(429);
  });

  it('5f. 正しいキーを並列に混ぜても、締め出し前なら 200 で、成功した分は数えない', async () => {
    const half = ADMIN_AUTH_FAILURE_LIMIT / 2;
    const results = await Promise.all(
      Array.from({ length: ADMIN_AUTH_FAILURE_LIMIT }, (_, i) =>
        send('/api/admin/spots', i % 2 === 0 ? wrong(i) : right).then(
          (res) => [i % 2 === 0, res.status] as const,
        ),
      ),
    );
    for (const [isWrong, status] of results)
      expect(status).toBe(isWrong ? 401 : 200);
    // 数は失敗の5回だけ。あと5回失敗できて、その後は 429
    for (let i = 0; i < half; i++)
      expect((await send('/api/admin/spots', wrong(100 + i))).status).toBe(401);
    expect((await send('/api/admin/spots', right)).status).toBe(429);
  });

  it('5d. worker/ で authorized( を呼ぶのは adminAuth.ts だけ（定義は http.ts）', () => {
    for (const file of ['index.ts', 'submissionApi.ts', 'userApi.ts']) {
      const source = readFileSync(`worker/${file}`, 'utf8');
      expect(source).not.toMatch(/authorized\(/);
      expect(source).toMatch(/adminAccess\(request, env\)/);
    }
  });
});

describe('E2 と npm run check:live', () => {
  it('8. 失敗で止められた IP から check:live を2回続けて実行しても、管理 API の「認証」は 401 で OK', async () => {
    for (let i = 0; i < ADMIN_AUTH_FAILURE_LIMIT; i++)
      await send('/api/admin/spots', wrong(i));
    expect((await send('/api/admin/spots', right)).status).toBe(429);
    // check:live の要求を、同じ IP からの要求として Worker に渡す（ほかの URL は 404）
    const liveFetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.origin !== ORIGIN) return new Response('', { status: 404 });
      const headers = new Headers({ 'cf-connecting-ip': IP });
      return handleRequest(new Request(url, { headers }), env, getUser);
    }) as typeof fetch;
    for (let run = 0; run < 2; run++) {
      const results = await runLiveChecks({
        baseUrl: ORIGIN,
        fetch: liveFetch,
      });
      const admin = results.filter(
        (r) => r.group === '認証' && r.name.includes('/api/admin/'),
      );
      expect(admin).toHaveLength(3);
      for (const result of admin) {
        expect(result.level).toBe('OK');
        expect(result.detail).toBe('401（拒否）');
      }
    }
  });
});

describe('E2 短い管理キーの警告', () => {
  const short = `Zq7-MARKER-${'k'.repeat(ADMIN_TOKEN_MIN_LENGTH - 12)}`;
  const long = `Zq7-MARKER-${'k'.repeat(ADMIN_TOKEN_MIN_LENGTH - 11)}`;

  it('6. 31文字なら2回呼んでも console.warn は1回。文にキーも長さも無い。拒否はしない', async () => {
    expect(short).toHaveLength(31);
    const warn = vi.mocked(console.warn);
    const shortEnv = makeEnv(short);
    expect(
      (await send('/api/admin/spots', `Bearer ${short}`, IP, shortEnv)).status,
    ).toBe(200);
    expect(
      (await send('/api/admin/reviews', wrong(1), IP, shortEnv)).status,
    ).toBe(401);
    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0]![0]);
    expect(warn.mock.calls[0]).toHaveLength(1);
    expect(message).toBe(SHORT_ADMIN_TOKEN_WARNING);
    expect(message).not.toContain(short);
    expect(message).not.toContain('MARKER');
    expect(message).not.toContain('kkk');
    expect(message).not.toMatch(/31/);
  });

  it('6b. 32文字なら警告しない', async () => {
    expect(long).toHaveLength(32);
    const longEnv = makeEnv(long);
    expect(
      (await send('/api/admin/spots', `Bearer ${long}`, IP, longEnv)).status,
    ).toBe(200);
    await send('/api/admin/spots', undefined, IP, longEnv);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('6c. 管理 API 以外では警告しない', async () => {
    await send('/api/spots');
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('6d. Bearer の無い要求（check:live など）では警告の確認をしない', async () => {
    const shortEnv = makeEnv(short);
    for (const path of ADMIN_PATHS)
      expect((await send(path, undefined, IP, shortEnv)).status).toBe(401);
    expect(console.warn).not.toHaveBeenCalled();
    await send('/api/admin/spots', wrong(1), IP, shortEnv);
    expect(console.warn).toHaveBeenCalledTimes(1);
  });
});
