// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import { handleRequest, clearPublicSpotsCache } from '../worker/index';
import type { D1Database, Env } from '../worker/d1';
import { clearLimits } from '../worker/limiter';
import type { GetUser } from '../worker/session';
import {
  MAX_PENDING_PER_USER,
  MAX_PENDING_READS_PER_HOUR,
  MAX_SUBMISSION_DELETES_PER_HOUR,
  MAX_SUBMISSIONS_PER_HOUR,
  MAX_SUBMISSION_VOTES_PER_HOUR,
  clearSubmissionsCache,
} from '../worker/submissions';
import { clearReviewsCache } from '../worker/userApi';
import {
  MAX_REPORTS_PER_HOUR,
  MAX_REVIEW_POSTS_PER_HOUR,
} from '../worker/userContent';
import { createMigratedD1 } from './helpers/migratedD1';

// Worker の共通の応答（tests/worker-http.test.ts）が見ていない組み合わせ：
// 確認の順番（管理キー・メソッド・送信元・ログイン・大きさ・入力）、回数制限 429、上限 409、
// DB を引いたあとの 404、書き込みの途中の 503、最後の catch の文言の取り違え、応答のヘッダーの全部。
// 共通処理を worker/http.ts に集める前のコード（301f9a9）でも、同じ内容のまま通る。

const ORIGIN = 'https://lespot.example';
const EVIL = 'https://evil.example';
const TOKEN = 'test-admin-token';
const ID = '01234567-89ab-cdef-0123-456789abcdef';
const USER_LIMIT = 20_000;
const ADMIN_SPOTS_LIMIT = 2_000_000;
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
  /** true なら正しい管理キー、文字列ならそのキー */
  admin?: boolean | string;
  headers?: Record<string, string>;
}

function call(path: string, options: Options = {}): Promise<Response> {
  const headers = new Headers({
    'content-type': 'application/json',
    ...options.headers,
  });
  if (options.user) headers.set('x-test-user', options.user);
  if (options.origin !== null) headers.set('origin', options.origin ?? ORIGIN);
  if (options.admin)
    headers.set(
      'authorization',
      `Bearer ${options.admin === true ? TOKEN : options.admin}`,
    );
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

/** json() の応答：本文の文字列・ステータス・ヘッダーの全部（3つだけ）を確かめる */
async function expectJson(
  response: Response,
  status: number,
  body: string,
): Promise<void> {
  expect(await response.text()).toBe(body);
  expect(response.status).toBe(status);
  expect(
    [...response.headers.entries()].sort(([a], [b]) => a.localeCompare(b)),
  ).toEqual([
    ['cache-control', 'no-store'],
    ['content-type', 'application/json'],
    ['x-content-type-options', 'nosniff'],
  ]);
}

const error = (message: string): string => JSON.stringify({ error: message });
const TOO_LARGE = error('データが大きすぎます');
const KEY_REQUIRED = error('認証が必要です');
const LOGIN_REQUIRED = error('ログインが必要です');
const BAD_ORIGIN = error('不正な送信元です');
const BAD_INPUT = error('入力内容が不正です');
const BAD_SPOTS_INPUT = error(
  '入力内容が不正です。必須項目や日付を確認してください',
);
const NOT_ALLOWED = error('許可されていない操作です');
const NOT_FOUND = error('見つかりません');
const FAILED = error('処理できませんでした');
const SAVE_FAILED = error('保存できませんでした');
const SPOTS_FAILED = error('スポットを取得できませんでした');
const ADMIN_READ_FAILED = error('DB読み込みに失敗しました');

const big = (limit: number): string => 'x'.repeat(limit + 1);
const over = (limit: number): Record<string, string> => ({
  'content-length': String(limit + 1),
});

/** どの読み書きも、渡した値を投げる DB */
const throwingDb = (thrown: unknown): D1Database => {
  const fail = (): never => {
    throw thrown;
  };
  return { prepare: fail, batch: fail, exec: fail };
};

const SUBMISSION = JSON.stringify({
  name: '久屋大通公園のベンチ',
  category: 'rest',
  lat: 35.1731,
  lon: 136.9086,
  note: 'テレビ塔の南側',
});
const REVIEW = '{"spotId":"spot-a","body":"すわれた"}';
const SPOTS = '{"revision":1,"data":{"schemaVersion":1,"spots":[]}}';

async function addUser(id: string): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt") VALUES (?, ?, ?, 1, ?, ?)',
  )
    .bind(id, `${id}さん`, `${id}@example.invalid`, now, now)
    .run();
}

