// @vitest-environment node
// 作成から24時間未満のアカウントは、投稿の確認・報告と口コミの通報ができない（要件書6章、2026-12-12）
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MIN_ACCOUNT_AGE_HOURS,
  NEW_ACCOUNT_MESSAGE,
  accountCreatedAtMs,
  accountOldEnough,
} from '../src/lib/userContentRules';
import type { D1Database, Env } from '../worker/d1';
import { handleRequest } from '../worker/index';
import { clearLimits } from '../worker/limiter';
import { getSessionUser, type GetUser } from '../worker/session';
import {
  MAX_SUBMISSION_VOTES_PER_HOUR,
  clearSubmissionsCache,
} from '../worker/submissions';
import { MAX_REPORTS_PER_HOUR } from '../worker/userContent';
import { clearReviewsCache } from '../worker/userApi';
import { createMigratedD1 } from './helpers/migratedD1';

const ORIGIN = 'https://lespot.example';
const NOW = Date.UTC(2026, 11, 12, 12, 0, 0);
const MINUTE = 60 * 1000;
const DAY = MIN_ACCOUNT_AGE_HOURS * 60 * MINUTE;

/** 利用者ごとの作成日時（ミリ秒）。null は「作成日時が分からない」 */
const createdAtOf = new Map<string, number | null>();
let env: Env;

