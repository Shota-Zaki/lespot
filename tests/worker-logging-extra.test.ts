// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleRequest, clearPublicSpotsCache } from '../worker/index';
import type { D1Database, Env } from '../worker/d1';
import { logFailure } from '../worker/http';
import { clearLimits } from '../worker/limiter';
import { getSessionUser, type GetUser } from '../worker/session';
import { clearSubmissionsCache } from '../worker/submissions';
import { clearReviewsCache } from '../worker/userApi';
import { MAX_FAVORITE_CHANGES_PER_HOUR } from '../worker/userContent';
import { createMigratedD1 } from './helpers/migratedD1';

// Worker の失敗の記録（tests/worker-logging.test.ts）の境界：
// 切る長さのちょうどの所、Error でない値、Error の種類、記録しない応答（401・405・429）。

const ORIGIN = 'https://lespot.example';
const TOKEN = 'admin-key-MARKER-TOKEN';
const USER = 'user-MARKER-ID';
const BODY_MARK = 'MARKER-BODY';
const QUERY_MARK = 'MARKER-QUERY';
const COOKIE_MARK = 'MARKER-COOKIE';
const SECRETS = [TOKEN, USER, BODY_MARK, QUERY_MARK, COOKIE_MARK];
const PREFIX = '[api] GET /api/spots failed: ';

let env: Env;

const getUser: GetUser = async (request) => {
  const id = request.headers.get('x-test-user');
  return id ? { id, name: `${id}さん` } : null;
};

/** どの読み書きも、渡した値を投げる DB */
const throwingDb = (thrown: unknown): D1Database => {
  const fail = (): never => {
    throw thrown;
  };
  return { prepare: fail, batch: fail, exec: fail };
};

function call(
  path: string,
  options: {
    method?: string;
    user?: string;
    body?: unknown;
    admin?: string;
  } = {},
) {
  const headers = new Headers({
    'content-type': 'application/json',
    origin: ORIGIN,
    cookie: `session=${COOKIE_MARK}`,
  });
  if (options.user) headers.set('x-test-user', options.user);
  if (options.admin) headers.set('authorization', `Bearer ${options.admin}`);
  return handleRequest(
    new Request(`${ORIGIN}${path}`, {
      method: options.method ?? 'GET',
      headers,
      ...(options.body !== undefined
        ? { body: JSON.stringify(options.body) }
        : {}),
    }),
    env,
    getUser,
  );
}

function spyError() {
  return vi.spyOn(console, 'error').mockImplementation(() => {});
}

function logged(spy: ReturnType<typeof spyError>): string[] {
  return spy.mock.calls.map((args) => args.map(String).join(' '));
}

const spotsRequest = () =>
  new Request(`${ORIGIN}/api/spots?next=${QUERY_MARK}#${QUERY_MARK}`, {
    headers: {
      cookie: `session=${COOKIE_MARK}`,
      authorization: `Bearer ${TOKEN}`,
      'x-test-user': USER,
    },
  });

beforeEach(() => {
  clearPublicSpotsCache();
  clearReviewsCache();
  clearSubmissionsCache();
  clearLimits();
  env = {
    DB: createMigratedD1(),
    ASSETS: { fetch: async () => new Response('asset') },
    LESPOT_ADMIN_TOKEN: TOKEN,
  };
});

describe('logFailure message length', () => {
  it.each([
    { length: 0, kept: 0 },
    { length: 199, kept: 199 },
    { length: 200, kept: 200 },
    { length: 201, kept: 200 },
    { length: 100_000, kept: 200 },
  ])(
    'keeps $kept of a $length-character message',
    ({ length, kept }: { length: number; kept: number }) => {
      const spy = spyError();

      logFailure(spotsRequest(), new Error('m'.repeat(length)));

      expect(logged(spy)).toEqual([`${PREFIX}Error: ${'m'.repeat(kept)}`]);
    },
  );

  it('cuts a long thrown string the same way', () => {
    const spy = spyError();

    logFailure(spotsRequest(), `${'s'.repeat(200)}${BODY_MARK}`);

    expect(logged(spy)).toEqual([`${PREFIX}string: ${'s'.repeat(200)}`]);
  });
});

describe('logFailure with values that are not a plain Error', () => {
  it('logs the name of an Error subclass', () => {
    const spy = spyError();

    logFailure(spotsRequest(), new TypeError('bad type'));

    expect(logged(spy)).toEqual([`${PREFIX}TypeError: bad type`]);
  });

  it.each([
    { title: 'undefined', thrown: undefined, name: 'undefined' },
    { title: 'null', thrown: null, name: 'object' },
    { title: 'a number', thrown: 42, name: 'number' },
    {
      title: 'an object with request data',
      thrown: { message: BODY_MARK, token: TOKEN, user: USER },
      name: 'object',
    },
    {
      title: 'an array with request data',
      thrown: [BODY_MARK, TOKEN],
      name: 'object',
    },
  ])(
    'logs only the type for $title',
    ({ thrown, name }: { thrown: unknown; name: string }) => {
      const spy = spyError();

      expect(() => logFailure(spotsRequest(), thrown)).not.toThrow();

      expect(logged(spy)).toEqual([`${PREFIX}${name}: `]);
    },
  );

  it('passes one string to console.error, not the error object or its stack', () => {
    const spy = spyError();
    const error = Object.assign(new Error('with extras'), {
      cause: { body: BODY_MARK },
      token: TOKEN,
    });

    logFailure(spotsRequest(), error);

    expect(spy).toHaveBeenCalledTimes(1);
    const args = spy.mock.calls[0]!;
    expect(args).toHaveLength(1);
    expect(typeof args[0]).toBe('string');
    expect(args[0]).toBe(`${PREFIX}Error: with extras`);
    expect(args[0]).not.toContain(' at ');
    for (const secret of SECRETS) expect(args[0]).not.toContain(secret);
  });

  it('does not throw when the error cannot be read', () => {
    const spy = spyError();
    const hostile = new Error('x');
    Object.defineProperty(hostile, 'message', {
      get() {
        throw new Error('no message');
      },
    });
    const notText = new Error('x');
    Object.defineProperty(notText, 'message', { value: 12345 });

    expect(() => logFailure(spotsRequest(), hostile)).not.toThrow();
    expect(logged(spy)).toEqual([]);
    expect(() => logFailure(spotsRequest(), notText)).not.toThrow();
    // message が文字列でなくても、文字列にして記録する
    expect(logged(spy)).toEqual([`${PREFIX}Error: 12345`]);
  });
});

