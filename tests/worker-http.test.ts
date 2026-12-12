// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleRequest, clearPublicSpotsCache } from '../worker/index';
import type { D1Database, Env } from '../worker/d1';
import { clearLimits } from '../worker/limiter';
import type { GetUser } from '../worker/session';
import { clearSubmissionsCache } from '../worker/submissions';
import { clearReviewsCache } from '../worker/userApi';
import { createMigratedD1 } from './helpers/migratedD1';

// Worker の共通の応答（ステータス・本文・ヘッダー）を固定する。
// 共通処理を worker/http.ts に集める前後で、同じ内容のまま通ること（応答を1バイトも変えない）。

const ORIGIN = 'https://lespot.example';
const TOKEN = 'test-admin-token';
const ID = '01234567-89ab-cdef-0123-456789abcdef';
const ADMIN_SPOTS_LIMIT = 2_000_000;
const USER_LIMIT = 20_000;
let env: Env;

/** テストでは x-test-user ヘッダーの利用者としてログイン中とみなす */
const getUser: GetUser = async (request) => {
  const id = request.headers.get('x-test-user');
  return id ? { id, name: `${id}さん`, createdAt: Date.UTC(2026, 0, 1) } : null;
};

interface Options {
  method?: string;
  user?: string;
  /** そのまま送る本文（JSON にしない） */
  body?: string;
  origin?: string | null;
  admin?: boolean;
  headers?: Record<string, string>;
}

function call(path: string, options: Options = {}): Promise<Response> {
  const headers = new Headers({
    'content-type': 'application/json',
    ...options.headers,
  });
  if (options.user) headers.set('x-test-user', options.user);
  if (options.origin !== null) headers.set('origin', options.origin ?? ORIGIN);
  if (options.admin) headers.set('authorization', `Bearer ${TOKEN}`);
  return handleRequest(
    new Request(`${ORIGIN}${path}`, {
      method: options.method ?? 'GET',
      headers,
      ...(options.body !== undefined ? { body: options.body } : {}),
    }),
    env,
    getUser,
  );
}

/** json() の応答：本文の文字列・ステータス・3つのヘッダーを確かめる */
async function expectJson(
  response: Response,
  status: number,
  body: string,
): Promise<void> {
  expect(await response.text()).toBe(body);
  expect(response.status).toBe(status);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('content-type')).toBe('application/json');
}

const TOO_LARGE = '{"error":"データが大きすぎます"}';
const KEY_REQUIRED = '{"error":"認証が必要です"}';
const BAD_ORIGIN = '{"error":"不正な送信元です"}';
const BAD_SPOTS_INPUT =
  '{"error":"入力内容が不正です。必須項目や日付を確認してください"}';
const BAD_INPUT = '{"error":"入力内容が不正です"}';
const NOT_ALLOWED = '{"error":"許可されていない操作です"}';
const NOT_FOUND = '{"error":"見つかりません"}';
const LOGIN_REQUIRED = '{"error":"ログインが必要です"}';

/** どの読み書きも例外になる DB */
const brokenDb = (): D1Database => {
  const fail = (): never => {
    throw new Error('D1_ERROR: db is down');
  };
  return { prepare: fail, batch: fail, exec: fail };
};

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

describe('public responses cached for 60 seconds', () => {
  it.each([
    ['/api/spots'],
    ['/api/reviews?spotId=spot-a'],
    ['/api/submissions'],
  ])('GET %s', async (path) => {
    const response = await call(path, { origin: null });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, max-age=60');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-type')).toBe('application/json');
    expect([...response.headers.keys()].sort()).toEqual([
      'cache-control',
      'content-type',
      'x-content-type-options',
    ]);
    expect(typeof (await response.json())).toBe('object');
  });

  it('answers the same body for the empty lists', async () => {
    expect(await (await call('/api/reviews?spotId=spot-a')).text()).toBe(
      '{"reviews":[]}',
    );
    expect(await (await call('/api/submissions')).text()).toBe(
      '{"submissions":[]}',
    );
  });
});

