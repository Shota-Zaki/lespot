// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { handleRequest } from '../worker/index';
import type { Env } from '../worker/d1';
import type { GetUser } from '../worker/session';
import { clearLimits } from '../worker/limiter';
import {
  MAX_PENDING_PER_USER,
  MAX_PENDING_READS_PER_HOUR,
  MAX_SUBMISSION_DELETES_PER_HOUR,
  MAX_SUBMISSION_TRIES_PER_HOUR,
  MAX_SUBMISSIONS_PER_HOUR,
  OWN_LIST_LIMIT,
  PENDING_LIST_LIMIT,
  MAX_SUBMISSION_VOTES_PER_HOUR,
  clearSubmissionsCache,
  createSubmission,
} from '../worker/submissions';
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

const VALID = {
  name: '久屋大通公園のベンチ',
  category: 'rest',
  lat: 35.1731,
  lon: 136.9086,
  note: 'テレビ塔の南側',
};

async function submit(user: string, body: unknown = VALID) {
  const res = await call('/api/submissions', { method: 'POST', user, body });
  const data = (await res.json()) as { submission?: { id: string } };
  return { status: res.status, id: data.submission?.id ?? '' };
}

const confirm = (user: string, id: string) =>
  call(`/api/submissions/${id}/confirm`, { method: 'POST', user });
const report = (user: string, id: string) =>
  call(`/api/submissions/${id}/report`, { method: 'POST', user });

async function published() {
  const res = await call('/api/submissions');
  return ((await res.json()) as { submissions: { id: string }[] }).submissions;
}

async function pendingFor(user: string) {
  const res = await call('/api/submissions/pending', { user });
  return (
    (await res.json()) as {
      submissions: {
        id: string;
        status: string;
        mine: boolean;
        myVote: string | null;
        confirms: number;
      }[];
    }
  ).submissions;
}

async function statusOf(id: string): Promise<string | undefined> {
  const row = await env.DB.prepare(
    'SELECT status FROM submissions WHERE id = ?',
  )
    .bind(id)
    .first<{ status: string }>();
  return row?.status;
}

beforeEach(async () => {
  clearSubmissionsCache();
  clearLimits();
  env = {
    DB: createMigratedD1(),
    ASSETS: { fetch: async () => new Response('asset') },
    LESPOT_ADMIN_TOKEN: TOKEN,
  };
  for (const id of ['u1', 'u2', 'u3', 'u4', 'u5']) await addUser(id);
});