beforeEach(async () => {
  clearPublicSpotsCache();
  clearReviewsCache();
  clearSubmissionsCache();
  clearLimits();
  env = {
    DB: createMigratedD1(),
    ASSETS: { fetch: async () => new Response('asset') },
    LESPOT_ADMIN_TOKEN: TOKEN,
  };
  for (const id of ['u1', 'u2']) await addUser(id);
});

/** 書き込みにログインが要る経路（writer を通る） */
const WRITES = [
  ['PUT', '/api/favorites'],
  ['POST', '/api/reviews'],
  ['DELETE', `/api/reviews/${ID}`],
  ['POST', `/api/reviews/${ID}/report`],
  ['DELETE', '/api/account'],
  ['POST', '/api/submissions'],
  ['DELETE', `/api/submissions/${ID}`],
  ['POST', `/api/submissions/${ID}/confirm`],
  ['POST', `/api/submissions/${ID}/report`],
] as const;

/** 本文を読む、ログインが要る経路 */
const BODY_WRITES = [
  ['PUT', '/api/favorites'],
  ['POST', '/api/reviews'],
  ['POST', '/api/submissions'],
] as const;

/** 管理キーが要り、本文を読む経路 */
const ADMIN_BODY_WRITES = [
  ['PUT', `/api/admin/reviews/${ID}`],
  ['POST', `/api/admin/submissions/${ID}`],
] as const;

describe('order of the checks for writes that need login', () => {
  it.each(WRITES)(
    '%s %s looks at the origin before the login',
    async (method, path) => {
      // 送信元が違い、ログインもしていないときは 403（401 ではない）
      await expectJson(
        await call(path, { method, origin: EVIL }),
        403,
        BAD_ORIGIN,
      );
      await expectJson(
        await call(path, { method, origin: null }),
        403,
        BAD_ORIGIN,
      );
      await expectJson(await call(path, { method }), 401, LOGIN_REQUIRED);
    },
  );

  it.each(BODY_WRITES)(
    '%s %s looks at the origin and the login before the size and the body',
    async (method, path) => {
      const large = { body: '{', headers: over(USER_LIMIT) };
      await expectJson(
        await call(path, { method, origin: EVIL, user: 'u1', ...large }),
        403,
        BAD_ORIGIN,
      );
      await expectJson(
        await call(path, { method, ...large }),
        401,
        LOGIN_REQUIRED,
      );
      await expectJson(
        await call(path, { method, body: big(USER_LIMIT) }),
        401,
        LOGIN_REQUIRED,
      );
      // 大きさは JSON として読む前に見る
      await expectJson(
        await call(path, { method, user: 'u1', ...large }),
        413,
        TOO_LARGE,
      );
      await expectJson(
        await call(path, { method, user: 'u1', body: '{' }),
        400,
        BAD_INPUT,
      );
    },
  );

  it.each([
    ['PATCH', '/api/favorites'],
    ['DELETE', '/api/favorites'],
    ['HEAD', '/api/favorites'],
    ['PATCH', '/api/reviews'],
    ['PUT', `/api/reviews/${ID}`],
    ['GET', `/api/reviews/${ID}/report`],
    ['POST', '/api/account'],
    ['PUT', '/api/account'],
    ['PATCH', '/api/submissions'],
    ['PUT', `/api/submissions/${ID}`],
    ['GET', `/api/submissions/${ID}/confirm`],
    ['DELETE', `/api/submissions/${ID}/report`],
    ['DELETE', '/api/reviews/mine'],
    ['DELETE', '/api/submissions/pending'],
  ])('%s %s is 405 before the origin and the login', async (method, path) => {
    await expectJson(
      await call(path, { method, origin: EVIL }),
      405,
      NOT_ALLOWED,
    );
  });

  it.each([
    ['DELETE', '/api/reviews/not-a-uuid'],
    ['POST', `/api/reviews/${ID}/other`],
    ['DELETE', '/api/submissions/not-a-uuid'],
    ['POST', `/api/submissions/${ID}/other`],
    ['POST', `/api/submissions/${ID}/confirm/more`],
  ])('%s %s is 404 before the origin and the login', async (method, path) => {
    await expectJson(
      await call(path, { method, origin: EVIL }),
      404,
      NOT_FOUND,
    );
  });
});

