// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_FAVORITES,
  MAX_REVIEW_LENGTH,
  storedAuthorName,
  trimAuthorName,
} from '../src/lib/userContentRules';
import type { Env } from '../worker/d1';
import { handleRequest } from '../worker/index';
import { clearLimits } from '../worker/limiter';
import type { GetUser } from '../worker/session';
import { clearReviewsCache } from '../worker/userApi';
import { createMigratedD1 } from './helpers/migratedD1';

// 共通の決まりをまとめる前と、境界の判定が変わっていないこと（Worker 側）。
// 変えてよいのは「先頭が - のスポット ID を断る」だけ。

const ORIGIN = 'https://lespot.example';
let env: Env;

/** まとめる前に Worker と画面が使っていた、ゆるい形 */
const OLD_LOOSE_ID = /^[a-z0-9-]{1,64}$/;
/** まとめる前の、投稿者名の整え方 */
const oldStoredName = (name: string) => name.trim().slice(0, 40) || '利用者';

const BOUNDARY_IDS = [
  'a',
  '0',
  'a'.repeat(64),
  'a'.repeat(65),
  `a${'-'.repeat(63)}`,
  `a${'-'.repeat(64)}`,
  'a-',
  'a--b',
  'spot-a',
  'A',
  'Spot-a',
  'a_b',
  'a b',
  'a\n',
  'ａ',
  '',
  '-',
  '-a',
  '--',
  `-${'a'.repeat(63)}`,
];

/** 意図した変更（先頭の - を断る）を入れたあとの、あるべき判定 */
const shouldPass = (id: string) => OLD_LOOSE_ID.test(id) && !id.startsWith('-');

function call(
  path: string,
  options: { method?: string; user?: string; name?: string; body?: unknown },
) {
  const getUser: GetUser = async () =>
    options.user
      ? { id: options.user, name: options.name ?? `${options.user}さん` }
      : null;
  return handleRequest(
    new Request(`${ORIGIN}${path}`, {
      method: options.method ?? 'GET',
      headers: { 'content-type': 'application/json', origin: ORIGIN },
      ...(options.body !== undefined
        ? { body: JSON.stringify(options.body) }
        : {}),
    }),
    env,
    getUser,
  );
}

async function addUser(id: string): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO "user" ("id", "name", "email", "emailVerified", "createdAt", "updatedAt") VALUES (?, ?, ?, 1, ?, ?)',
  )
    .bind(id, `${id}さん`, `${id}@example.invalid`, now, now)
    .run();
}

beforeEach(async () => {
  env = {
    DB: createMigratedD1(),
    ASSETS: { fetch: async () => new Response('asset') },
    LESPOT_ADMIN_TOKEN: 'test-admin-token',
  };
  clearLimits();
  clearReviewsCache();
  await addUser('u1');
});

describe('spot id at the edges', () => {
  it('lists the ids that are expected to pass', () => {
    expect(BOUNDARY_IDS.filter(shouldPass)).toEqual([
      'a',
      '0',
      'a'.repeat(64),
      `a${'-'.repeat(63)}`,
      'a-',
      'a--b',
      'spot-a',
    ]);
  });

  it.each(BOUNDARY_IDS.map((id) => [JSON.stringify(id).slice(0, 24), id]))(
    'judges %s the same as before in favorites (add and remove)',
    async (_label, id) => {
      const add = await call('/api/favorites', {
        method: 'PUT',
        user: 'u1',
        body: { add: [id] },
      });
      expect(add.status).toBe(shouldPass(id) ? 200 : 400);
      expect(await add.json()).toEqual(
        shouldPass(id) ? { spotIds: [id] } : { error: '入力内容が不正です' },
      );
      const remove = await call('/api/favorites', {
        method: 'PUT',
        user: 'u1',
        body: { remove: [id] },
      });
      expect(remove.status).toBe(shouldPass(id) ? 200 : 400);
      expect(await remove.json()).toEqual(
        shouldPass(id) ? { spotIds: [] } : { error: '入力内容が不正です' },
      );
    },
  );

  it.each(BOUNDARY_IDS.map((id) => [JSON.stringify(id).slice(0, 24), id]))(
    'judges %s the same as before in reviews (read and post)',
    async (_label, id) => {
      const read = await call(
        `/api/reviews?spotId=${encodeURIComponent(id)}`,
        {},
      );
      expect(read.status).toBe(shouldPass(id) ? 200 : 400);
      const post = await call('/api/reviews', {
        method: 'POST',
        user: 'u1',
        body: { spotId: id, body: '座りやすい' },
      });
      expect(post.status).toBe(shouldPass(id) ? 201 : 400);
      const saved = await env.DB.prepare('SELECT spot_id FROM reviews').all<{
        spot_id: string;
      }>();
      expect(saved.results.map((row) => row.spot_id)).toEqual(
        shouldPass(id) ? [id] : [],
      );
    },
  );

  it('rejects a read without spotId', async () => {
    expect((await call('/api/reviews', {})).status).toBe(400);
  });

  it('rejects the whole change when one id among good ones starts with a hyphen', async () => {
    const res = await call('/api/favorites', {
      method: 'PUT',
      user: 'u1',
      body: { add: ['spot-a', '-a', 'spot-b'] },
    });
    expect(res.status).toBe(400);
    const listed = await call('/api/favorites', { user: 'u1' });
    expect(await listed.json()).toEqual({ spotIds: [] });
  });
});