describe('posting a spot', () => {
  it('requires login and a same-origin write', async () => {
    expect((await submit('')).status).toBe(401);
    expect(
      (
        await call('/api/submissions', {
          method: 'POST',
          user: 'u1',
          origin: 'https://evil.example',
          body: VALID,
        })
      ).status,
    ).toBe(403);
    expect((await call('/api/submissions/pending')).status).toBe(401);
    expect(await count('submissions')).toBe(0);
  });

  it('saves a pending post with unknown cost by default and keeps it out of the public list', async () => {
    const posted = await call('/api/submissions', {
      method: 'POST',
      user: 'u1',
      body: { ...VALID, name: '  久屋大通公園のベンチ  ' },
    });
    expect(posted.status).toBe(201);
    expect(await posted.json()).toEqual({
      submission: {
        id: expect.any(String) as string,
        name: '久屋大通公園のベンチ',
        category: 'rest',
        lat: 35.1731,
        lon: 136.9086,
        cost: 'unknown',
        note: 'テレビ塔の南側',
        authorName: 'u1さん',
        publishedBy: null,
        status: 'pending',
        createdAt: expect.any(String) as string,
        mine: true,
        myVote: null,
        confirms: 0,
      },
    });
    expect(await published()).toEqual([]);
    const listed = await call('/api/submissions/pending', { user: 'u2' });
    expect(listed.headers.get('cache-control')).toBe('no-store');
    expect(
      ((await listed.json()) as { submissions: unknown[] }).submissions,
    ).toEqual([
      expect.objectContaining({ mine: false, myVote: null, confirms: 0 }),
    ]);
  });

  it('rejects places outside Nagoya, long text and unknown fields', async () => {
    const bad = async (change: Record<string, unknown>) =>
      (await submit('u1', { ...VALID, ...change })).status;
    expect(await bad({ lat: 35.6812, lon: 139.7671 })).toBe(400);
    expect(await bad({ lat: 34.79 })).toBe(400);
    expect(await bad({ lon: 137.31 })).toBe(400);
    expect(await bad({ lat: '35.17' })).toBe(400);
    expect(await bad({ name: '   ' })).toBe(400);
    expect(await bad({ name: 'あ'.repeat(61) })).toBe(400);
    expect(await bad({ note: 'あ'.repeat(201) })).toBe(400);
    expect(await bad({ category: 'hotel' })).toBe(400);
    expect(await bad({ cost: 'cheap' })).toBe(400);
    // 写真・URL・出典は受け付けない
    expect(await bad({ photoUrl: 'https://example.com/a.jpg' })).toBe(400);
    expect(await bad({ sourceUrl: 'https://example.com/' })).toBe(400);
    expect(await count('submissions')).toBe(0);
    expect(
      await bad({
        name: 'あ'.repeat(60),
        note: 'あ'.repeat(200),
        cost: 'free',
      }),
    ).toBe(201);
  });

  it('limits posts per hour and the number of pending posts', async () => {
    for (let i = 0; i < MAX_SUBMISSIONS_PER_HOUR; i++)
      expect((await submit('u1')).status).toBe(201);
    expect((await submit('u1')).status).toBe(429);
    // ほかの利用者には影響しない
    expect((await submit('u2')).status).toBe(201);

    // 確認待ちの上限は D1 の件数で数える
    for (let i = 0; i < MAX_PENDING_PER_USER; i++)
      await createSubmission(
        env.DB,
        { id: 'u3', name: 'u3さん' },
        { ...VALID, category: 'rest', cost: 'unknown' },
      );
    expect((await submit('u3')).status).toBe(409);
    expect(await count('submissions')).toBe(
      MAX_SUBMISSIONS_PER_HOUR + 1 + MAX_PENDING_PER_USER,
    );
  });

  it('does not use up the hourly posts when the pending limit turns a post away', async () => {
    const mine: string[] = [];
    for (let i = 0; i < MAX_PENDING_PER_USER; i++) {
      const created = await createSubmission(
        env.DB,
        { id: 'u1', name: 'u1さん' },
        { ...VALID, category: 'rest', cost: 'unknown' },
      );
      mine.push(created!.id);
    }
    // 上限で断られた回数は、1時間の投稿の件数（5件）に数えない
    for (let i = 0; i < MAX_SUBMISSIONS_PER_HOUR + 2; i++)
      expect((await submit('u1')).status).toBe(409);
    for (const id of mine.slice(0, MAX_SUBMISSIONS_PER_HOUR))
      await call(`/api/submissions/${id}`, { method: 'DELETE', user: 'u1' });
    for (let i = 0; i < MAX_SUBMISSIONS_PER_HOUR; i++)
      expect((await submit('u1')).status).toBe(201);
    expect((await submit('u1')).status).toBe(429);
  });
});

describe('trying to post over and over', () => {
  it('stops reading the database after too many tries, even when none was saved', async () => {
    for (let i = 0; i < MAX_PENDING_PER_USER; i++)
      await createSubmission(
        env.DB,
        { id: 'u1', name: 'u1さん' },
        { ...VALID, category: 'rest', cost: 'unknown' },
      );
    // 確認待ちの上限で断られ続ける（投稿の枠は使わない）が、試した回数は数える
    for (let i = 0; i < MAX_SUBMISSION_TRIES_PER_HOUR; i++)
      expect((await submit('u1')).status).toBe(409);
    expect((await submit('u1')).status).toBe(429);
    expect((await submit('u2')).status).toBe(201);
    expect(await count('submissions')).toBe(MAX_PENDING_PER_USER + 1);
  });
});

