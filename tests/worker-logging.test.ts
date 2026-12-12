// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleRequest, clearPublicSpotsCache } from '../worker/index';
import type { D1Database, Env } from '../worker/d1';
import { logFailure } from '../worker/http';
import { clearLimits } from '../worker/limiter';
import { getSessionUser, type GetUser } from '../worker/session';
import { clearSubmissionsCache } from '../worker/submissions';
import { clearReviewsCache } from '../worker/userApi';
import { createMigratedD1 } from './helpers/migratedD1';

// Worker の失敗の記録（console.error）。出してよいのはメソッド・パス・エラーの名前とメッセージだけ。

const ORIGIN = 'https://lespot.example';
const TOKEN = 'admin-key-MARKER-TOKEN';
const USER = 'user-MARKER-ID';
const BODY_MARK = 'MARKER-BODY';
const QUERY_MARK = 'MARKER-QUERY';
const COOKIE_MARK = 'MARKER-COOKIE';
const DB_MESSAGE = 'D1_ERROR: db is down';
const SECRETS = [TOKEN, USER, BODY_MARK, QUERY_MARK, COOKIE_MARK];

let env: Env;

/** テストでは x-test-user ヘッダーの利用者としてログイン中とみなす */
const getUser: GetUser = async (request) => {
  const id = request.headers.get('x-test-user');
  return id ? { id, name: `${id}さん`, createdAt: Date.UTC(2026, 0, 1) } : null;
};

/** どの読み書きも例外になる DB */
const brokenDb = (message = DB_MESSAGE): D1Database => {
  const fail = (): never => {
    throw new Error(message);
  };
  return { prepare: fail, batch: fail, exec: fail };
};

function call(
  path: string,
  options: {
    method?: string;
    user?: string;
    body?: unknown;
    rawBody?: string;
    admin?: boolean;
  } = {},
) {
  const headers = new Headers({
    'content-type': 'application/json',
    origin: ORIGIN,
    cookie: `session=${COOKIE_MARK}`,
  });
  if (options.user) headers.set('x-test-user', options.user);
  if (options.admin) headers.set('authorization', `Bearer ${TOKEN}`);
  const body =
    options.rawBody ??
    (options.body !== undefined ? JSON.stringify(options.body) : undefined);
  return handleRequest(
    new Request(`${ORIGIN}${path}`, {
      method: options.method ?? 'GET',
      headers,
      ...(body !== undefined ? { body } : {}),
    }),
    env,
    getUser,
  );
}

function spyError() {
  return vi.spyOn(console, 'error').mockImplementation(() => {});
}

/** console.error に渡った引数を、呼び出しごとに1つの文字列にする */
function logged(spy: ReturnType<typeof spyError>): string[] {
  return spy.mock.calls.map((args) => args.map(String).join(' '));
}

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