describe('413 for a body over the limit', () => {
  const big = (limit: number) => 'x'.repeat(limit + 1);

  it('PUT /api/admin/spots with a Content-Length over 2,000,000', async () => {
    await expectJson(
      await call('/api/admin/spots', {
        method: 'PUT',
        admin: true,
        body: '{}',
        headers: { 'content-length': String(ADMIN_SPOTS_LIMIT + 1) },
      }),
      413,
      TOO_LARGE,
    );
  });

  it('PUT /api/admin/spots with a body over 2,000,000 characters', async () => {
    await expectJson(
      await call('/api/admin/spots', {
        method: 'PUT',
        admin: true,
        body: big(ADMIN_SPOTS_LIMIT),
      }),
      413,
      TOO_LARGE,
    );
  });

  it.each([
    ['PUT', '/api/favorites', { user: 'u1' }],
    ['POST', '/api/reviews', { user: 'u1' }],
    ['PUT', `/api/admin/reviews/${ID}`, { admin: true }],
    ['POST', '/api/submissions', { user: 'u1' }],
    ['POST', `/api/admin/submissions/${ID}`, { admin: true }],
  ] as const)(
    '%s %s with a body over 20,000 characters',
    async (method, path, who) => {
      await expectJson(
        await call(path, { method, ...who, body: big(USER_LIMIT) }),
        413,
        TOO_LARGE,
      );
      await expectJson(
        await call(path, {
          method,
          ...who,
          body: '{}',
          headers: { 'content-length': String(USER_LIMIT + 1) },
        }),
        413,
        TOO_LARGE,
      );
    },
  );

  it.each([
    ['PUT', '/api/favorites', { user: 'u1' }],
    ['PUT', `/api/admin/reviews/${ID}`, { admin: true }],
    ['POST', `/api/admin/submissions/${ID}`, { admin: true }],
  ] as const)(
    '%s %s does not answer 413 for exactly 20,000 characters',
    async (method, path, who) => {
      await expectJson(
        await call(path, { method, ...who, body: 'x'.repeat(USER_LIMIT) }),
        400,
        BAD_INPUT,
      );
    },
  );
});

describe('401 without the admin key', () => {
  it.each([
    ['GET', '/api/admin/spots'],
    ['PUT', '/api/admin/spots'],
    ['GET', '/api/admin/reviews'],
    ['GET', '/api/admin/submissions'],
  ])('%s %s', async (method, path) => {
    await expectJson(await call(path, { method }), 401, KEY_REQUIRED);
  });

  it('answers 401 before looking at the origin or the size', async () => {
    await expectJson(
      await call('/api/admin/spots', {
        method: 'PUT',
        origin: 'https://evil.example',
        body: '{}',
        headers: { 'content-length': String(ADMIN_SPOTS_LIMIT + 1) },
      }),
      401,
      KEY_REQUIRED,
    );
  });
});

