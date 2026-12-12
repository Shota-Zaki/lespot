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

    expect(() => logFailure(spotsRequest(), hostile)).not.toThrow();
    expect(logged(spy)).toEqual([]);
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

// 制御文字・書式文字の置き換えと、パス・メソッドの上限の境界（2026-12-12）
const at = (code: number): string => String.fromCodePoint(code);
const fakeRequest = (method: unknown, path = '/api/spots') =>
  ({ method, url: `${ORIGIN}${path}` }) as Request;
/** `[api] <メソッド> <パス> failed: <名前>: <メッセージ>` の各部分の上限 */
const METHOD_MAX = 16;
const PATH_MAX = 200;
const NAME_MAX = 60;
const MESSAGE_MAX = 200;

describe('logFailure with control and format characters', () => {
  it.each([
    ['NUL', 0x00],
    ['BEL', 0x07],
    ['BS', 0x08],
    ['VT', 0x0b],
    ['FF', 0x0c],
    ['ESC', 0x1b],
    ['US', 0x1f],
    ['DEL', 0x7f],
    ['NEL', 0x85],
    ['CSI', 0x9b],
    ['APC', 0x9f],
    ['no-break space', 0xa0],
    ['soft hyphen', 0xad],
    ['Arabic letter mark', 0x061c],
    ['zero width space', 0x200b],
    ['zero width non-joiner', 0x200c],
    ['zero width joiner', 0x200d],
    ['left-to-right mark', 0x200e],
    ['line separator', 0x2028],
    ['paragraph separator', 0x2029],
    ['right-to-left override', 0x202e],
    ['word joiner', 0x2060],
    ['right-to-left isolate', 0x2067],
    ['ideographic space', 0x3000],
    ['byte order mark', 0xfeff],
    ['interlinear annotation anchor', 0xfff9],
    ['language tag (outside the BMP)', 0xe0001],
  ])(
    'replaces %s with one space in the message, the name, a thrown string and the method',
    (_label, code) => {
      const spy = spyError();
      const dirty = `a${at(code)}b`;
      const named = new Error('boom');
      named.name = dirty;

      expect(() => {
        logFailure(spotsRequest(), new Error(dirty));
        logFailure(spotsRequest(), named);
        logFailure(spotsRequest(), dirty);
        logFailure(fakeRequest(dirty), 'x');
      }).not.toThrow();

      expect(logged(spy)).toEqual([
        `${PREFIX}Error: a b`,
        `${PREFIX}a b: boom`,
        `${PREFIX}string: a b`,
        '[api] a b /api/spots failed: string: x',
      ]);
    },
  );

  it('joins a run of mixed white space, control and format characters into one space', () => {
    const spy = spyError();
    const run = `${at(0x1b)}\n${at(0x200b)} ${at(0x00)}\t${at(0xfeff)}${at(0x2028)}${at(0x85)}`;

    logFailure(spotsRequest(), new Error(`a${run}b${run}`));

    expect(logged(spy)).toEqual([`${PREFIX}Error: a b `]);
  });

  it.each([
    [
      'Japanese',
      '保存に失敗しました。もう一度、お試しください（札幌・大通公園）',
    ],
    ['an emoji outside the BMP', 'failed 😀 🪑 end'],
    ['flags (regional indicators)', '🇯🇵 🇫🇷'],
    ['a variation selector', `heart ❤${at(0xfe0f)} ok`],
    ['combining marks', `cafe${at(0x0301)} か${at(0x3099)}`],
    [
      'symbols and punctuation',
      '±§«»—…€¥©™ <>&"\'`\\ {}[]()|~^%$#@!?*+=_-;:,./',
    ],
    ['other scripts', 'Ελληνικά кириллица עברית العربية ไทย 한국어 中文'],
    ['a private use character', `x${at(0xe000)}y`],
  ])('keeps %s as it is', (_label, text) => {
    const spy = spyError();
    const named = new Error('boom');
    named.name = text;

    logFailure(spotsRequest(), new Error(text));
    logFailure(spotsRequest(), named);
    logFailure(spotsRequest(), text);

    expect(logged(spy)).toEqual([
      `${PREFIX}Error: ${text}`,
      `${PREFIX}${text}: boom`,
      `${PREFIX}string: ${text}`,
    ]);
  });

  it('replaces the characters before cutting the message and the name', () => {
    const spy = spyError();
    const named = new Error('boom');
    named.name = `${'N'.repeat(NAME_MAX - 1)}${at(0x1b)}${at(0x00)}tail`;

    logFailure(
      spotsRequest(),
      new Error(`${`a${at(0x1b)}${at(0x00)}`.repeat(100)}${BODY_MARK}`),
    );
    logFailure(spotsRequest(), named);

    expect(logged(spy)).toEqual([
      `${PREFIX}Error: ${'a '.repeat(MESSAGE_MAX / 2)}`,
      `${PREFIX}${'N'.repeat(NAME_MAX - 1)} : boom`,
    ]);
  });

  it('answers the same 503 and logs a clean line when the DB error carries escape sequences', async () => {
    const spy = spyError();
    env = {
      ...env,
      DB: throwingDb(
        new Error(
          `D1${at(0x1b)}[2J${at(0x00)}down${at(0x2028)}[api] GET /fake failed: Error: forged`,
        ),
      ),
    };

    const spots = await call('/api/spots');
    const reviews = await call('/api/reviews?spotId=spot-a');

    expect(spots.status).toBe(503);
    expect(await spots.text()).toBe(
      '{"error":"スポットを取得できませんでした"}',
    );
    expect(reviews.status).toBe(503);
    expect(await reviews.text()).toBe('{"error":"処理できませんでした"}');
    expect(logged(spy)).toEqual([
      '[api] GET /api/spots failed: Error: D1 [2J down [api] GET /fake failed: Error: forged',
      '[api] GET /api/reviews failed: Error: D1 [2J down [api] GET /fake failed: Error: forged',
    ]);
  });
});

