// @vitest-environment node
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { costs, submissionCostLabels } from '../src/lib/config';
import {
  FALLBACK_AUTHOR_NAME,
  MAX_AUTHOR_NAME_LENGTH,
  MAX_FAVORITES,
  MAX_REVIEW_LENGTH,
  storedAuthorName,
  trimAuthorName,
} from '../src/lib/userContentRules';
import { SPOT_ID_PATTERN } from '../src/lib/validation';
import type { Env } from '../worker/d1';
import { handleRequest } from '../worker/index';
import { clearLimits } from '../worker/limiter';
import type { GetUser } from '../worker/session';
import { clearReviewsCache } from '../worker/userApi';
import { SPOT_ID } from '../worker/userContent';
import { createMigratedD1 } from './helpers/migratedD1';

// 画面と Worker で共通の決まり（スポットの ID の形、上限、投稿者名、投稿の料金の文言）。

const ORIGIN = 'https://lespot.example';
let env: Env;

/** テストでは x-test-user ヘッダーの利用者としてログイン中とみなす */
const getUser: GetUser = async (request) => {
  const id = request.headers.get('x-test-user');
  return id ? { id, name: `${id}さん` } : null;
};

function call(
  path: string,
  options: { method?: string; user?: string; body?: unknown } = {},
) {
  const headers = new Headers({
    'content-type': 'application/json',
    origin: ORIGIN,
  });
  if (options.user) headers.set('x-test-user', options.user);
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

beforeEach(async () => {
  env = {
    DB: createMigratedD1(),
    ASSETS: { fetch: async () => new Response('asset') },
    LESPOT_ADMIN_TOKEN: 'test-admin-token',
  };
  clearLimits();
  clearReviewsCache();
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt") VALUES (?, ?, ?, 1, ?, ?)',
  )
    .bind('u1', 'u1さん', 'u1@example.invalid', now, now)
    .run();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('spot id (the same strict form on the screen and the Worker)', () => {
  it('uses SPOT_ID_PATTERN in the Worker schema', () => {
    for (const id of ['a', 'a-', 'spot-a', '0', `a${'-'.repeat(63)}`])
      expect([id, SPOT_ID.safeParse(id).success]).toEqual([
        id,
        SPOT_ID_PATTERN.test(id),
      ]);
    for (const id of ['-a', '-', '', 'A', 'a b', `a${'-'.repeat(64)}`]) {
      expect([id, SPOT_ID_PATTERN.test(id)]).toEqual([id, false]);
      expect([id, SPOT_ID.safeParse(id).success]).toEqual([id, false]);
    }
  });

  it('rejects a favorite whose id starts with a hyphen', async () => {
    const bad = await call('/api/favorites', {
      method: 'PUT',
      user: 'u1',
      body: { add: ['-a'] },
    });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: '入力内容が不正です' });

    const good = await call('/api/favorites', {
      method: 'PUT',
      user: 'u1',
      body: { add: ['a-'] },
    });
    expect(good.status).toBe(200);
    expect(await good.json()).toEqual({ spotIds: ['a-'] });

    // 外すときも同じ形だけを受け付ける
    const remove = await call('/api/favorites', {
      method: 'PUT',
      user: 'u1',
      body: { remove: ['-a'] },
    });
    expect(remove.status).toBe(400);
  });

  it('rejects reviews for an id that starts with a hyphen', async () => {
    expect((await call('/api/reviews?spotId=-a')).status).toBe(400);
    expect((await call('/api/reviews?spotId=a-')).status).toBe(200);
    const post = await call('/api/reviews', {
      method: 'POST',
      user: 'u1',
      body: { spotId: '-a', body: '座りやすい' },
    });
    expect(post.status).toBe(400);
  });

  it('keeps the admin id field on the same rule as SPOT_ID_PATTERN', () => {
    const source = readFileSync('src/admin/SpotForm.tsx', 'utf8');
    const patterns = [...source.matchAll(/pattern="([^"]*)"/g)].map(
      (match) => match[1],
    );
    expect(patterns).toEqual([SPOT_ID_PATTERN.source.replace(/^\^|\$$/g, '')]);
  });
});