describe('order of the checks for the admin APIs', () => {
  it.each([
    ['GET', '/api/admin/reviews'],
    ['POST', '/api/admin/reviews'],
    ['GET', '/api/admin/reviews/not-a-uuid'],
    ['GET', `/api/admin/reviews/${ID}`],
    ['PUT', `/api/admin/reviews/${ID}`],
    ['DELETE', `/api/admin/reviews/${ID}`],
    ['GET', '/api/admin/submissions'],
    ['PUT', '/api/admin/submissions'],
    ['GET', '/api/admin/submissions/not-a-uuid'],
    ['GET', `/api/admin/submissions/${ID}`],
    ['POST', `/api/admin/submissions/${ID}`],
    ['GET', '/api/admin/spots'],
    ['PUT', '/api/admin/spots'],
  ])(
    '%s %s is 401 without the right key, whatever else is wrong',
    async (method, path) => {
      const body = method === 'GET' ? {} : { body: big(USER_LIMIT) };
      await expectJson(
        await call(path, { method, origin: EVIL, ...body }),
        401,
        KEY_REQUIRED,
      );
      await expectJson(
        await call(path, { method, admin: 'wrong-key', ...body }),
        401,
        KEY_REQUIRED,
      );
      // ログイン中の利用者でも、管理キーが無ければ 401（「ログインが必要です」ではない）
      await expectJson(
        await call(path, { method, user: 'u1', ...body }),
        401,
        KEY_REQUIRED,
      );
    },
  );

  it('answers 401 when the admin key is not set on the Worker', async () => {
    env = { DB: env.DB, ASSETS: env.ASSETS };
    for (const path of [
      '/api/admin/spots',
      '/api/admin/reviews',
      '/api/admin/submissions',
    ])
      await expectJson(await call(path, { admin: true }), 401, KEY_REQUIRED);
  });

  it('DELETE and other methods on /api/admin/spots are 405 without looking at the key', async () => {
    await expectJson(
      await call('/api/admin/spots', { method: 'DELETE' }),
      405,
      NOT_ALLOWED,
    );
    await expectJson(
      await call('/api/admin/spots', { method: 'POST', admin: true }),
      405,
      NOT_ALLOWED,
    );
  });

  it.each(ADMIN_BODY_WRITES)(
    '%s %s answers 404, 405, 403, 413 and 400 in this order',
    async (method, path) => {
      const admin = true;
      const base = path.slice(0, path.lastIndexOf('/'));
      // ID の形（404）はメソッド（405）より先
      await expectJson(
        await call(`${base}/not-a-uuid`, { method: 'PATCH', admin }),
        404,
        NOT_FOUND,
      );
      // メソッド（405）は送信元（403）より先
      await expectJson(
        await call(path, { method: 'PATCH', admin, origin: EVIL }),
        405,
        NOT_ALLOWED,
      );
      // 送信元（403）は大きさ（413）より先
      await expectJson(
        await call(path, {
          method,
          admin,
          origin: EVIL,
          body: '{',
          headers: over(USER_LIMIT),
        }),
        403,
        BAD_ORIGIN,
      );
      await expectJson(
        await call(path, { method, admin, origin: null, body: '{}' }),
        403,
        BAD_ORIGIN,
      );
      // 大きさ（413）は入力（400）より先
      await expectJson(
        await call(path, {
          method,
          admin,
          body: '{',
          headers: over(USER_LIMIT),
        }),
        413,
        TOO_LARGE,
      );
      await expectJson(
        await call(path, { method, admin, body: '{' }),
        400,
        BAD_INPUT,
      );
      await expectJson(
        await call(path, { method, admin, body: '{}' }),
        400,
        BAD_INPUT,
      );
    },
  );

  it('DELETE /api/admin/reviews/<id> is 403 from another origin and does not read the body', async () => {
    const path = `/api/admin/reviews/${ID}`;
    await expectJson(
      await call(path, { method: 'DELETE', admin: true, origin: EVIL }),
      403,
      BAD_ORIGIN,
    );
    // 本文が大きくても、読まないので 413 にならない（無い口コミなので 404）
    await expectJson(
      await call(path, {
        method: 'DELETE',
        admin: true,
        body: big(USER_LIMIT),
      }),
      404,
      NOT_FOUND,
    );
  });

  it('PUT /api/admin/spots answers 401, 403, 413, 400 and 409 in this order', async () => {
    const put = (options: Options) =>
      call('/api/admin/spots', { method: 'PUT', ...options });
    // 空の DB に初期データを入れて revision を 1 にする
    await call('/api/spots');
    const everythingWrong = {
      origin: EVIL,
      body: '{',
      headers: over(ADMIN_SPOTS_LIMIT),
    };

    await expectJson(await put(everythingWrong), 401, KEY_REQUIRED);
    await expectJson(
      await put({ ...everythingWrong, admin: true }),
      403,
      BAD_ORIGIN,
    );
    await expectJson(
      await put({ ...everythingWrong, admin: true, origin: ORIGIN }),
      413,
      TOO_LARGE,
    );
    await expectJson(
      await put({ admin: true, body: '{' }),
      400,
      BAD_SPOTS_INPUT,
    );
    // revision の形（400）は、DB の revision との比較（409）より先
    await expectJson(
      await put({ admin: true, body: '{"revision":"99","data":{}}' }),
      400,
      BAD_SPOTS_INPUT,
    );
    // 古い revision（409）は、data の検証（400）より先
    await expectJson(
      await put({ admin: true, body: '{"revision":99,"data":{}}' }),
      409,
      error('更新競合です。再読込してください'),
    );
  });

  it.each([
    ['not a number', 'abc', 400],
    ['negative', '-1', 400],
    ['empty', '', 400],
    ['exactly the limit', String(ADMIN_SPOTS_LIMIT), 400],
    ['one over the limit', String(ADMIN_SPOTS_LIMIT + 1), 413],
    ['an exponent over the limit', '1e9', 413],
  ])(
    'PUT /api/admin/spots with a Content-Length that is %s',
    async (_label, contentLength, status) => {
      await expectJson(
        await call('/api/admin/spots', {
          method: 'PUT',
          admin: true,
          body: '{',
          headers: { 'content-length': contentLength },
        }),
        status,
        status === 413 ? TOO_LARGE : BAD_SPOTS_INPUT,
      );
    },
  );

  it('PUT /api/admin/spots saves and answers the stored data with the next revision', async () => {
    await call('/api/spots');

    const response = await call('/api/admin/spots', {
      method: 'PUT',
      admin: true,
      body: SPOTS,
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(await response.json()).toMatchObject({
      revision: 2,
      data: { schemaVersion: 1, spots: [] },
    });
  });
});

describe('the last catch', () => {
  const zodError = (): ZodError => new ZodError([]);

  it.each([
    ['PUT', '/api/favorites', { user: 'u1' }, '{"add":["spot-a"]}'],
    ['POST', '/api/reviews', { user: 'u1' }, REVIEW],
    ['DELETE', `/api/reviews/${ID}`, { user: 'u1' }, undefined],
    ['POST', `/api/reviews/${ID}/report`, { user: 'u1' }, undefined],
    ['GET', '/api/reviews/mine', { user: 'u1' }, undefined],
    ['DELETE', '/api/account', { user: 'u1' }, undefined],
    ['PUT', `/api/admin/reviews/${ID}`, { admin: true }, '{"status":"hidden"}'],
    ['DELETE', `/api/admin/reviews/${ID}`, { admin: true }, undefined],
    ['POST', '/api/submissions', { user: 'u1' }, SUBMISSION],
    ['GET', '/api/submissions/pending', { user: 'u1' }, undefined],
    ['DELETE', `/api/submissions/${ID}`, { user: 'u1' }, undefined],
    ['POST', `/api/submissions/${ID}/confirm`, { user: 'u1' }, undefined],
    ['POST', `/api/submissions/${ID}/report`, { user: 'u1' }, undefined],
    [
      'POST',
      `/api/admin/submissions/${ID}`,
      { admin: true },
      '{"action":"publish"}',
    ],
  ] as const)(
    '%s %s is 503 with the common message when the DB fails, and 400 when the DB throws a ZodError or a SyntaxError',
    async (method, path, who, body) => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const send = () =>
        call(path, { method, ...who, ...(body ? { body } : {}) });

      env = { ...env, DB: throwingDb(new Error('D1_ERROR: db is down')) };
      await expectJson(await send(), 503, FAILED);
      expect(spy).toHaveBeenCalledTimes(1);

      // 入力の誤りとして扱う種類の例外は、記録せずに 400
      clearLimits();
      env = { ...env, DB: throwingDb(zodError()) };
      await expectJson(await send(), 400, BAD_INPUT);
      clearLimits();
      env = { ...env, DB: throwingDb(new SyntaxError('bad')) };
      await expectJson(await send(), 400, BAD_INPUT);
      expect(spy).toHaveBeenCalledTimes(1);

      // Error でない値や、ほかの種類の Error は 503
      clearLimits();
      env = { ...env, DB: throwingDb('plain text') };
      await expectJson(await send(), 503, FAILED);
      clearLimits();
      env = { ...env, DB: throwingDb(new TypeError('bad')) };
      await expectJson(await send(), 503, FAILED);
      expect(spy).toHaveBeenCalledTimes(3);
      spy.mockRestore();
    },
  );

  it('PUT /api/admin/spots keeps its own two messages', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const put = () =>
      call('/api/admin/spots', { method: 'PUT', admin: true, body: SPOTS });

    env = { ...env, DB: throwingDb(new Error('D1_ERROR: db is down')) };
    await expectJson(await put(), 503, SAVE_FAILED);
    env = { ...env, DB: throwingDb('plain text') };
    await expectJson(await put(), 503, SAVE_FAILED);
    expect(spy).toHaveBeenCalledTimes(2);

    env = { ...env, DB: throwingDb(zodError()) };
    await expectJson(await put(), 400, BAD_SPOTS_INPUT);
    env = { ...env, DB: throwingDb(new SyntaxError('bad')) };
    await expectJson(await put(), 400, BAD_SPOTS_INPUT);
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });

  it.each([
    ['GET /api/spots', '/api/spots', {}, SPOTS_FAILED],
    [
      'GET /api/admin/spots',
      '/api/admin/spots',
      { admin: true },
      ADMIN_READ_FAILED,
    ],
  ] as const)(
    '%s is 503 (not 400) even when reading throws a ZodError or a SyntaxError',
    async (_label, path, who, message) => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

      for (const thrown of [
        zodError(),
        new SyntaxError('bad'),
        new Error('down'),
        'plain text',
      ]) {
        clearPublicSpotsCache();
        env = { ...env, DB: throwingDb(thrown) };
        await expectJson(await call(path, who), 503, message);
      }
      expect(spy).toHaveBeenCalledTimes(4);
      spy.mockRestore();
    },
  );

  it('logs the failure of a user API once, with the method and the path only', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    env = { ...env, DB: throwingDb(new Error('D1_ERROR: db is down')) };

    await call(`/api/submissions/${ID}/confirm?next=1`, {
      method: 'POST',
      user: 'u1',
    });
    await call('/api/admin/spots', { method: 'PUT', admin: true, body: SPOTS });

    expect(spy.mock.calls.map((args) => args.map(String).join(' '))).toEqual([
      '[api] POST /api/submissions/:id/confirm failed: Error: D1_ERROR: db is down',
      '[api] PUT /api/admin/spots failed: Error: D1_ERROR: db is down',
    ]);
    spy.mockRestore();
  });
});

