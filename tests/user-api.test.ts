// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleRequest } from '../worker/index';
import type { Env } from '../worker/d1';
import type { GetUser } from '../worker/session';
import { clearLimits } from '../worker/limiter';
import { HOUR_MS } from '../worker/http';
import { clearReviewsCache } from '../worker/userApi';
import {
  MAX_FAVORITE_CHANGES_PER_HOUR,
  MAX_REVIEW_POSTS_PER_HOUR,
  createReview,
} from '../worker/userContent';
import { MAX_FAVORITES } from '../src/lib/userContentRules';
import { createMigratedD1 } from './helpers/migratedD1';

const ORIGIN = 'https://lespot.example';
const TOKEN = 'test-admin-token';
let env: Env;

/** テストでは x-test-user ヘッダーの利用者としてログイン中とみなす */
const getUser: GetUser = async (request) => {
  const id = request.headers.get('x-test-user');
  return id ? { id, name: `${id}さん`, createdAt: Date.UTC(2026, 0, 1) } : null;
};

function call(
  path: string,
  options: {
    method?: string;
    user?: string;
    body?: unknown;
    origin?: string | null;
    admin?: boolean;
  } = {},
) {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (options.user) headers.set('x-test-user', options.user);
  if (options.origin !== null) headers.set('origin', options.origin ?? ORIGIN);
  if (options.admin) headers.set('authorization', `Bearer ${TOKEN}`);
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

async function addUser(id: string) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt") VALUES (?, ?, ?, 1, ?, ?)',
  )
    .bind(id, `${id}さん`, `${id}@example.invalid`, now, now)
    .run();
}