const getUser: GetUser = async (request) => {
  const id = request.headers.get('x-test-user');
  if (!id) return null;
  return { id, name: `${id}さん`, createdAt: createdAtOf.get(id) ?? null };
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

async function addUser(id: string, createdAt: number | null) {
  createdAtOf.set(id, createdAt);
  const iso = new Date(NOW).toISOString();
  await env.DB.prepare(
    'INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt") VALUES (?, ?, ?, 1, ?, ?)',
  )
    .bind(id, `${id}さん`, `${id}@example.invalid`, iso, iso)
    .run();
}

async function count(table: string): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM "${table}"`,
  ).first<{ n: number }>();
  return row?.n ?? 0;
}

async function statusOf(id: string): Promise<string | undefined> {
  const row = await env.DB.prepare(
    'SELECT status FROM submissions WHERE id = ?',
  )
    .bind(id)
    .first<{ status: string }>();
  return row?.status;
}

async function submit(user: string): Promise<string> {
  const res = await call('/api/submissions', {
    method: 'POST',
    user,
    body: {
      name: '久屋大通公園のベンチ',
      category: 'rest',
      lat: 35.1731,
      lon: 136.9086,
    },
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { submission: { id: string } }).submission.id;
}

async function postReview(user: string): Promise<string> {
  const res = await call('/api/reviews', {
    method: 'POST',
    user,
    body: { spotId: 'spot-a', body: '座りやすい' },
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { review: { id: string } }).review.id;
}

const confirm = (user: string, id: string) =>
  call(`/api/submissions/${id}/confirm`, { method: 'POST', user });
const reportSubmission = (user: string, id: string) =>
  call(`/api/submissions/${id}/report`, { method: 'POST', user });
const reportReview = (user: string, id: string) =>
  call(`/api/reviews/${id}/report`, { method: 'POST', user });

async function expectTooNew(res: Response) {
  expect(res.status).toBe(403);
  const body = (await res.json()) as { error: string };
  expect(body).toEqual({ error: NEW_ACCOUNT_MESSAGE });
  expect(body.error).toContain('24時間');
}

describe('accountOldEnough（判定の純粋関数）', () => {
  it('23時間59分は不可、24時間ちょうどと、それより前は可', () => {
    expect(accountOldEnough(NOW - DAY + MINUTE, NOW)).toBe(false);
    expect(accountOldEnough(NOW - DAY + 1, NOW)).toBe(false);
    expect(accountOldEnough(NOW - DAY, NOW)).toBe(true);
    expect(accountOldEnough(NOW - 30 * DAY, NOW)).toBe(true);
  });

  it('作成日時が無い・数でない・今より未来なら不可', () => {
    expect(accountOldEnough(null, NOW)).toBe(false);
    expect(accountOldEnough(undefined, NOW)).toBe(false);
    expect(accountOldEnough(Number.NaN, NOW)).toBe(false);
    expect(accountOldEnough(Number.POSITIVE_INFINITY, NOW)).toBe(false);
    expect(accountOldEnough(NOW + 1, NOW)).toBe(false);
    expect(accountOldEnough(NOW, NOW)).toBe(false);
  });

  it('文に時間の定数が入る', () => {
    expect(NEW_ACCOUNT_MESSAGE).toContain(`${MIN_ACCOUNT_AGE_HOURS}時間`);
  });
});

describe('accountCreatedAtMs（作成日時の形式）', () => {
  const ms = Date.UTC(2026, 11, 1, 3, 4, 5, 678);
  const seconds = Date.UTC(2026, 11, 1, 3, 4, 5);

  it('D1 の ISO 文字列（Better Auth が保存する形）と Date を読む', () => {
    expect(accountCreatedAtMs('2026-12-01T03:04:05.678Z')).toBe(ms);
    expect(accountCreatedAtMs(new Date(ms))).toBe(ms);
    expect(accountCreatedAtMs('2026-12-01T12:04:05.678+09:00')).toBe(ms);
    expect(accountCreatedAtMs(' 2026-12-01T03:04:05Z ')).toBe(seconds);
  });

  it('ミリ秒・秒の数と、数の文字列を読む', () => {
    expect(accountCreatedAtMs(ms)).toBe(ms);
    expect(accountCreatedAtMs(seconds / 1000)).toBe(seconds);
    expect(accountCreatedAtMs(String(ms))).toBe(ms);
    expect(accountCreatedAtMs(String(seconds / 1000))).toBe(seconds);
  });

  it('SQLite の datetime() の形（タイムゾーンなし）は UTC として読む', () => {
    expect(accountCreatedAtMs('2026-12-01 03:04:05')).toBe(seconds);
    expect(accountCreatedAtMs('2026-12-01 03:04:05.678')).toBe(ms);
  });

  it('読めない値は null', () => {
    for (const value of [
      null,
      undefined,
      '',
      'abc',
      '2026-12-01',
      '2026/12/01 03:04:05',
      '2026-13-45T99:99:99Z',
      0,
      -1,
      Number.NaN,
      new Date(Number.NaN),
      {},
      [ms],
      true,
    ])
      expect(accountCreatedAtMs(value)).toBeNull();
  });
});

describe('確認・報告・通報の API と作成からの時間', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    clearLimits();
    clearSubmissionsCache();
    clearReviewsCache();
    createdAtOf.clear();
    env = {
      DB: createMigratedD1(),
      ASSETS: { fetch: async () => new Response('asset') },
    };
    await addUser('author', NOW - 30 * DAY);
    await addUser('old1', NOW - DAY);
    await addUser('old2', NOW - 2 * DAY);
    await addUser('old3', NOW - 3 * DAY);
    await addUser('new', NOW - DAY + MINUTE);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('1. 23時間59分のアカウントは、確認・報告・口コミの通報が 403 で、票も状態も変わらない', async () => {
    const id = await submit('author');
    const reviewId = await postReview('author');

    await expectTooNew(await confirm('new', id));
    await expectTooNew(await reportSubmission('new', id));
    await expectTooNew(await reportReview('new', reviewId));

    expect(await count('submission_votes')).toBe(0);
    expect(await count('review_reports')).toBe(0);
    expect(await statusOf(id)).toBe('pending');
  });

  it('2. 24時間ちょうど以上のアカウントは、今と同じ 200 と応答の形', async () => {
    const id = await submit('author');
    const reviewId = await postReview('author');

    const confirmed = await confirm('old1', id);
    expect(confirmed.status).toBe(200);
    expect(await confirmed.json()).toEqual({
      ok: true,
      status: 'pending',
      confirms: 1,
    });
    const reported = await reportSubmission('old2', id);
    expect(reported.status).toBe(200);
    expect(await reported.json()).toEqual({
      ok: true,
      status: 'pending',
      confirms: 1,
    });
    const reviewReported = await reportReview('old1', reviewId);
    expect(reviewReported.status).toBe(200);
    expect(await reviewReported.json()).toEqual({ ok: true });
    expect(await count('submission_votes')).toBe(2);
    expect(await count('review_reports')).toBe(1);
  });

  it('2b. 23時間59分のアカウントも、1分たって24時間になると確認できる', async () => {
    const id = await submit('author');
    await expectTooNew(await confirm('new', id));
    vi.setSystemTime(NOW + MINUTE);
    expect((await confirm('new', id)).status).toBe(200);
  });

  it('3. 作成日時が無い・今より未来のアカウントは 403', async () => {
    await addUser('unknown', null);
    await addUser('future', NOW + MINUTE);
    const id = await submit('author');
    const reviewId = await postReview('author');

    for (const user of ['unknown', 'future']) {
      await expectTooNew(await confirm(user, id));
      await expectTooNew(await reportSubmission(user, id));
      await expectTooNew(await reportReview(user, reviewId));
    }
    expect(await count('submission_votes')).toBe(0);
    expect(await count('review_reports')).toBe(0);
  });

  it('4. 投稿・口コミの投稿・お気に入り・取り消しは、作成直後のアカウントでも今と同じに通る', async () => {
    await addUser('fresh', NOW);
    const id = await submit('fresh');
    const reviewId = await postReview('fresh');
    const favorites = await call('/api/favorites', {
      method: 'PUT',
      user: 'fresh',
      body: { add: ['spot-a'] },
    });
    expect(favorites.status).toBe(200);
    expect(await favorites.json()).toEqual({ spotIds: ['spot-a'] });
    expect(
      (
        await call(`/api/reviews/${reviewId}`, {
          method: 'DELETE',
          user: 'fresh',
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(`/api/submissions/${id}`, {
          method: 'DELETE',
          user: 'fresh',
        })
      ).status,
    ).toBe(200);
  });

  it('5. 断った要求は回数制限の枠を使わない', async () => {
    const id = await submit('author');
    const reviewId = await postReview('author');
    const tries = Math.max(MAX_SUBMISSION_VOTES_PER_HOUR, MAX_REPORTS_PER_HOUR);
    for (let i = 0; i <= tries; i += 1) {
      expect((await confirm('new', id)).status).toBe(403);
      expect((await reportReview('new', reviewId)).status).toBe(403);
    }
    // 同じ1時間の窓のうちに24時間に達しても、枠が残っている（429 にならない）
    vi.setSystemTime(NOW + MINUTE);
    expect((await confirm('new', id)).status).toBe(200);
    expect((await reportReview('new', reviewId)).status).toBe(200);
  });

  it('投稿者本人：作成直後なら作成からの時間の 403、24時間たっていれば今と同じ「自分の投稿」の 403', async () => {
    await addUser('freshAuthor', NOW - MINUTE);
    const fresh = await submit('freshAuthor');
    await expectTooNew(await confirm('freshAuthor', fresh));

    const own = await confirm('author', await submit('author'));
    expect(own.status).toBe(403);
    expect(await own.json()).toEqual({
      error: '自分の投稿は確認・報告できません',
    });
    // 自分の口コミの通報は今と同じ 404
    expect(
      (await reportReview('author', await postReview('author'))).status,
    ).toBe(404);
  });

  it('既存の票は残り、数えられ続ける（新しいアカウントが入れた過去の票を含む）', async () => {
    const id = await submit('author');
    const reviewId = await postReview('author');
    // 決まりができる前に、作成直後のアカウントが入れた票（D1 に残っているもの）
    const before = new Date(NOW - DAY).toISOString();
    await env.DB.prepare(
      "INSERT INTO submission_votes (submission_id, user_id, kind, created_at) VALUES (?, 'new', 'confirm', ?)",
    )
      .bind(id, before)
      .run();
    await env.DB.prepare(
      "INSERT INTO review_reports (review_id, user_id, created_at) VALUES (?, 'new', ?)",
    )
      .bind(reviewId, before)
      .run();

    const second = await confirm('old1', id);
    expect(await second.json()).toEqual({
      ok: true,
      status: 'pending',
      confirms: 2,
    });
    const third = await confirm('old2', id);
    expect(await third.json()).toEqual({
      ok: true,
      status: 'published',
      confirms: 3,
    });
    expect(await count('submission_votes')).toBe(3);

    expect((await reportReview('old1', reviewId)).status).toBe(200);
    expect((await reportReview('old2', reviewId)).status).toBe(200);
    expect(await count('review_reports')).toBe(3);
    const reviews = await call('/api/reviews?spotId=spot-a');
    expect(await reviews.json()).toEqual({ reviews: [] });
  });
});

describe('getSessionUser の作成日時', () => {
  const SECRET = 'test-secret-0123456789abcdef0123456789';
  const authEnv = (DB: D1Database): Env => ({
    DB,
    ASSETS: { fetch: async () => new Response('asset') },
    BETTER_AUTH_SECRET: SECRET,
    BETTER_AUTH_URL: ORIGIN,
    GOOGLE_CLIENT_ID: 'google-client',
    GOOGLE_CLIENT_SECRET: 'google-secret',
  });

  /** Better Auth と同じ形（トークン.HMAC-SHA256 の base64）で署名したセッション Cookie */
  async function sessionCookie(token: string): Promise<string> {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(SECRET),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const signature = await crypto.subtle.sign(
      'HMAC',
      key,
      new TextEncoder().encode(token),
    );
    const base64 = btoa(String.fromCharCode(...new Uint8Array(signature)));
    return `__Secure-better-auth.session_token=${encodeURIComponent(`${token}.${base64}`)}`;
  }

  it.each([true, false])(
    'D1 の user.createdAt（ISO 文字列）をミリ秒で返す（fresh: %s）',
    async (fresh) => {
      const db = createMigratedD1();
      const created = '2026-11-01T09:30:00.000Z';
      const now = new Date().toISOString();
      const expires = new Date(Date.now() + DAY).toISOString();
      await db
        .prepare(
          'INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt") VALUES (?, ?, ?, 1, ?, ?)',
        )
        .bind('u1', 'テスト', 'u1@example.invalid', created, now)
        .run();
      await db
        .prepare(
          'INSERT INTO "session" ("id", "expiresAt", "token", "createdAt", "updatedAt", "userId") VALUES (?, ?, ?, ?, ?, ?)',
        )
        .bind('s1', expires, 'token-1', now, now, 'u1')
        .run();

      const user = await getSessionUser(
        new Request(`${ORIGIN}/api/favorites`, {
          headers: { cookie: await sessionCookie('token-1') },
        }),
        authEnv(db),
        { fresh },
      );

      expect(user).toEqual({
        id: 'u1',
        name: 'テスト',
        createdAt: Date.parse(created),
      });
    },
  );
});