describe('a value that is not an Error thrown inside a handler', () => {
  it.each([
    {
      title: 'GET /api/spots',
      path: `/api/spots?next=${QUERY_MARK}`,
      logPath: '/api/spots',
      method: 'GET',
      options: {},
    },
    {
      title: 'PUT /api/favorites',
      path: `/api/favorites?next=${QUERY_MARK}`,
      logPath: '/api/favorites',
      method: 'PUT',
      options: { user: USER, body: { add: ['spot-a'] } },
    },
    {
      title: 'POST /api/submissions',
      path: `/api/submissions?next=${QUERY_MARK}`,
      logPath: '/api/submissions',
      method: 'POST',
      options: {
        user: USER,
        body: {
          name: BODY_MARK,
          category: 'rest',
          lat: 35.1731,
          lon: 136.9086,
          note: BODY_MARK,
        },
      },
    },
    {
      title: 'GET /api/admin/spots',
      path: `/api/admin/spots?next=${QUERY_MARK}`,
      logPath: '/api/admin/spots',
      method: 'GET',
      options: { admin: TOKEN },
    },
  ])(
    '$title answers 503 and logs the thrown string once',
    async ({ path, logPath, method, options }) => {
      env = { ...env, DB: throwingDb('db said no') };
      const spy = spyError();

      const res = await call(path, { ...options, method });

      expect(res.status).toBe(503);
      expect(logged(spy)).toEqual([
        `[api] ${method} ${logPath} failed: string: db said no`,
      ]);
    },
  );

  it('answers 503 and logs only the type when an object is thrown', async () => {
    env = { ...env, DB: throwingDb({ sql: BODY_MARK, user: USER }) };
    const spy = spyError();

    const res = await call(`/api/spots?next=${QUERY_MARK}`);

    expect(res.status).toBe(503);
    expect(logged(spy)).toEqual(['[api] GET /api/spots failed: object: ']);
  });
});

describe('responses that are not failures of the server', () => {
  it('does not log 401, 404 or 405', async () => {
    const spy = spyError();

    const responses = await Promise.all([
      call('/api/admin/spots'),
      call('/api/admin/spots', { admin: 'wrong-key' }),
      call('/api/favorites', { method: 'PUT', body: { add: ['spot-a'] } }),
      call('/api/spots', { method: 'POST', body: {} }),
      call('/api/no-such-thing'),
    ]);

    expect(responses.map((res) => res.status)).toEqual([
      401, 401, 401, 405, 404,
    ]);
    expect(spy).not.toHaveBeenCalled();
  });

  it('does not log when the hourly limit answers 429', async () => {
    const spy = spyError();
    const many = Array.from({ length: 150 }, (_, i) => `bulk-${i}`);
    const put = (body: unknown) =>
      call('/api/favorites', { method: 'PUT', user: USER, body });
    const now = new Date().toISOString();
    await env.DB.prepare(
      'INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt") VALUES (?, ?, ?, 1, ?, ?)',
    )
      .bind(USER, 'テスト', 'user@example.invalid', now, now)
      .run();
    for (let used = 0; used + 150 <= MAX_FAVORITE_CHANGES_PER_HOUR; used += 150)
      expect(
        (await put(used % 300 < 150 ? { add: many } : { remove: many })).status,
      ).toBe(200);

    expect((await put({ add: ['spot-a'] })).status).toBe(429);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('getSessionUser', () => {
  const authEnv = (DB: D1Database): Env => ({
    DB,
    ASSETS: { fetch: async () => new Response('asset') },
    BETTER_AUTH_SECRET: 'test-secret-0123456789abcdef0123456789',
    BETTER_AUTH_URL: ORIGIN,
    GOOGLE_CLIENT_ID: 'google-client',
    GOOGLE_CLIENT_SECRET: 'google-secret',
    LINE_CHANNEL_ID: 'line-channel',
    LINE_CHANNEL_SECRET: 'line-secret',
  });

  // 壊れた Cookie や期限切れは普段から起きる。DB が動いているなら失敗として記録しない
  it('does not log a session cookie that is not valid while the DB works', async () => {
    const spy = spyError();
    const request = new Request(`${ORIGIN}/api/favorites`, {
      headers: {
        cookie: `__Secure-better-auth.session_token=${COOKIE_MARK}.signature`,
      },
    });

    const user = await getSessionUser(request, authEnv(createMigratedD1()), {
      fresh: true,
    });

    expect(user).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it('does not log when login is not set up', async () => {
    const spy = spyError();

    const user = await getSessionUser(
      new Request(`${ORIGIN}/api/favorites`, {
        headers: { cookie: `session=${COOKIE_MARK}` },
      }),
      { DB: throwingDb(new Error('down')), ASSETS: env.ASSETS },
      { fresh: true },
    );

    expect(user).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });
});