describe('unexpected failures (503)', () => {
  const cases: {
    title: string;
    path: string;
    logPath: string;
    method: string;
    options: Parameters<typeof call>[1];
    error: string;
  }[] = [
    {
      title: 'PUT /api/favorites',
      path: `/api/favorites?next=${QUERY_MARK}`,
      logPath: '/api/favorites',
      method: 'PUT',
      options: { user: USER, body: { add: [BODY_MARK.toLowerCase()] } },
      error: '処理できませんでした',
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
      error: '処理できませんでした',
    },
    {
      title: 'GET /api/spots',
      path: `/api/spots?next=${QUERY_MARK}`,
      logPath: '/api/spots',
      method: 'GET',
      options: {},
      error: 'スポットを取得できませんでした',
    },
    {
      title: 'GET /api/admin/spots',
      path: `/api/admin/spots?next=${QUERY_MARK}`,
      logPath: '/api/admin/spots',
      method: 'GET',
      options: { admin: true },
      error: 'DB読み込みに失敗しました',
    },
    {
      title: 'PUT /api/admin/spots',
      path: `/api/admin/spots?next=${QUERY_MARK}`,
      logPath: '/api/admin/spots',
      method: 'PUT',
      options: {
        admin: true,
        body: { revision: 1, data: { note: BODY_MARK } },
      },
      error: '保存できませんでした',
    },
  ];

  it.each(cases)(
    '$title logs the path and the error once, without request data',
    async ({ path, logPath, method, options, error }) => {
      env = { ...env, DB: brokenDb() };
      const spy = spyError();

      const res = await call(path, { ...options, method });

      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error });
      const lines = logged(spy);
      expect(lines).toHaveLength(1);
      const line = lines[0]!;
      expect(line).toContain(`${method} ${logPath} `);
      expect(line).toContain(`failed: Error: ${DB_MESSAGE}`);
      for (const secret of SECRETS) {
        expect(line).not.toContain(secret);
        expect(line.toLowerCase()).not.toContain(secret.toLowerCase());
      }
      expect(line).not.toContain('?');
    },
  );

  it('cuts a long error message at 200 characters', async () => {
    env = { ...env, DB: brokenDb(`${'x'.repeat(200)}${BODY_MARK}`) };
    const spy = spyError();

    const res = await call('/api/spots');

    expect(res.status).toBe(503);
    const line = logged(spy)[0]!;
    expect(line).toContain('x'.repeat(200));
    expect(line).not.toContain('x'.repeat(201));
    expect(line).not.toContain(BODY_MARK);
  });
});

describe('routes with an ID in the path', () => {
  const REVIEW = '11111111-2222-4333-8444-555555555555';
  const SUBMISSION = '66666666-7777-4888-9999-aaaaaaaaaaaa';

  it.each([
    {
      title: 'DELETE /api/reviews/<id>',
      method: 'DELETE',
      path: `/api/reviews/${REVIEW}`,
      logPath: '/api/reviews/:id',
      id: REVIEW,
      options: { user: USER },
    },
    {
      title: 'POST /api/reviews/<id>/report',
      method: 'POST',
      path: `/api/reviews/${REVIEW}/report`,
      logPath: '/api/reviews/:id/report',
      id: REVIEW,
      options: { user: USER },
    },
    {
      title: 'PUT /api/admin/reviews/<id>',
      method: 'PUT',
      path: `/api/admin/reviews/${REVIEW}`,
      logPath: '/api/admin/reviews/:id',
      id: REVIEW,
      options: { admin: true, body: { status: 'hidden' } },
    },
    {
      title: 'DELETE /api/admin/reviews/<id>',
      method: 'DELETE',
      path: `/api/admin/reviews/${REVIEW}`,
      logPath: '/api/admin/reviews/:id',
      id: REVIEW,
      options: { admin: true },
    },
    {
      title: 'DELETE /api/submissions/<id>',
      method: 'DELETE',
      path: `/api/submissions/${SUBMISSION}`,
      logPath: '/api/submissions/:id',
      id: SUBMISSION,
      options: { user: USER },
    },
    {
      title: 'POST /api/submissions/<id>/confirm',
      method: 'POST',
      path: `/api/submissions/${SUBMISSION}/confirm`,
      logPath: '/api/submissions/:id/confirm',
      id: SUBMISSION,
      options: { user: USER },
    },
    {
      title: 'POST /api/submissions/<id>/report',
      method: 'POST',
      path: `/api/submissions/${SUBMISSION}/report`,
      logPath: '/api/submissions/:id/report',
      id: SUBMISSION,
      options: { user: USER },
    },
    {
      title: 'POST /api/admin/submissions/<id>',
      method: 'POST',
      path: `/api/admin/submissions/${SUBMISSION}`,
      logPath: '/api/admin/submissions/:id',
      id: SUBMISSION,
      options: { admin: true, body: { action: 'publish' } },
    },
  ] satisfies {
    title: string;
    method: string;
    path: string;
    logPath: string;
    id: string;
    options: Parameters<typeof call>[1];
  }[])(
    '$title logs :id instead of the ID',
    async ({ method, path, logPath, id, options }) => {
      env = { ...env, DB: brokenDb() };
      const spy = spyError();

      const res = await call(`${path}?next=${QUERY_MARK}`, {
        ...options,
        method,
      });

      expect(res.status).toBe(503);
      const lines = logged(spy);
      expect(lines).toEqual([
        `[api] ${method} ${logPath} failed: Error: ${DB_MESSAGE}`,
      ]);
      expect(lines[0]).not.toContain(id);
      for (const secret of SECRETS) expect(lines[0]).not.toContain(secret);
    },
  );
});