describe('favorites limit', () => {
  const ids = (count: number, prefix = 's') =>
    Array.from({ length: count }, (_, i) => `${prefix}-${i}`);
  const put = (body: unknown) =>
    call('/api/favorites', { method: 'PUT', user: 'u1', body });
  const count = async () =>
    (
      await env.DB.prepare('SELECT COUNT(*) AS n FROM favorites').first<{
        n: number;
      }>()
    )?.n;

  it('saves exactly the limit and answers 409 to one more', async () => {
    const full = await put({ add: ids(MAX_FAVORITES) });
    expect(full.status).toBe(200);
    expect(((await full.json()) as { spotIds: string[] }).spotIds).toHaveLength(
      200,
    );
    const more = await put({ add: ['one-more'] });
    expect(more.status).toBe(409);
    expect(await more.json()).toEqual({
      error: '保存できる件数の上限を超えています',
    });
    expect(await count()).toBe(200);
    // すでに保存してある ID をもう一度足すのは、件数が増えないので断らない
    expect((await put({ add: ['s-0'] })).status).toBe(200);
    // 1件外せば、1件足せる
    expect((await put({ remove: ['s-0'], add: ['one-more'] })).status).toBe(
      200,
    );
    expect(await count()).toBe(200);
  });

  it('answers 409 when 199 are saved and two are added', async () => {
    expect((await put({ add: ids(MAX_FAVORITES - 1) })).status).toBe(200);
    expect((await put({ add: ['x-1', 'x-2'] })).status).toBe(409);
    expect(await count()).toBe(199);
    expect((await put({ add: ['x-1'] })).status).toBe(200);
    expect(await count()).toBe(200);
  });

  it('answers 400 to a list longer than the limit in one request', async () => {
    const add = await put({ add: ids(MAX_FAVORITES + 1) });
    expect(add.status).toBe(400);
    expect(await add.json()).toEqual({ error: '入力内容が不正です' });
    expect((await put({ remove: ids(MAX_FAVORITES + 1) })).status).toBe(400);
    expect((await put({ remove: ids(MAX_FAVORITES) })).status).toBe(200);
    expect(await count()).toBe(0);
  });
});

describe('review length', () => {
  const post = (spotId: string, body: string) =>
    call('/api/reviews', {
      method: 'POST',
      user: 'u1',
      body: { spotId, body },
    });

  it('counts the length after trimming, one emoji as one character', async () => {
    // 前後の空白は数えない
    const padded = await post(
      'spot-a',
      `  ${'あ'.repeat(MAX_REVIEW_LENGTH)}\n`,
    );
    expect(padded.status).toBe(201);
    expect(
      ((await padded.json()) as { review: { body: string } }).review.body,
    ).toBe('あ'.repeat(400));
    expect((await post('spot-b', 'あ'.repeat(401))).status).toBe(400);
    // zod は絵文字1つを1文字と数える（まとめる前も同じ式 .max(400)。
    // 画面の入力欄の maxLength は2文字ぶんと数えるので、画面からは200個までしか入らない）
    expect((await post('spot-c', '😀'.repeat(MAX_REVIEW_LENGTH))).status).toBe(
      201,
    );
    expect(
      (await post('spot-d', '😀'.repeat(MAX_REVIEW_LENGTH + 1))).status,
    ).toBe(400);
    expect((await post('spot-e', '   ')).status).toBe(400);
    expect((await post('spot-f', '')).status).toBe(400);
  });
});