describe('the pending list', () => {
  /** created_at を1分ずつずらして、他人（u2）の確認待ちを count 件入れる。古い順のIDを返す */
  async function seedOthers(countOf: number): Promise<string[]> {
    const ids: string[] = [];
    for (let i = 0; i < countOf; i++) {
      const created = await createSubmission(
        env.DB,
        { id: `u${(i % 4) + 2}`, name: 'だれか' },
        { ...VALID, name: `他人の投稿${i}`, category: 'rest', cost: 'unknown' },
        new Date(Date.UTC(2026, 11, 1, 0, i)),
      );
      ids.push(created!.id);
    }
    return ids;
  }

  it('shows the longest-waiting posts of others first, so old ones are not buried', async () => {
    const ids = await seedOthers(PENDING_LIST_LIMIT + 1);
    const listed = await pendingFor('u1');
    expect(listed).toHaveLength(PENDING_LIST_LIMIT);
    // いちばん古い投稿が先頭。あふれるのは、いちばん新しい1件
    expect(listed.map((s) => s.id)).toEqual(ids.slice(0, PENDING_LIST_LIMIT));
    expect(listed.every((s) => !s.mine && s.status === 'pending')).toBe(true);
    // 51件目も、古いものが公開・取り消しで抜ければ出てくる
    await call(`/api/admin/submissions/${ids[0]}`, {
      method: 'POST',
      admin: true,
      body: { action: 'publish' },
    });
    expect((await pendingFor('u1')).map((s) => s.id)).toContain(
      ids[PENDING_LIST_LIMIT],
    );
  });

  it('always shows the own posts first, in any state, however many others wait', async () => {
    await seedOthers(PENDING_LIST_LIMIT + 5);
    const pending = await submit('u1');
    const shown = await submit('u1');
    const hidden = await submit('u1');
    const act = (id: string, action: string) =>
      call(`/api/admin/submissions/${id}`, {
        method: 'POST',
        admin: true,
        body: { action },
      });
    await act(shown.id, 'publish');
    await act(hidden.id, 'hide');

    const listed = await pendingFor('u1');
    const mine = listed.filter((s) => s.mine);
    expect(listed.slice(0, 3).every((s) => s.mine)).toBe(true);
    // 自分の投稿は、確認待ち・非公開が先、公開中が後（取り消したい確認待ちを埋もれさせない）
    expect(listed[2]!.id).toBe(shown.id);
    expect(
      Object.fromEntries(mine.map((s) => [s.id, s.status] as const)),
    ).toEqual({
      [pending.id]: 'pending',
      [shown.id]: 'published',
      [hidden.id]: 'hidden',
    });
    expect(listed).toHaveLength(3 + PENDING_LIST_LIMIT);
    // ほかの人から見ると、確認待ちの1件だけが（古い投稿のあとに）並ぶ
    const forOthers = await pendingFor('u4');
    expect(forOthers.some((s) => s.id === shown.id)).toBe(false);
    expect(forOthers.some((s) => s.id === hidden.id)).toBe(false);
  });

  it('mixes the own pending and hidden posts newest first, before the own public ones', async () => {
    /** u1 の投稿を、分 minute の日時で入れて status にする */
    async function own(minute: number, status: string): Promise<string> {
      const created = await createSubmission(
        env.DB,
        { id: 'u1', name: 'u1さん' },
        { ...VALID, category: 'rest', cost: 'unknown' },
        new Date(Date.UTC(2026, 11, 1, 0, minute)),
      );
      await env.DB.prepare('UPDATE submissions SET status = ? WHERE id = ?')
        .bind(status, created!.id)
        .run();
      return created!.id;
    }
    const hiddenOld = await own(0, 'hidden');
    const pendingOld = await own(1, 'pending');
    const hiddenNew = await own(2, 'hidden');
    const pendingNew = await own(3, 'pending');
    // 公開中は、確認待ち・非公開より新しくても後に並ぶ
    const shownNewest = await own(4, 'published');

    expect((await pendingFor('u1')).map((s) => s.id)).toEqual([
      pendingNew,
      hiddenNew,
      pendingOld,
      hiddenOld,
      shownNewest,
    ]);
  });

  it('returns at most OWN_LIST_LIMIT own pending and hidden posts, newest first', async () => {
    const ids: string[] = [];
    for (let i = 0; i < OWN_LIST_LIMIT + 2; i++) {
      const created = await createSubmission(
        env.DB,
        { id: 'u1', name: 'u1さん' },
        { ...VALID, category: 'rest', cost: 'unknown' },
        new Date(Date.UTC(2026, 11, 1, 0, i)),
      );
      // 確認待ちの上限に当たらないよう、最後の2件以外は非公開にする
      if (i < OWN_LIST_LIMIT)
        await env.DB.prepare(
          "UPDATE submissions SET status = 'hidden' WHERE id = ?",
        )
          .bind(created!.id)
          .run();
      ids.push(created!.id);
    }
    const listed = await pendingFor('u1');
    expect(listed.map((s) => s.id)).toEqual(
      ids.reverse().slice(0, OWN_LIST_LIMIT),
    );
    expect(listed.slice(0, 2).every((s) => s.status === 'pending')).toBe(true);
  });

  it('caps each own group at OWN_LIST_LIMIT without repeating a post across states', async () => {
    // 確認待ち・非公開・公開中を、時刻が入り混じるように入れる
    // （確認待ちは上限の20件、確認待ち＋非公開と公開中はそれぞれ50件を超える）
    const byStatus: Record<string, string[]> = {
      pending: [],
      hidden: [],
      published: [],
    };
    const order: { id: string; status: string; minute: number }[] = [];
    const plan: string[] = [];
    let pendingPlanned = 0;
    for (let i = 0; i < 125; i++) {
      if (i % 5 === 0 && pendingPlanned < MAX_PENDING_PER_USER) {
        pendingPlanned++;
        plan.push('pending');
      } else plan.push(i % 2 === 0 ? 'published' : 'hidden');
    }
    // 確認待ちの上限に当たらないよう、確認待ちは最後に入れる（日時は minute で決まる）
    const entries = [...plan.entries()].sort(
      ([, a], [, b]) => Number(a === 'pending') - Number(b === 'pending'),
    );
    for (const [minute, status] of entries) {
      const created = await createSubmission(
        env.DB,
        { id: 'u1', name: 'u1さん' },
        { ...VALID, category: 'rest', cost: 'unknown' },
        new Date(Date.UTC(2026, 11, 1, 0, minute)),
      );
      expect(created).not.toBeNull();
      if (status !== 'pending')
        await env.DB.prepare('UPDATE submissions SET status = ? WHERE id = ?')
          .bind(status, created!.id)
          .run();
      byStatus[status]!.push(created!.id);
      order.push({ id: created!.id, status, minute });
    }
    expect(byStatus.pending!.length).toBeLessThanOrEqual(MAX_PENDING_PER_USER);
    expect(byStatus.pending!.length + byStatus.hidden!.length).toBeGreaterThan(
      OWN_LIST_LIMIT,
    );
    expect(byStatus.published!.length).toBeGreaterThan(OWN_LIST_LIMIT);
    // ほかの人の確認待ちも1件ある
    await createSubmission(
      env.DB,
      { id: 'u2', name: 'u2さん' },
      { ...VALID, category: 'rest', cost: 'unknown' },
      new Date(Date.UTC(2026, 11, 2)),
    );

    const listed = await pendingFor('u1');
    const ids = listed.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    const newest = (statuses: string[]) =>
      order
        .filter((o) => statuses.includes(o.status))
        .sort((a, b) => b.minute - a.minute)
        .slice(0, OWN_LIST_LIMIT)
        .map((o) => o.id);
    expect(ids.slice(0, OWN_LIST_LIMIT)).toEqual(newest(['pending', 'hidden']));
    expect(ids.slice(OWN_LIST_LIMIT, OWN_LIST_LIMIT * 2)).toEqual(
      newest(['published']),
    );
    expect(listed.slice(OWN_LIST_LIMIT * 2)).toEqual([
      expect.objectContaining({ mine: false, status: 'pending' }),
    ]);
    expect(listed).toHaveLength(OWN_LIST_LIMIT * 2 + 1);
    // 状態は DB と同じ（状態ごとの問い合わせで取り違えない）
    for (const s of listed.filter((s) => s.mine))
      expect(byStatus[s.status]).toContain(s.id);
  });

  it('limits how often the list and cancelling can be used', async () => {
    for (let i = 0; i < MAX_PENDING_READS_PER_HOUR; i++)
      expect(
        (await call('/api/submissions/pending', { user: 'u1' })).status,
      ).toBe(200);
    expect(
      (await call('/api/submissions/pending', { user: 'u1' })).status,
    ).toBe(429);
    expect(
      (await call('/api/submissions/pending', { user: 'u2' })).status,
    ).toBe(200);

    const none = '00000000-0000-0000-0000-000000000000';
    const del = (user: string) =>
      call(`/api/submissions/${none}`, { method: 'DELETE', user });
    for (let i = 0; i < MAX_SUBMISSION_DELETES_PER_HOUR; i++)
      expect((await del('u1')).status).toBe(404);
    expect((await del('u1')).status).toBe(429);
    expect((await del('u2')).status).toBe(404);
  });
});