describe('expected responses', () => {
  it('does not log broken JSON or input that does not match the schema (400)', async () => {
    const spy = spyError();
    // 版が合わないと検証の前に 409 になるため、今の版を使う
    const { revision } = (await (
      await call('/api/admin/spots', { admin: true })
    ).json()) as { revision: number };

    const responses = await Promise.all([
      call('/api/favorites', { method: 'PUT', user: USER, rawBody: '{' }),
      call('/api/favorites', {
        method: 'PUT',
        user: USER,
        body: { add: ['Bad Id'] },
      }),
      call('/api/submissions', { method: 'POST', user: USER, rawBody: '{' }),
      call('/api/submissions', {
        method: 'POST',
        user: USER,
        body: { name: '' },
      }),
      call('/api/admin/spots', { method: 'PUT', admin: true, rawBody: '{' }),
      call('/api/admin/spots', {
        method: 'PUT',
        admin: true,
        body: { revision, data: { spots: 'no' } },
      }),
    ]);

    expect(responses.map((res) => res.status)).toEqual([
      400, 400, 400, 400, 400, 400,
    ]);
    expect(spy).not.toHaveBeenCalled();
  });

  it('does not log successful requests (200)', async () => {
    const spy = spyError();
    const now = new Date().toISOString();
    await env.DB.prepare(
      'INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt") VALUES (?, ?, ?, 1, ?, ?)',
    )
      .bind(USER, 'テスト', 'user@example.invalid', now, now)
      .run();

    const responses = await Promise.all([
      call('/api/spots'),
      call('/api/admin/spots', { admin: true }),
      call('/api/favorites', {
        method: 'PUT',
        user: USER,
        body: { add: ['spot-a'] },
      }),
      call('/api/submissions'),
    ]);

    expect(responses.map((res) => res.status)).toEqual([200, 200, 200, 200]);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('getSessionUser', () => {
  const authEnv = (): Env => ({
    DB: brokenDb(),
    ASSETS: { fetch: async () => new Response('asset') },
    BETTER_AUTH_SECRET: 'test-secret-0123456789abcdef0123456789',
    BETTER_AUTH_URL: ORIGIN,
    GOOGLE_CLIENT_ID: 'google-client',
    GOOGLE_CLIENT_SECRET: 'google-secret',
    LINE_CHANNEL_ID: 'line-channel',
    LINE_CHANNEL_SECRET: 'line-secret',
  });

  it('returns null and logs once when reading the session throws', async () => {
    const spy = spyError();
    const request = new Request(`${ORIGIN}/api/favorites?next=${QUERY_MARK}`, {
      headers: {
        cookie: `__Secure-better-auth.session_token=${COOKIE_MARK}.signature`,
      },
    });

    const user = await getSessionUser(request, authEnv(), { fresh: true });

    expect(user).toBeNull();
    const lines = logged(spy);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('GET /api/favorites failed: ');
    expect(lines[0]).toContain(DB_MESSAGE);
    for (const secret of SECRETS) expect(lines[0]).not.toContain(secret);
    expect(lines[0]).not.toContain('?');
  });

  it('does not log when there is no session cookie', async () => {
    const spy = spyError();

    const user = await getSessionUser(
      new Request(`${ORIGIN}/api/favorites`),
      { ...authEnv(), DB: createMigratedD1() },
      { fresh: true },
    );

    expect(user).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });
});

const at = (code: number): string => String.fromCodePoint(code);
const ESC = at(0x1b);

/** 記録に残ってはいけない文字（空白以外の空白類・制御文字・書式文字）のコード */
function hiddenCharacters(line: string): string[] {
  return [...line]
    .filter((char) => char !== ' ' && /[\s\p{Cc}\p{Cf}]/u.test(char))
    .map((char) => `U+${char.codePointAt(0)?.toString(16).padStart(4, '0')}`);
}

describe('logFailure', () => {
  it('never throws, even when the request cannot be read', () => {
    const spy = spyError();

    expect(() =>
      logFailure({ method: 'GET', url: 'not a url' } as Request, 'plain text'),
    ).not.toThrow();
    expect(() =>
      logFailure(new Request(`${ORIGIN}/api/spots`), { secret: BODY_MARK }),
    ).not.toThrow();

    const lines = logged(spy);
    expect(lines).toEqual(['[api] GET /api/spots failed: object: ']);
  });

  it.each([
    // 固定の語だけのパスはそのまま
    ['/api/reviews/mine', '/api/reviews/mine'],
    ['/api/submissions/pending', '/api/submissions/pending'],
    ['/api/auth-providers', '/api/auth-providers'],
    ['/api/auth/get-session', '/api/auth/get-session'],
    ['/api/auth/sign-in/social', '/api/auth/sign-in/social'],
    ['/api/auth/callback/google', '/api/auth/callback/google'],
    ['/api/auth/callback/line', '/api/auth/callback/line'],
    ['/api/spots/', '/api/spots/'],
    // 固定の語でないセグメントは、形に関係なく :id
    [`/api/auth/reset-password/${BODY_MARK}`, '/api/auth/:id/:id'],
    [`/api/reviews/${BODY_MARK}/report`, '/api/reviews/:id/report'],
    [`/api/spots/${BODY_MARK}`, '/api/spots/:id'],
    [`/api/${BODY_MARK}/${USER}/confirm`, '/api/:id/:id/confirm'],
    ['/api/reviews/Report', '/api/reviews/:id'],
    ['/api/reviews/%0A[api]%20forged', '/api/reviews/:id'],
  ])('logs %s as %s', (path, expected) => {
    const spy = spyError();

    logFailure(new Request(`${ORIGIN}${path}?next=${QUERY_MARK}`), 'x');

    expect(logged(spy)).toEqual([`[api] GET ${expected} failed: string: x`]);
  });

  it('keeps one record on one line when the message has line breaks', () => {
    const spy = spyError();

    logFailure(
      new Request(`${ORIGIN}/api/spots`),
      new Error('line1\n[api] GET /fake failed: Error: forged\r\n\ttail  end'),
    );

    const lines = logged(spy);
    expect(lines).toEqual([
      '[api] GET /api/spots failed: Error: line1 [api] GET /fake failed: Error: forged tail end',
    ]);
    expect(lines[0]).not.toMatch(/[\r\n\t\u2028\u2029]/);
  });

  it('replaces white space before cutting the message at 200 characters', () => {
    const spy = spyError();

    logFailure(
      new Request(`${ORIGIN}/api/spots`),
      `${'a\n\n'.repeat(100)}${BODY_MARK}`,
    );

    expect(logged(spy)).toEqual([
      `[api] GET /api/spots failed: string: ${'a '.repeat(100)}`,
    ]);
  });

  it('cuts the name of the error at 60 characters and removes its line breaks', () => {
    const spy = spyError();
    const long = new Error('boom');
    long.name = 'N'.repeat(500);
    const broken = new Error('boom');
    broken.name = 'Bad\n[api] GET /fake failed: Name';

    logFailure(new Request(`${ORIGIN}/api/spots`), long);
    logFailure(new Request(`${ORIGIN}/api/spots`), broken);

    expect(logged(spy)).toEqual([
      `[api] GET /api/spots failed: ${'N'.repeat(60)}: boom`,
      '[api] GET /api/spots failed: Bad [api] GET /fake failed: Name: boom',
    ]);
  });

  it('still logs an Error whose name or message is not a string', () => {
    const spy = spyError();
    const notText = new Error('x');
    Object.defineProperty(notText, 'message', { value: 12345 });
    const noName = new Error('y');
    Object.defineProperty(noName, 'name', { value: undefined });

    logFailure(new Request(`${ORIGIN}/api/spots`), notText);
    logFailure(new Request(`${ORIGIN}/api/spots`), noName);

    expect(logged(spy)).toEqual([
      '[api] GET /api/spots failed: Error: 12345',
      '[api] GET /api/spots failed: undefined: y',
    ]);
  });

  it('replaces control and format characters that \\s does not match', () => {
    const spy = spyError();
    // ESC・NUL・BS・U+0085（NEL）・U+200B（ゼロ幅空白）は \s に入らない
    const dirty = `a${ESC}[31mb${at(0x00)}c${at(0x08)}d${at(0x85)}e${at(0x200b)}f`;
    const named = new Error('boom');
    named.name = dirty;

    logFailure(new Request(`${ORIGIN}/api/spots`), new Error(dirty));
    logFailure(new Request(`${ORIGIN}/api/spots`), named);
    logFailure(
      new Request(`${ORIGIN}/api/spots`),
      `x${at(0x07)}${at(0x7f)}${at(0x9b)}${at(0xfeff)}y`,
    );

    const lines = logged(spy);
    expect(lines).toEqual([
      '[api] GET /api/spots failed: Error: a [31mb c d e f',
      '[api] GET /api/spots failed: a [31mb c d e f: boom',
      '[api] GET /api/spots failed: string: x y',
    ]);
    for (const line of lines) expect(hiddenCharacters(line)).toEqual([]);
  });

  it('cuts the whole path at 200 characters', () => {
    const spy = spyError();
    const long = '/api' + `/${BODY_MARK}`.repeat(120);
    const words = '/api' + '/reviews'.repeat(40);
    const exact = `/api${'/spots'.repeat(32)}/api`;

    logFailure(new Request(`${ORIGIN}${long}`), 'x');
    logFailure(new Request(`${ORIGIN}${words}`), 'x');
    logFailure(new Request(`${ORIGIN}${exact}`), 'x');

    const paths = logged(spy).map((line) => {
      const match = /^\[api\] GET (.*) failed: string: x$/.exec(line);
      expect(match).not.toBeNull();
      return match?.[1] ?? '';
    });
    expect(paths[0]).toBe(('/api' + '/:id'.repeat(120)).slice(0, 200));
    expect(paths[0]).toHaveLength(200);
    expect(paths[1]).toBe(words.slice(0, 200));
    expect(paths[1]).toHaveLength(200);
    // ちょうど200文字のパスは切らない
    expect(paths[2]).toBe(exact);
    expect(paths[2]).toHaveLength(200);
  });

  it('keeps the method on one line and cuts it at 16 characters', () => {
    const spy = spyError();
    const fake = (method: string) =>
      ({ method, url: `${ORIGIN}/api/spots` }) as Request;

    logFailure(fake('GET\n[api] forged'), 'x');
    logFailure(fake('M'.repeat(17)), 'x');
    logFailure(fake('M'.repeat(16)), 'x');
    logFailure(fake(`PUT${ESC}[2J\r\nX`), 'x');

    const lines = logged(spy);
    expect(lines).toEqual([
      '[api] GET [api] forged /api/spots failed: string: x',
      `[api] ${'M'.repeat(16)} /api/spots failed: string: x`,
      `[api] ${'M'.repeat(16)} /api/spots failed: string: x`,
      '[api] PUT [2J X /api/spots failed: string: x',
    ]);
    for (const line of lines) expect(hiddenCharacters(line)).toEqual([]);
  });
});