describe('author name at the edges', () => {
  const NAMES = [
    'ざき',
    '  ざき  ',
    '　ざき　',
    '\tざき\n',
    'ざ き',
    'あ'.repeat(39),
    'あ'.repeat(40),
    'あ'.repeat(41),
    `  ${'あ'.repeat(40)}  `,
    `  ${'あ'.repeat(41)}  `,
    // 40文字で切った末尾が空白になる名前（切ったあとは整え直さない）
    `${'あ'.repeat(39)} い`,
    '',
    ' ',
    '   ',
    '　',
    '\n\t',
    '😀'.repeat(20),
    '😀'.repeat(21),
    `  ${'😀'.repeat(21)}  `,
    // 40文字目がサロゲートペアの前半になる名前
    `a${'😀'.repeat(20)}`,
    '👨‍👩‍👧'.repeat(6),
  ];

  it.each(NAMES.map((name) => [JSON.stringify(name).slice(0, 30), name]))(
    'tidies %s the same as before',
    (_label, name) => {
      expect(storedAuthorName(name)).toBe(oldStoredName(name));
      expect(trimAuthorName(name)).toBe(name.trim().slice(0, 40));
      expect(storedAuthorName(name).length).toBeLessThanOrEqual(40);
      expect(storedAuthorName(name)).not.toBe('');
    },
  );

  it('pins the results that matter', () => {
    expect(storedAuthorName('あ'.repeat(40))).toBe('あ'.repeat(40));
    expect(storedAuthorName('あ'.repeat(41))).toBe('あ'.repeat(40));
    expect(storedAuthorName('  ざき  ')).toBe('ざき');
    expect(storedAuthorName('   ')).toBe('利用者');
    expect(storedAuthorName('')).toBe('利用者');
    expect(storedAuthorName('😀'.repeat(21))).toBe('😀'.repeat(20));
    expect(storedAuthorName(`${'あ'.repeat(39)} い`)).toBe(
      `${'あ'.repeat(39)} `,
    );
    // サロゲートペアの途中で切れる（まとめる前と同じ。直してはいない）
    expect(storedAuthorName(`a${'😀'.repeat(20)}`)).toBe(
      `a${'😀'.repeat(19)}\ud83d`,
    );
  });

  // 途中で切れたサロゲートは DB の層で別の文字になりうるので、ここでは整った名前だけを保存して比べる
  const WELL_FORMED = NAMES.filter((name) => name !== `a${'😀'.repeat(20)}`);

  it('saves the same name as before with a review and returns it', async () => {
    for (const [index, name] of WELL_FORMED.entries()) {
      const user = `n${index}`;
      await addUser(user);
      const res = await call('/api/reviews', {
        method: 'POST',
        user,
        name,
        body: { spotId: `spot-${index}`, body: '座りやすい' },
      });
      expect([name, res.status]).toEqual([name, 201]);
      expect(
        ((await res.json()) as { review: { authorName: string } }).review
          .authorName,
      ).toBe(oldStoredName(name));
      const row = await env.DB.prepare(
        'SELECT author_name FROM reviews WHERE user_id = ?',
      )
        .bind(user)
        .first<{ author_name: string }>();
      expect([name, row?.author_name]).toEqual([name, oldStoredName(name)]);
    }
  });

  it('saves the same name as before with a submission', async () => {
    for (const [index, name] of WELL_FORMED.entries()) {
      const user = `m${index}`;
      await addUser(user);
      const res = await call('/api/submissions', {
        method: 'POST',
        user,
        name,
        body: {
          name: `架空テスト用のベンチ${index}`,
          category: 'rest',
          lat: 35.17 + index * 0.001,
          lon: 136.9,
          cost: 'unknown',
          note: '',
        },
      });
      expect([name, res.status]).toEqual([name, 201]);
      const row = await env.DB.prepare(
        'SELECT author_name FROM submissions WHERE user_id = ?',
      )
        .bind(user)
        .first<{ author_name: string }>();
      expect([name, row?.author_name]).toEqual([name, oldStoredName(name)]);
    }
  });
});