describe('confirming', () => {
  it('publishes on the third different account, not counting the author or repeats', async () => {
    const { id } = await submit('u1');
    // 本人の確認は受け付けない
    expect((await confirm('u1', id)).status).toBe(403);
    expect((await confirm('', id)).status).toBe(401);
    expect((await confirm('u2', id)).status).toBe(200);
    // 同じ人の2回目は数えない
    const again = await confirm('u2', id);
    expect(await again.json()).toEqual({
      ok: true,
      status: 'pending',
      confirms: 1,
    });
    expect((await confirm('u3', id)).status).toBe(200);
    expect(await count('submission_votes')).toBe(2);
    expect(await published()).toEqual([]);
    expect(await pendingFor('u2')).toEqual([
      expect.objectContaining({ id, myVote: 'confirm', confirms: 2 }),
    ]);

    const third = await confirm('u4', id);
    expect(await third.json()).toEqual({
      ok: true,
      status: 'published',
      confirms: 3,
    });
    // 公開一覧の使い回しは、公開された時点で消える
    expect((await published()).map((s) => s.id)).toEqual([id]);
    const row = await env.DB.prepare(
      'SELECT published_by, published_at FROM submissions WHERE id = ?',
    )
      .bind(id)
      .first<{ published_by: string; published_at: string }>();
    expect(row?.published_by).toBe('users');
    expect(row?.published_at).toEqual(expect.any(String));
    // 公開されたら、ほかの人の確認待ちからは消える。本人には状態つきで残る
    expect(await pendingFor('u5')).toEqual([]);
    expect(await pendingFor('u1')).toEqual([
      expect.objectContaining({ id, status: 'published', mine: true }),
    ]);
  });

  it('never returns account ids or emails in the public list', async () => {
    const { id } = await submit('u1');
    for (const user of ['u2', 'u3', 'u4']) await confirm(user, id);
    const res = await call('/api/submissions');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=60');
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({
      submissions: [
        {
          id,
          name: VALID.name,
          category: 'rest',
          lat: VALID.lat,
          lon: VALID.lon,
          cost: 'unknown',
          note: VALID.note,
          authorName: 'u1さん',
          publishedBy: 'users',
        },
      ],
    });
    expect(text).not.toContain('"u1"');
    expect(text).not.toContain('user_id');
    expect(text).not.toContain('userId');
    expect(text).not.toContain('example.invalid');
  });

  it('counts a changed vote once, on the side chosen last', async () => {
    const { id } = await submit('u1');
    await confirm('u2', id);
    await confirm('u3', id);
    // u2 が「間違っている」に変えると、確認は1件に戻る
    await report('u2', id);
    expect(await pendingFor('u2')).toEqual([
      expect.objectContaining({ id, myVote: 'wrong', confirms: 1 }),
    ]);
    await confirm('u4', id);
    expect(await statusOf(id)).toBe('pending');
    await confirm('u5', id);
    expect(await statusOf(id)).toBe('published');
    expect(await count('submission_votes')).toBe(4);
  });

  it('keeps a published post published when someone confirms it later', async () => {
    const { id } = await submit('u1');
    for (const user of ['u2', 'u3', 'u4']) await confirm(user, id);
    const later = await confirm('u5', id);
    expect(await later.json()).toEqual({
      ok: true,
      status: 'published',
      confirms: 4,
    });
    const row = await env.DB.prepare(
      'SELECT published_by FROM submissions WHERE id = ?',
    )
      .bind(id)
      .first<{ published_by: string }>();
    // 利用者の確認で公開されたまま（公開のしかたも変わらない）
    expect(row?.published_by).toBe('users');
    expect(await published()).toHaveLength(1);
  });

  it('limits confirms and reports per hour together', async () => {
    const { id } = await submit('u1');
    for (let i = 0; i < MAX_SUBMISSION_VOTES_PER_HOUR; i++)
      expect((await (i % 2 ? report : confirm)('u2', id)).status).toBe(200);
    expect((await confirm('u2', id)).status).toBe(429);
    expect((await report('u2', id)).status).toBe(429);
    expect((await confirm('u3', id)).status).toBe(200);
  });
});