async function count(table: string): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM "${table}"`,
  ).first<{ n: number }>();
  return row?.n ?? 0;
}

async function postReview(user: string, spotId: string, body = '座りやすい') {
  const res = await call('/api/reviews', {
    method: 'POST',
    user,
    body: { spotId, body },
  });
  return {
    status: res.status,
    id: ((await res.json()) as { review?: { id: string } }).review?.id ?? '',
  };
}

async function publicReviews(spotId: string) {
  const res = await call(`/api/reviews?spotId=${spotId}`);
  return ((await res.json()) as { reviews: { id: string; body: string }[] })
    .reviews;
}

beforeEach(async () => {
  clearReviewsCache();
  clearLimits();
  env = {
    DB: createMigratedD1(),
    ASSETS: { fetch: async () => new Response('asset') },
    LESPOT_ADMIN_TOKEN: TOKEN,
  };
  for (const id of ['u1', 'u2', 'u3', 'u4']) await addUser(id);
});

describe('favorites API', () => {
  it('requires login and a same-origin write', async () => {
    expect((await call('/api/favorites')).status).toBe(401);
    expect(
      (
        await call('/api/favorites', {
          method: 'PUT',
          body: { add: ['a'] },
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await call('/api/favorites', {
          method: 'PUT',
          user: 'u1',
          origin: 'https://evil.example',
          body: { add: ['a'] },
        })
      ).status,
    ).toBe(403);
  });

  it('adds, removes and lists only the own favorites', async () => {
    const put = (user: string, body: unknown) =>
      call('/api/favorites', { method: 'PUT', user, body });
    const saved = await put('u1', { add: ['spot-a', 'spot-b', 'spot-a'] });
    expect(await saved.json()).toEqual({ spotIds: ['spot-a', 'spot-b'] });
    await put('u2', { add: ['spot-z'] });
    const after = await put('u1', { remove: ['spot-a'], add: ['spot-c'] });
    expect(((await after.json()) as { spotIds: string[] }).spotIds).toEqual([
      'spot-b',
      'spot-c',
    ]);
    const mine = await call('/api/favorites', { user: 'u1' });
    expect(((await mine.json()) as { spotIds: string[] }).spotIds).toEqual([
      'spot-b',
      'spot-c',
    ]);
  });

  it('rejects invalid ids and more than the limit', async () => {
    const put = (body: unknown) =>
      call('/api/favorites', { method: 'PUT', user: 'u1', body });
    expect((await put({ add: ['Bad Id'] })).status).toBe(400);
    expect((await put({ add: ['a'], extra: true })).status).toBe(400);
    const many = Array.from({ length: MAX_FAVORITES }, (_, i) => `s-${i}`);
    expect((await put({ add: many })).status).toBe(200);
    expect((await put({ add: ['one-more'] })).status).toBe(409);
    expect(await count('favorites')).toBe(MAX_FAVORITES);
  });
});

describe('favorites limits', () => {
  it('returns the list in saved order and stops adding and removing in a loop', async () => {
    const put = (body: unknown, user = 'u1') =>
      call('/api/favorites', { method: 'PUT', user, body });
    await put({ add: ['spot-z'] });
    const res = await put({ add: ['spot-b', 'spot-a'], remove: ['none'] });
    expect(await res.json()).toEqual({
      spotIds: ['spot-z', 'spot-a', 'spot-b'],
    });
    // 保存されている中身は同じ（テストでは保存の時刻が同じになるため、並びは比べない）
    const listed = (await (
      await call('/api/favorites', { user: 'u1' })
    ).json()) as { spotIds: string[] };
    expect([...listed.spotIds].sort()).toEqual(['spot-a', 'spot-b', 'spot-z']);

    const many = Array.from({ length: 150 }, (_, i) => `bulk-${i}`);
    let last = 200;
    for (let used = 4; used + 150 <= MAX_FAVORITE_CHANGES_PER_HOUR; used += 150)
      last = (await put(used % 300 < 150 ? { add: many } : { remove: many }))
        .status;
    expect(last).toBe(200);
    expect((await put({ add: many })).status).toBe(429);
    expect((await put({ add: ['spot-c'] }, 'u2')).status).toBe(200);
  });

  describe('per hour', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('stops at the hourly total and allows saving again one hour after the first save', async () => {
      // Date だけを差し替える（タイマーまで止めると D1 の非同期処理が進まないおそれがある）
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-12T03:00:00.000Z'));
      const put = (body: unknown) =>
        call('/api/favorites', { method: 'PUT', user: 'u1', body });
      const many = Array.from({ length: 150 }, (_, i) => `bulk-${i}`);
      for (
        let used = 0;
        used + 150 <= MAX_FAVORITE_CHANGES_PER_HOUR;
        used += 150
      )
        expect(
          (await put(used % 300 < 150 ? { add: many } : { remove: many }))
            .status,
        ).toBe(200);
      expect((await put({ add: ['spot-a'] })).status).toBe(429);

      vi.advanceTimersByTime(HOUR_MS - 1);
      expect((await put({ add: ['spot-a'] })).status).toBe(429);

      vi.advanceTimersByTime(1);
      const res = await put({ add: ['spot-a'] });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ spotIds: ['spot-a'] });
    });
  });
});

describe('reviews API', () => {
  it('lets anyone read, but only logged-in users write', async () => {
    expect(
      (
        await call('/api/reviews', {
          method: 'POST',
          body: { spotId: 'spot-a', body: 'x' },
        })
      ).status,
    ).toBe(401);
    const posted = await postReview('u1', 'spot-a', '  屋根があって休めた  ');
    expect(posted.status).toBe(201);
    const res = await call('/api/reviews?spotId=spot-a');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({
      reviews: [
        {
          id: posted.id,
          authorName: 'u1さん',
          body: '屋根があって休めた',
          createdAt: expect.any(String) as string,
        },
      ],
    });
    // 利用者のIDやメールは返さない
    expect(text).not.toContain('"u1"');
    expect(text).not.toContain('example.invalid');
    expect((await call('/api/reviews?spotId=Bad Id')).status).toBe(400);
  });

  it('limits length, one review per spot, and reviews per hour', async () => {
    expect((await postReview('u1', 'spot-a', '   ')).status).toBe(400);
    expect((await postReview('u1', 'spot-a', 'あ'.repeat(401))).status).toBe(
      400,
    );
    expect((await postReview('u1', 'spot-a', 'あ'.repeat(400))).status).toBe(
      201,
    );
    expect((await postReview('u1', 'spot-a')).status).toBe(409);
    for (const spot of ['b', 'c', 'd', 'e'])
      expect((await postReview('u1', `spot-${spot}`)).status).toBe(201);
    expect((await postReview('u1', 'spot-f')).status).toBe(429);
    // 1時間より前の投稿は数えない
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const earlier = await createReview(
      env.DB,
      { id: 'u2', name: 'u2さん' },
      { spotId: 'spot-a', body: '前の投稿' },
      old,
    );
    expect(earlier.ok).toBe(true);
    for (const spot of ['b', 'c', 'd', 'e', 'f'])
      expect((await postReview('u2', `spot-${spot}`)).status).toBe(201);
  });

  it('lets only the author delete a review', async () => {
    const { id } = await postReview('u1', 'spot-a');
    const mine = await call('/api/reviews/mine', { user: 'u1' });
    expect(await mine.json()).toEqual({
      reviews: [{ id, spotId: 'spot-a', hidden: false }],
    });
    expect((await call('/api/reviews/mine')).status).toBe(401);
    const del = (user: string) =>
      call(`/api/reviews/${id}`, { method: 'DELETE', user });
    expect((await del('u2')).status).toBe(404);
    expect(await publicReviews('spot-a')).toHaveLength(1);
    expect((await del('u1')).status).toBe(200);
    expect(await publicReviews('spot-a')).toHaveLength(0);
  });

  it('hides a review after three different reporters, not counting repeats or the author', async () => {
    const { id } = await postReview('u1', 'spot-a');
    const report = (user: string) =>
      call(`/api/reviews/${id}/report`, { method: 'POST', user });
    expect((await report('u1')).status).toBe(404);
    expect((await report('u2')).status).toBe(200);
    expect((await report('u2')).status).toBe(200);
    expect((await report('u3')).status).toBe(200);
    expect(await publicReviews('spot-a')).toHaveLength(1);
    expect((await report('u4')).status).toBe(200);
    expect(await publicReviews('spot-a')).toHaveLength(0);
    expect(await count('review_reports')).toBe(3);
    // 非公開にされた口コミも、本人には分かり、本人が消せる
    const mine = await call('/api/reviews/mine', { user: 'u1' });
    expect(await mine.json()).toEqual({
      reviews: [{ id, spotId: 'spot-a', hidden: true }],
    });
    expect(
      (await call(`/api/reviews/${id}`, { method: 'DELETE', user: 'u1' }))
        .status,
    ).toBe(200);
    expect(await count('reviews')).toBe(0);
  });

  it('stops posting and deleting in a loop', async () => {
    for (let i = 0; i < MAX_REVIEW_POSTS_PER_HOUR; i++) {
      const { status, id } = await postReview('u1', 'spot-a');
      expect(status).toBe(201);
      await call(`/api/reviews/${id}`, { method: 'DELETE', user: 'u1' });
    }
    expect((await postReview('u1', 'spot-a')).status).toBe(429);
    // ほかの利用者には影響しない
    expect((await postReview('u2', 'spot-a')).status).toBe(201);
  });

  it('lets the operator review reports, restore, hide and delete', async () => {
    const { id } = await postReview('u1', 'spot-a');
    await postReview('u2', 'spot-b');
    await call(`/api/reviews/${id}/report`, { method: 'POST', user: 'u2' });
    expect((await call('/api/admin/reviews')).status).toBe(401);
    const list = await call('/api/admin/reviews', { admin: true });
    const { reviews } = (await list.json()) as {
      reviews: { id: string; reports: number; status: string }[];
    };
    expect(reviews).toEqual([
      expect.objectContaining({ id, reports: 1, status: 'visible' }),
    ]);
    const put = (status: string, origin?: string) =>
      call(`/api/admin/reviews/${id}`, {
        method: 'PUT',
        admin: true,
        body: { status },
        ...(origin ? { origin } : {}),
      });
    expect((await put('hidden', 'https://evil.example')).status).toBe(403);
    expect((await put('gone')).status).toBe(400);
    expect((await put('hidden')).status).toBe(200);
    expect(await publicReviews('spot-a')).toHaveLength(0);
    expect((await put('visible')).status).toBe(200);
    expect(await publicReviews('spot-a')).toHaveLength(1);
    expect(await count('review_reports')).toBe(0);
    const del = await call(`/api/admin/reviews/${id}`, {
      method: 'DELETE',
      admin: true,
    });
    expect(del.status).toBe(200);
    expect(await count('reviews')).toBe(1);
  });
});

describe('account deletion', () => {
  it('removes the account and everything the user created', async () => {
    const now = new Date().toISOString();
    await env.DB.prepare(
      'INSERT INTO "session" ("id", "expiresAt", "token", "createdAt", "updatedAt", "userId") VALUES (?, ?, ?, ?, ?, ?)',
    )
      .bind('s1', now, 'token-1', now, now, 'u1')
      .run();
    await env.DB.prepare(
      'INSERT INTO "account" ("id", "accountId", "providerId", "userId", "createdAt", "updatedAt") VALUES (?, ?, ?, ?, ?, ?)',
    )
      .bind('a1', 'google-sub', 'google', 'u1', now, now)
      .run();
    await call('/api/favorites', {
      method: 'PUT',
      user: 'u1',
      body: { add: ['spot-a'] },
    });
    await call('/api/favorites', {
      method: 'PUT',
      user: 'u2',
      body: { add: ['spot-a'] },
    });
    const mine = await postReview('u1', 'spot-a');
    const others = await postReview('u2', 'spot-a');
    await call(`/api/reviews/${others.id}/report`, {
      method: 'POST',
      user: 'u1',
    });
    await call(`/api/reviews/${mine.id}/report`, {
      method: 'POST',
      user: 'u2',
    });

    expect((await call('/api/account', { method: 'DELETE' })).status).toBe(401);
    expect(
      (
        await call('/api/account', {
          method: 'DELETE',
          user: 'u1',
          origin: null,
        })
      ).status,
    ).toBe(403);
    const res = await call('/api/account', { method: 'DELETE', user: 'u1' });
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().join('\n')).toContain(
      '__Secure-better-auth.session_token=; Max-Age=0',
    );

    const left = async (sql: string) =>
      (await env.DB.prepare(sql).bind('u1').first<{ n: number }>())?.n;
    expect(await left('SELECT COUNT(*) AS n FROM "user" WHERE "id" = ?')).toBe(
      0,
    );
    expect(
      await left('SELECT COUNT(*) AS n FROM "session" WHERE "userId" = ?'),
    ).toBe(0);
    expect(
      await left('SELECT COUNT(*) AS n FROM "account" WHERE "userId" = ?'),
    ).toBe(0);
    expect(
      await left('SELECT COUNT(*) AS n FROM favorites WHERE user_id = ?'),
    ).toBe(0);
    expect(
      await left('SELECT COUNT(*) AS n FROM reviews WHERE user_id = ?'),
    ).toBe(0);
    expect(await count('review_reports')).toBe(0);
    // ほかの人のデータは残る
    expect(await count('favorites')).toBe(1);
    expect((await publicReviews('spot-a')).map((r) => r.id)).toEqual([
      others.id,
    ]);
  });
});

describe('routing', () => {
  it('404s unknown paths and 405s unsupported methods', async () => {
    expect((await call('/api/reviews/not-an-id', { user: 'u1' })).status).toBe(
      404,
    );
    expect((await call('/api/favorites', { method: 'DELETE' })).status).toBe(
      405,
    );
    expect((await call('/api/account')).status).toBe(405);
  });
});