describe('429 when the hourly limit is used up', () => {
  /** 同じ要求を limit 回（どれも 429 でない）送ったあと、もう1回送った応答を返す */
  async function afterLimit(
    limit: number,
    send: (index: number) => Promise<Response>,
  ): Promise<Response> {
    for (let index = 0; index < limit; index++)
      expect((await send(index)).status).not.toBe(429);
    return send(limit);
  }

  it('PUT /api/favorites', async () => {
    // 1回の要求で、足す・外すの件数だけ数える（上限は1時間に600件）
    const ids = (from: number) =>
      JSON.stringify({
        add: [],
        remove: Array.from({ length: 200 }, (_, n) => `spot-${from + n}`),
      });
    const response = await afterLimit(3, (index) =>
      call('/api/favorites', {
        method: 'PUT',
        user: 'u1',
        body: ids(index * 200),
      }),
    );

    await expectJson(
      response,
      429,
      error('保存の操作が多すぎます。時間をおいてください'),
    );
  });

  it('POST /api/reviews by the number of tries', async () => {
    const response = await afterLimit(MAX_REVIEW_POSTS_PER_HOUR, () =>
      call('/api/reviews', { method: 'POST', user: 'u1', body: REVIEW }),
    );

    await expectJson(
      response,
      429,
      error('短い時間に多くの口コミが投稿されました。時間をおいてください'),
    );
    // 入力が不正なら、回数に関係なく 400
    await expectJson(
      await call('/api/reviews', { method: 'POST', user: 'u1', body: '{}' }),
      400,
      BAD_INPUT,
    );
  });

  it('POST /api/reviews/<id>/report', async () => {
    const response = await afterLimit(MAX_REPORTS_PER_HOUR, () =>
      call(`/api/reviews/${ID}/report`, { method: 'POST', user: 'u1' }),
    );

    await expectJson(
      response,
      429,
      error('通報の操作が多すぎます。時間をおいてください'),
    );
  });

  it('POST /api/submissions after 5 posts in an hour', async () => {
    // 1時間に投稿できるのは MAX_SUBMISSIONS_PER_HOUR 件まで
    const response = await afterLimit(MAX_SUBMISSIONS_PER_HOUR, () =>
      call('/api/submissions', {
        method: 'POST',
        user: 'u1',
        body: SUBMISSION,
      }),
    );

    await expectJson(
      response,
      429,
      error('短い時間に多くのスポットが投稿されました。時間をおいてください'),
    );
  });

  it('GET /api/submissions/pending', async () => {
    const response = await afterLimit(MAX_PENDING_READS_PER_HOUR, () =>
      call('/api/submissions/pending', { user: 'u1' }),
    );

    await expectJson(
      response,
      429,
      error('読み込みの操作が多すぎます。時間をおいてください'),
    );
  });

  it('DELETE /api/submissions/<id>', async () => {
    const response = await afterLimit(MAX_SUBMISSION_DELETES_PER_HOUR, () =>
      call(`/api/submissions/${ID}`, { method: 'DELETE', user: 'u1' }),
    );

    await expectJson(
      response,
      429,
      error('取り消しの操作が多すぎます。時間をおいてください'),
    );
  });

  it.each(['confirm', 'report'])(
    'POST /api/submissions/<id>/%s',
    async (action) => {
      const response = await afterLimit(MAX_SUBMISSION_VOTES_PER_HOUR, () =>
        call(`/api/submissions/${ID}/${action}`, {
          method: 'POST',
          user: 'u1',
        }),
      );

      await expectJson(
        response,
        429,
        error('確認・報告の操作が多すぎます。時間をおいてください'),
      );
    },
  );
});