describe('reporting', () => {
  it('hides a pending post after three different reporters', async () => {
    const { id } = await submit('u1');
    expect((await report('u1', id)).status).toBe(403);
    await report('u2', id);
    await report('u2', id);
    await report('u3', id);
    expect(await statusOf(id)).toBe('pending');
    const third = await report('u4', id);
    expect(((await third.json()) as { status: string }).status).toBe('hidden');
    expect(await pendingFor('u5')).toEqual([]);
    // 非公開になった投稿には票を入れられない。本人には分かり、取り消せる
    expect((await confirm('u5', id)).status).toBe(404);
    expect(await pendingFor('u1')).toEqual([
      expect.objectContaining({ id, status: 'hidden', mine: true }),
    ]);
  });

  it('hides a published post after three reports', async () => {
    const { id } = await submit('u1');
    await call(`/api/admin/submissions/${id}`, {
      method: 'POST',
      admin: true,
      body: { action: 'publish' },
    });
    expect(await published()).toHaveLength(1);
    await report('u2', id);
    await report('u3', id);
    expect(await published()).toHaveLength(1);
    await report('u4', id);
    expect(await published()).toHaveLength(0);
    expect(await statusOf(id)).toBe('hidden');
  });
});

describe('after the operator steps in', () => {
  it('starts counting reports again after the operator republishes', async () => {
    const { id } = await submit('u1');
    const act = (action: string) =>
      call(`/api/admin/submissions/${id}`, {
        method: 'POST',
        admin: true,
        body: { action },
      });
    await act('publish');
    for (const user of ['u2', 'u3', 'u4']) await report(user, id);
    expect(await statusOf(id)).toBe('hidden');
    // 運営者が公開に戻すと、それまでの報告は消える
    await act('publish');
    expect(await count('submission_votes')).toBe(0);
    expect((await published()).map((s) => s.id)).toEqual([id]);
    // 同じ人がもう一度報告しても、3人そろうまでは公開のまま
    await report('u2', id);
    await report('u3', id);
    expect(await statusOf(id)).toBe('published');
    await report('u4', id);
    expect(await statusOf(id)).toBe('hidden');
    expect(await published()).toEqual([]);
  });

  it('says what published a post, without calling it verified', async () => {
    const byUsers = await submit('u1');
    for (const user of ['u2', 'u3', 'u4']) await confirm(user, byUsers.id);
    const byAdmin = await submit('u1');
    await call(`/api/admin/submissions/${byAdmin.id}`, {
      method: 'POST',
      admin: true,
      body: { action: 'publish' },
    });
    const res = await call('/api/submissions');
    const text = await res.text();
    const list = (
      JSON.parse(text) as { submissions: { id: string; publishedBy: string }[] }
    ).submissions;
    expect(
      Object.fromEntries(list.map((s) => [s.id, s.publishedBy] as const)),
    ).toEqual({ [byUsers.id]: 'users', [byAdmin.id]: 'admin' });
    expect(text).not.toContain('verified');
    expect(text).not.toContain('確認済み');
  });
});