describe('limits', () => {
  it('keeps the provisional values', () => {
    expect(MAX_FAVORITES).toBe(200);
    expect(MAX_REVIEW_LENGTH).toBe(400);
    expect(MAX_AUTHOR_NAME_LENGTH).toBe(40);
    expect(FALLBACK_AUTHOR_NAME).toBe('利用者');
  });

  it('accepts a review of the longest length and rejects one more', async () => {
    const post = (spotId: string, length: number) =>
      call('/api/reviews', {
        method: 'POST',
        user: 'u1',
        body: { spotId, body: 'あ'.repeat(length) },
      });
    expect((await post('spot-a', MAX_REVIEW_LENGTH)).status).toBe(201);
    expect((await post('spot-b', MAX_REVIEW_LENGTH + 1)).status).toBe(400);
  });
});

describe('author name', () => {
  it('trims and cuts the name', () => {
    expect(trimAuthorName('  ざき  ')).toBe('ざき');
    expect(storedAuthorName('  ざき  ')).toBe('ざき');
    const long = 'あ'.repeat(41);
    expect(trimAuthorName(long)).toBe('あ'.repeat(40));
    expect(storedAuthorName(long)).toBe('あ'.repeat(40));
    expect(storedAuthorName('あ'.repeat(40))).toBe('あ'.repeat(40));
  });

  it('stores the fallback name when nothing is left', () => {
    for (const empty of ['', '   ', '　\n']) {
      expect(trimAuthorName(empty)).toBe('');
      expect(storedAuthorName(empty)).toBe('利用者');
    }
  });

  it('saves the tidied name with a review and a submission', async () => {
    const spaced: GetUser = async () => ({
      id: 'u1',
      name: `  ${'あ'.repeat(41)}  `,
    });
    const send = (path: string, body: unknown, user: GetUser) =>
      handleRequest(
        new Request(`${ORIGIN}${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: ORIGIN },
          body: JSON.stringify(body),
        }),
        env,
        user,
      );
    const submission = {
      name: '架空テスト用のベンチ',
      category: 'rest',
      lat: 35.17,
      lon: 136.9,
      cost: 'unknown',
      note: '',
    };

    const review = await send(
      '/api/reviews',
      { spotId: 'spot-a', body: '座りやすい' },
      spaced,
    );
    expect(review.status).toBe(201);
    expect((await send('/api/submissions', submission, spaced)).status).toBe(
      201,
    );
    const blank: GetUser = async () => ({ id: 'u1', name: '   ' });
    expect(
      (
        await send(
          '/api/reviews',
          { spotId: 'spot-b', body: '座りやすい' },
          blank,
        )
      ).status,
    ).toBe(201);

    const reviews = await env.DB.prepare(
      'SELECT author_name FROM reviews ORDER BY spot_id',
    ).all<{ author_name: string }>();
    expect(reviews.results.map((row) => row.author_name)).toEqual([
      'あ'.repeat(40),
      '利用者',
    ]);
    const submissions = await env.DB.prepare(
      'SELECT author_name FROM submissions',
    ).all<{ author_name: string }>();
    expect(submissions.results.map((row) => row.author_name)).toEqual([
      'あ'.repeat(40),
    ]);
  });
});

describe('cost labels', () => {
  it('lists the submission labels in the order of the form', () => {
    expect(Object.entries(submissionCostLabels)).toEqual([
      ['unknown', '未確認'],
      ['free', '無料'],
      ['paid', '有料'],
    ]);
  });

  it('keeps the labels of the spot editor as they are', () => {
    expect(costs).toEqual({
      free: '無料',
      paid: '有料',
      unknown: '料金未確認',
    });
  });
});