describe('409, 403 for an own submission, and 404 after looking in the DB', () => {
  it('PUT /api/favorites over 200 saved spots is 409', async () => {
    const add = (from: number, length: number) =>
      call('/api/favorites', {
        method: 'PUT',
        user: 'u1',
        body: JSON.stringify({
          add: Array.from({ length }, (_, n) => `spot-${from + n}`),
        }),
      });
    expect((await add(0, 200)).status).toBe(200);

    await expectJson(
      await add(200, 1),
      409,
      error('保存できる件数の上限を超えています'),
    );
  });

  it('POST /api/reviews twice for one spot is 409', async () => {
    const post = () =>
      call('/api/reviews', { method: 'POST', user: 'u1', body: REVIEW });
    const first = await post();
    expect(first.status).toBe(201);
    expect(first.headers.get('cache-control')).toBe('no-store');
    expect(first.headers.get('x-content-type-options')).toBe('nosniff');
    expect(first.headers.get('content-type')).toBe('application/json');

    await expectJson(
      await post(),
      409,
      error('このスポットにはすでに口コミを書いています'),
    );
  });

  it('POST /api/submissions over the pending limit is 409', async () => {
    const post = () =>
      call('/api/submissions', {
        method: 'POST',
        user: 'u1',
        body: SUBMISSION,
      });
    for (let index = 0; index < MAX_PENDING_PER_USER; index++) {
      // 1時間あたりの回数制限に当たらないよう、毎回数え直す
      clearLimits();
      expect((await post()).status).toBe(201);
    }
    clearLimits();

    await expectJson(
      await post(),
      409,
      error(
        `確認待ちの投稿は${MAX_PENDING_PER_USER}件までです。公開されるか、取り消してから投稿してください`,
      ),
    );
    expect(MAX_PENDING_PER_USER).toBe(20);
  });

  it('confirming or reporting an own submission is 403 with its own message', async () => {
    const created = await call('/api/submissions', {
      method: 'POST',
      user: 'u1',
      body: SUBMISSION,
    });
    const { submission } = (await created.json()) as {
      submission: { id: string };
    };

    for (const action of ['confirm', 'report'])
      await expectJson(
        await call(`/api/submissions/${submission.id}/${action}`, {
          method: 'POST',
          user: 'u1',
        }),
        403,
        error('自分の投稿は確認・報告できません'),
      );
  });

  it.each([
    ['DELETE', `/api/reviews/${ID}`, { user: 'u1' }, undefined],
    ['POST', `/api/reviews/${ID}/report`, { user: 'u1' }, undefined],
    ['PUT', `/api/admin/reviews/${ID}`, { admin: true }, '{"status":"hidden"}'],
    ['DELETE', `/api/admin/reviews/${ID}`, { admin: true }, undefined],
    ['DELETE', `/api/submissions/${ID}`, { user: 'u1' }, undefined],
    ['POST', `/api/submissions/${ID}/confirm`, { user: 'u1' }, undefined],
    ['POST', `/api/submissions/${ID}/report`, { user: 'u1' }, undefined],
    [
      'POST',
      `/api/admin/submissions/${ID}`,
      { admin: true },
      '{"action":"delete"}',
    ],
  ] as const)(
    '%s %s is 404 when the ID is not in the DB',
    async (method, path, who, body) => {
      await expectJson(
        await call(path, { method, ...who, ...(body ? { body } : {}) }),
        404,
        NOT_FOUND,
      );
    },
  );

  it('deleting a review or a submission of another user is 404', async () => {
    const review = (await (
      await call('/api/reviews', { method: 'POST', user: 'u1', body: REVIEW })
    ).json()) as { review: { id: string } };
    const created = (await (
      await call('/api/submissions', {
        method: 'POST',
        user: 'u1',
        body: SUBMISSION,
      })
    ).json()) as { submission: { id: string } };

    await expectJson(
      await call(`/api/reviews/${review.review.id}`, {
        method: 'DELETE',
        user: 'u2',
      }),
      404,
      NOT_FOUND,
    );
    await expectJson(
      await call(`/api/submissions/${created.submission.id}`, {
        method: 'DELETE',
        user: 'u2',
      }),
      404,
      NOT_FOUND,
    );
  });
});