describe('cancelling', () => {
  it('lets only the author cancel, in any state', async () => {
    const { id } = await submit('u1');
    await confirm('u2', id);
    const del = (user: string, target = id) =>
      call(`/api/submissions/${target}`, { method: 'DELETE', user });
    expect((await del('')).status).toBe(401);
    expect((await del('u2')).status).toBe(404);
    expect(await count('submissions')).toBe(1);
    expect((await del('u1')).status).toBe(200);
    expect(await count('submissions')).toBe(0);
    expect(await count('submission_votes')).toBe(0);

    const second = await submit('u1');
    for (const user of ['u2', 'u3', 'u4']) await confirm(user, second.id);
    expect(await published()).toHaveLength(1);
    expect((await del('u1', second.id)).status).toBe(200);
    expect(await published()).toHaveLength(0);
  });
});

describe('operator', () => {
  const act = (id: string, action: string, origin?: string) =>
    call(`/api/admin/submissions/${id}`, {
      method: 'POST',
      admin: true,
      body: { action },
      ...(origin ? { origin } : {}),
    });

  it('requires the admin key and a same-origin write', async () => {
    const { id } = await submit('u1');
    expect((await call('/api/admin/submissions')).status).toBe(401);
    expect(
      (
        await call(`/api/admin/submissions/${id}`, {
          method: 'POST',
          user: 'u1',
          body: { action: 'publish' },
        })
      ).status,
    ).toBe(401);
    expect((await act(id, 'publish', 'https://evil.example')).status).toBe(403);
    expect((await act(id, 'approve')).status).toBe(400);
    expect(
      (await act('00000000-0000-0000-0000-000000000000', 'publish')).status,
    ).toBe(404);
    expect(await statusOf(id)).toBe('pending');
  });

  it('lists posts waiting for a decision first, then pending, then published', async () => {
    const act = (id: string, action: string) =>
      call(`/api/admin/submissions/${id}`, {
        method: 'POST',
        admin: true,
        body: { action },
      });
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 0, minute));
    const make = async (name: string, minute: number) =>
      (await createSubmission(
        env.DB,
        { id: 'u1', name: 'u1さん' },
        { ...VALID, name, category: 'rest', cost: 'unknown' },
        at(minute),
      ))!.id;
    // 古い非公開が、新しい公開の投稿に押し出されないこと
    const oldHidden = await make('古い非公開', 0);
    const newHidden = await make('新しい非公開', 9);
    const oldPending = await make('古い確認待ち', 1);
    const newPending = await make('新しい確認待ち', 8);
    const oldPublished = await make('古い公開', 2);
    const newPublished = await make('新しい公開', 7);
    for (const id of [oldHidden, newHidden]) await act(id, 'hide');
    for (const id of [oldPublished, newPublished]) await act(id, 'publish');

    const res = await call('/api/admin/submissions', { admin: true });
    const list = ((await res.json()) as { submissions: { id: string }[] })
      .submissions;
    expect(list.map((s) => s.id)).toEqual([
      oldHidden,
      newHidden,
      oldPending,
      newPending,
      newPublished,
      oldPublished,
    ]);
  });

  it('publishes with one approval, then hides, republishes and deletes', async () => {
    const { id } = await submit('u1');
    await confirm('u2', id);
    await report('u3', id);
    const list = await call('/api/admin/submissions', { admin: true });
    expect(
      ((await list.json()) as { submissions: unknown[] }).submissions,
    ).toEqual([
      expect.objectContaining({
        id,
        status: 'pending',
        publishedBy: null,
        confirms: 1,
        wrongs: 1,
        authorName: 'u1さん',
      }),
    ]);

    // 確認が3人に届いていなくても、運営者の承認1件で公開できる
    expect((await act(id, 'publish')).status).toBe(200);
    expect((await published()).map((s) => s.id)).toEqual([id]);
    const row = await env.DB.prepare(
      'SELECT published_by FROM submissions WHERE id = ?',
    )
      .bind(id)
      .first<{ published_by: string }>();
    expect(row?.published_by).toBe('admin');
    // 公開したときに「間違っている」の報告は消す
    expect(await count('submission_votes')).toBe(1);

    expect((await act(id, 'hide')).status).toBe(200);
    expect(await published()).toEqual([]);
    expect((await act(id, 'publish')).status).toBe(200);
    expect(await published()).toHaveLength(1);
    expect((await act(id, 'delete')).status).toBe(200);
    expect(await published()).toEqual([]);
    expect(await count('submissions')).toBe(0);
    expect(await count('submission_votes')).toBe(0);
  });
});