describe('logFailure path and method length', () => {
  const logPathOf = (spy: ReturnType<typeof spyError>): string =>
    /^\[api\] GET (.*) failed: string: x$/.exec(logged(spy)[0] ?? '')?.[1] ??
    'NO MATCH';

  it.each([
    // 固定の語だけで長さを作る（/api 4文字、/spots 6文字、/line 5文字、/auth 5文字）
    ['199', `/api${'/spots'.repeat(31)}/line/api`, 199],
    ['201', `/api${'/spots'.repeat(32)}/auth`, 200],
  ])('a path of %s characters', (_label, path, kept) => {
    const spy = spyError();

    logFailure(new Request(`${ORIGIN}${path}?next=${QUERY_MARK}`), 'x');

    expect(logPathOf(spy)).toBe(path.slice(0, PATH_MAX));
    expect(logPathOf(spy)).toHaveLength(kept);
  });

  it('counts the 200 characters after the IDs are replaced, not before', () => {
    const spy = spyError();
    // 置き換える前は 4 + 41 * 66 文字、置き換えたあとは 4 + 4 * 66 = 268 文字
    const path = `/api${`/${'0'.repeat(40)}`.repeat(66)}`;

    logFailure(new Request(`${ORIGIN}${path}`), 'x');

    expect(logPathOf(spy)).toBe(`/api${'/:id'.repeat(49)}`);
    expect(logPathOf(spy)).toHaveLength(PATH_MAX);
  });

  it.each([
    ['15 characters', 'M'.repeat(15), 'M'.repeat(15)],
    ['lower case', 'get', 'get'],
    ['a number', 123, '123'],
    ['undefined', undefined, 'undefined'],
    ['null', null, 'null'],
    ['an empty string', '', ''],
    // 置き換えてから切る（'A\n\n' の20回は 'A ' の20回になり、先頭16文字が残る）
    ['line breaks between letters', 'A\n\n'.repeat(20), 'A '.repeat(8)],
    ['only line breaks', '\r\n'.repeat(40), ' '],
  ])('logs a method of %s', (_label, method, expected) => {
    const spy = spyError();

    expect(() => logFailure(fakeRequest(method), 'x')).not.toThrow();

    expect(logged(spy)).toEqual([
      `[api] ${expected} /api/spots failed: string: x`,
    ]);
  });

  it('does not throw when the method cannot be read', () => {
    const spy = spyError();
    const request = {
      get method(): string {
        throw new Error('no method');
      },
      url: `${ORIGIN}/api/spots`,
    } as Request;

    expect(() => logFailure(request, 'x')).not.toThrow();
    expect(logged(spy)).toEqual([]);
  });

  it('keeps the whole record on one line within the sum of the limits', () => {
    const spy = spyError();
    const noisy = `x\n${at(0x1b)}[31m${at(0x200b)}${at(0x2028)}`.repeat(500);
    const error = new Error(noisy);
    error.name = noisy;
    const path = `/api${`/${BODY_MARK}`.repeat(300)}`;

    expect(() => logFailure(fakeRequest(noisy, path), error)).not.toThrow();

    const lines = logged(spy);
    expect(lines).toHaveLength(1);
    const line = lines[0] ?? '';
    // 空白（U+0020）以外の空白類・制御文字・書式文字が無い
    expect(line).not.toMatch(/[^\S ]|[\p{Cc}\p{Cf}]/u);
    expect(line.length).toBeLessThanOrEqual(
      '[api] '.length +
        METHOD_MAX +
        ' '.length +
        PATH_MAX +
        ' failed: '.length +
        NAME_MAX +
        ': '.length +
        MESSAGE_MAX,
    );
    for (const secret of SECRETS) expect(line).not.toContain(secret);
  });
});