describe('PUT /api/admin/spots', () => {
  const put = (options: Options) =>
    call('/api/admin/spots', { method: 'PUT', admin: true, ...options });

  it('answers 403 without an Origin or from another origin', async () => {
    await expectJson(await put({ origin: null, body: '{}' }), 403, BAD_ORIGIN);
    await expectJson(
      await put({ origin: 'https://evil.example', body: '{}' }),
      403,
      BAD_ORIGIN,
    );
  });

  it('answers 403 before 413', async () => {
    await expectJson(
      await put({
        origin: null,
        body: '{}',
        headers: { 'content-length': String(ADMIN_SPOTS_LIMIT + 1) },
      }),
      403,
      BAD_ORIGIN,
    );
  });

  it.each([
    ['broken JSON', '{"revision":'],
    ['an empty body', ''],
    ['a revision that is not a number', '{"revision":"1","data":{}}'],
    ['a revision that is not an integer', '{"revision":1.5,"data":{}}'],
    ['no revision', '{"data":{}}'],
    ['null', 'null'],
    ['a number', '1'],
    ['a string', '"text"'],
    // readJson() の 'too_large' と同じ文字列の本文でも、大きすぎる扱い（413）にはしない
    ['the string "too_large"', '"too_large"'],
    ['data that does not match the schema', '{"revision":1,"data":{}}'],
  ])('answers 400 for %s', async (_name, body) => {
    // 空の DB に初期データを入れて revision を 1 にする
    await call('/api/spots');

    await expectJson(await put({ body }), 400, BAD_SPOTS_INPUT);
  });

  it('does not answer 413 for exactly 2,000,000 characters', async () => {
    const head = '{"revision":1,"data":"';
    const body = `${head}${'x'.repeat(ADMIN_SPOTS_LIMIT - head.length - 2)}"}`;
    expect(body).toHaveLength(ADMIN_SPOTS_LIMIT);
    await call('/api/spots');

    await expectJson(await put({ body }), 400, BAD_SPOTS_INPUT);
    await expectJson(
      await put({
        body,
        headers: { 'content-length': String(ADMIN_SPOTS_LIMIT) },
      }),
      400,
      BAD_SPOTS_INPUT,
    );
  });

  it('answers 409 for a stale revision and 503 when the DB fails', async () => {
    await call('/api/spots');
    await expectJson(
      await put({
        body: '{"revision":99,"data":{"schemaVersion":1,"spots":[]}}',
      }),
      409,
      '{"error":"更新競合です。再読込してください"}',
    );

    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    env = { ...env, DB: brokenDb() };
    await expectJson(
      await put({
        body: '{"revision":1,"data":{"schemaVersion":1,"spots":[]}}',
      }),
      503,
      '{"error":"保存できませんでした"}',
    );
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe('405 and 404', () => {
  it.each([
    ['POST', '/api/spots', {}],
    ['DELETE', '/api/admin/spots', {}],
    ['POST', '/api/favorites', { user: 'u1' }],
    ['PUT', '/api/reviews', { user: 'u1' }],
    ['POST', '/api/reviews/mine', { user: 'u1' }],
    ['GET', `/api/reviews/${ID}`, {}],
    ['GET', '/api/account', {}],
    ['POST', '/api/admin/reviews', { admin: true }],
    ['GET', `/api/admin/reviews/${ID}`, { admin: true }],
    ['PUT', '/api/submissions', { user: 'u1' }],
    ['POST', '/api/submissions/pending', { user: 'u1' }],
    ['POST', '/api/admin/submissions', { admin: true }],
    ['GET', `/api/admin/submissions/${ID}`, { admin: true }],
  ] as const)('%s %s is 405', async (method, path, who) => {
    await expectJson(await call(path, { method, ...who }), 405, NOT_ALLOWED);
  });

  it.each([
    ['GET', '/api/no-such-thing', {}],
    ['GET', '/api/reviewsX', {}],
    ['GET', '/api/reviews/', {}],
    ['DELETE', '/api/reviews/not-a-uuid', { user: 'u1' }],
    ['DELETE', `/api/reviews/${ID.toUpperCase()}`, { user: 'u1' }],
    ['DELETE', `/api/reviews/${ID}0`, { user: 'u1' }],
    ['POST', `/api/reviews/${ID}/report/more`, { user: 'u1' }],
    ['POST', `/api/reviews/${ID}/other`, { user: 'u1' }],
    ['DELETE', `/api/reviews/${ID}`, { user: 'u1' }],
    ['PUT', '/api/admin/reviews/not-a-uuid', { admin: true }],
    ['GET', '/api/submissionsX', {}],
    ['GET', '/api/submissions/', {}],
    ['DELETE', '/api/submissions/not-a-uuid', { user: 'u1' }],
    ['DELETE', `/api/submissions/${ID.toUpperCase()}`, { user: 'u1' }],
    ['POST', `/api/submissions/${ID}/confirm/more`, { user: 'u1' }],
    ['POST', `/api/submissions/${ID}/other`, { user: 'u1' }],
    ['POST', '/api/admin/submissions/not-a-uuid', { admin: true }],
    ['GET', '/api/admin/submissionsX', { admin: true }],
  ] as const)('%s %s is 404', async (method, path, who) => {
    await expectJson(await call(path, { method, ...who }), 404, NOT_FOUND);
  });
});

describe('login, origin and the last catch of the user APIs', () => {
  it.each([
    ['GET', '/api/favorites'],
    ['GET', '/api/reviews/mine'],
    ['GET', '/api/submissions/pending'],
    ['PUT', '/api/favorites'],
    ['POST', '/api/reviews'],
    ['POST', '/api/submissions'],
    ['DELETE', '/api/account'],
  ])('%s %s is 401 without login', async (method, path) => {
    await expectJson(await call(path, { method }), 401, LOGIN_REQUIRED);
  });

  it.each([
    ['PUT', '/api/favorites', { user: 'u1' }],
    ['POST', '/api/reviews', { user: 'u1' }],
    ['DELETE', `/api/reviews/${ID}`, { user: 'u1' }],
    ['POST', `/api/reviews/${ID}/report`, { user: 'u1' }],
    ['DELETE', '/api/account', { user: 'u1' }],
    ['PUT', `/api/admin/reviews/${ID}`, { admin: true }],
    ['DELETE', `/api/admin/reviews/${ID}`, { admin: true }],
    ['POST', '/api/submissions', { user: 'u1' }],
    ['DELETE', `/api/submissions/${ID}`, { user: 'u1' }],
    ['POST', `/api/submissions/${ID}/confirm`, { user: 'u1' }],
    ['POST', `/api/admin/submissions/${ID}`, { admin: true }],
  ] as const)('%s %s is 403 from another origin', async (method, path, who) => {
    await expectJson(
      await call(path, { method, ...who, origin: 'https://evil.example' }),
      403,
      BAD_ORIGIN,
    );
    await expectJson(
      await call(path, { method, ...who, origin: null }),
      403,
      BAD_ORIGIN,
    );
  });

  it.each([
    ['PUT', '/api/favorites', { user: 'u1' }, '{"add":'],
    ['PUT', '/api/favorites', { user: 'u1' }, '{"add":"x"}'],
    ['POST', '/api/reviews', { user: 'u1' }, ''],
    ['POST', '/api/reviews', { user: 'u1' }, '{"spotId":"spot-a"}'],
    ['PUT', `/api/admin/reviews/${ID}`, { admin: true }, '{"status":"x"}'],
    ['POST', '/api/submissions', { user: 'u1' }, '{'],
    ['POST', '/api/submissions', { user: 'u1' }, '{"name":""}'],
    ['POST', `/api/admin/submissions/${ID}`, { admin: true }, '{"action":1}'],
  ] as const)('%s %s is 400 for %o %s', async (method, path, who, body) => {
    await expectJson(
      await call(path, { method, ...who, body }),
      400,
      BAD_INPUT,
    );
  });

  it('GET /api/reviews without a valid spotId is 400', async () => {
    await expectJson(await call('/api/reviews'), 400, BAD_INPUT);
    await expectJson(
      await call('/api/reviews?spotId=Bad%20Id'),
      400,
      BAD_INPUT,
    );
  });

  it.each([
    ['GET', '/api/reviews?spotId=spot-a', {}, '処理できませんでした'],
    ['GET', '/api/favorites', { user: 'u1' }, '処理できませんでした'],
    ['GET', '/api/admin/reviews', { admin: true }, '処理できませんでした'],
    ['GET', '/api/submissions', {}, '処理できませんでした'],
    ['GET', '/api/admin/submissions', { admin: true }, '処理できませんでした'],
    ['GET', '/api/spots', {}, 'スポットを取得できませんでした'],
    ['GET', '/api/admin/spots', { admin: true }, 'DB読み込みに失敗しました'],
  ] as const)(
    '%s %s is 503 when the DB fails',
    async (method, path, who, message) => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      env = { ...env, DB: brokenDb() };

      await expectJson(
        await call(path, { method, ...who }),
        503,
        JSON.stringify({ error: message }),
      );
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockRestore();
    },
  );
});