describe('account deletion', () => {
  it('removes the own posts and votes, and votes on the own posts', async () => {
    const mine = await submit('u1');
    for (const user of ['u2', 'u3', 'u4']) await confirm(user, mine.id);
    const others = await submit('u2');
    await confirm('u1', others.id);
    await confirm('u3', others.id);
    expect(await published()).toHaveLength(1);

    expect(
      (await call('/api/account', { method: 'DELETE', user: 'u1' })).status,
    ).toBe(200);
    expect(await published()).toEqual([]);
    const left = async (sql: string) =>
      (await env.DB.prepare(sql).bind('u1').first<{ n: number }>())?.n;
    expect(
      await left('SELECT COUNT(*) AS n FROM submissions WHERE user_id = ?'),
    ).toBe(0);
    expect(
      await left(
        'SELECT COUNT(*) AS n FROM submission_votes WHERE user_id = ?',
      ),
    ).toBe(0);
    // ほかの人の投稿と、そこに付いたほかの人の票は残る
    expect(await count('submissions')).toBe(1);
    expect(await count('submission_votes')).toBe(1);
  });
});

describe('routing', () => {
  it('404s unknown paths and 405s unsupported methods', async () => {
    expect(
      (
        await call('/api/submissions/not-an-id', {
          method: 'DELETE',
          user: 'u1',
        })
      ).status,
    ).toBe(404);
    expect(
      (await call('/api/submissions', { method: 'PUT', user: 'u1' })).status,
    ).toBe(405);
    expect(
      (await call('/api/submissions/pending', { method: 'POST', user: 'u1' }))
        .status,
    ).toBe(405);
  });
});