describe('other methods and paths', () => {
  it.each([
    ['HEAD', '/api/spots'],
    ['OPTIONS', '/api/spots'],
    ['PATCH', '/api/admin/spots'],
    ['HEAD', '/api/reviews?spotId=spot-a'],
    ['HEAD', '/api/submissions'],
    ['OPTIONS', '/api/favorites'],
  ])('%s %s is 405', async (method, path) => {
    const response = await call(path, { method, admin: true, user: 'u1' });

    // HEAD の応答も、本文つきの同じ JSON を作っている
    await expectJson(response, 405, NOT_ALLOWED);
  });

  it.each([
    ['GET', '/api/spots/'],
    ['GET', '/api/spots/spot-a'],
    ['GET', '/api/admin'],
    ['GET', '/api/admin/spots/'],
    ['GET', '/api/favorites/'],
    ['GET', '/api/favorites/spot-a'],
    ['DELETE', '/api/account/'],
    ['GET', '/api/'],
    ['GET', '/api/Reviews'],
    ['GET', `/api/admin/reviews/${ID}/more`],
    ['POST', `/api/admin/submissions/${ID}/more`],
  ])('%s %s is 404', async (method, path) => {
    await expectJson(
      await call(path, { method, admin: true, user: 'u1' }),
      404,
      NOT_FOUND,
    );
  });

  it('answers the successful writes with no-store', async () => {
    const favorites = await call('/api/favorites', {
      method: 'PUT',
      user: 'u1',
      body: '{"add":["spot-a"]}',
    });
    await expectJson(favorites, 200, '{"spotIds":["spot-a"]}');
    await expectJson(
      await call('/api/favorites', { user: 'u1' }),
      200,
      '{"spotIds":["spot-a"]}',
    );
    await expectJson(
      await call('/api/reviews/mine', { user: 'u1' }),
      200,
      '{"reviews":[]}',
    );
    await expectJson(
      await call('/api/submissions/pending', { user: 'u1' }),
      200,
      '{"submissions":[]}',
    );
    await expectJson(
      await call('/api/admin/reviews', { admin: true }),
      200,
      '{"reviews":[]}',
    );
    await expectJson(
      await call('/api/admin/submissions', { admin: true }),
      200,
      '{"submissions":[]}',
    );
  });

  it('DELETE /api/account answers ok with no-store and clears the session cookies', async () => {
    const response = await call('/api/account', {
      method: 'DELETE',
      user: 'u1',
    });

    expect(await response.text()).toBe('{"ok":true}');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-type')).toBe('application/json');
    expect([...new Set(response.headers.keys())].sort()).toEqual([
      'cache-control',
      'content-type',
      'set-cookie',
      'x-content-type-options',
    ]);
    const cookies = response.headers.getSetCookie();
    expect(cookies.length).toBeGreaterThan(0);
    for (const cookie of cookies) expect(cookie).toMatch(/Max-Age=0/i);
  });
});
