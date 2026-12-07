import { readFileSync } from 'node:fs';
import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// ログイン後の操作（I-28〜I-32）を、ログイン済みの利用者の目線で確かめる。
// Google / LINE の本番設定が無いため、/api/auth/get-session にログイン済みのセッションを返し、
// ほかの API も Worker（worker/userApi.ts・worker/submissionApi.ts）と同じ形の応答に差し替える。
// 本物のログイン（OAuth の往復・Cookie・D1 への保存）はここでは確かめない。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  spots: { id: string; name: string; lat: number; lon: number }[];
};
const noritake = data.spots.find((spot) => spot.id === 'noritake-garden')!;
/** 端末内に保存しておき、ログイン時にアカウントへ引き継がれる場所 */
const localSaved = data.spots.find((spot) => spot.id !== noritake.id)!;

const USER = {
  id: 'test-user-1',
  name: 'テスト太郎',
  email: 'test@example.invalid',
  emailVerified: true,
  image: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

/** ほかの利用者（架空の名前） */
const OTHER_NAME = 'テスト花子';

const OTHER_REVIEW = {
  id: '00000000-0000-4000-8000-000000000001',
  authorName: OTHER_NAME,
  body: '屋根があって雨の日も座れた',
  createdAt: '2026-12-01T03:00:00.000Z',
};

const NEW_REVIEW_ID = '00000000-0000-4000-8000-000000000002';
const NEW_SUBMISSION_ID = '22222222-2222-4222-8222-222222222222';

interface Listed {
  id: string;
  name: string;
  category: string;
  lat: number;
  lon: number;
  cost: 'free' | 'paid' | 'unknown';
  note: string;
  authorName: string;
  publishedBy: 'users' | 'admin' | null;
  status: 'pending' | 'published' | 'hidden';
  createdAt: string;
  mine: boolean;
  myVote: 'confirm' | 'wrong' | null;
  confirms: number;
}

function listed(
  overrides: Partial<Listed> & Pick<Listed, 'id' | 'name'>,
): Listed {
  return {
    category: 'rest',
    lat: 35.1702,
    lon: 136.9092,
    cost: 'unknown',
    note: '',
    authorName: OTHER_NAME,
    publishedBy: null,
    status: 'pending',
    createdAt: '2026-12-01T03:00:00.000Z',
    mine: false,
    myVote: null,
    confirms: 0,
    ...overrides,
  };
}

interface Call {
  method: string;
  path: string;
  search: string;
  body: unknown;
}

const OWN_PUBLISHED = listed({
  id: '33333333-3333-4333-8333-333333333333',
  name: '架空テスト用の自分の公開中ベンチ',
  authorName: USER.name,
  status: 'published',
  publishedBy: 'users',
  mine: true,
});

/** 公開済みの一覧（GET /api/submissions）に出す形。利用者のIDや状態は含めない */
function toPublic(item: Listed) {
  return {
    id: item.id,
    name: item.name,
    category: item.category,
    lat: item.lat,
    lon: item.lon,
    cost: item.cost,
    note: item.note,
    authorName: item.authorName,
    publishedBy: item.publishedBy,
  };
}

/**
 * /api/* をまとめて差し替える。状態（ログイン・保存・口コミ・投稿）を持ち、送られた要求を記録する。
 * 応答の形は Worker の実装に合わせる。
 */
async function mockApi(page: Page, init: { favorites?: string[] } = {}) {
  const state = {
    signedIn: true,
    favorites: [...(init.favorites ?? [])],
    reviews: [OTHER_REVIEW] as (typeof OTHER_REVIEW)[],
    ownReviews: [] as { id: string; spotId: string; hidden: boolean }[],
    /** 投稿（自分の分とほかの人の確認待ち）。公開中の分は公開済みの一覧にも出す */
    submissions: [
      OWN_PUBLISHED,
      listed({
        id: '44444444-4444-4444-8444-444444444444',
        name: '架空テスト用の確認待ちベンチA',
      }),
      listed({
        id: '55555555-5555-4555-8555-555555555555',
        name: '架空テスト用の確認待ちベンチB',
        createdAt: '2026-12-02T03:00:00.000Z',
      }),
    ] as Listed[],
    /** 票（投稿ID → 利用者ID → 種類）。確認の数と自分の票はここから数える */
    votes: new Map<string, Map<string, 'confirm' | 'wrong'>>([
      [
        OWN_PUBLISHED.id,
        new Map([
          ['other-1', 'confirm'],
          ['other-2', 'confirm'],
          ['other-3', 'confirm'],
        ]),
      ],
      [
        '44444444-4444-4444-8444-444444444444',
        new Map([['other-1', 'confirm']]),
      ],
    ]),
  };
  const calls: Call[] = [];
  /** 差し替えの外へ出る分も含めた、ページが送った全部の要求（URL と本文） */
  const requests: { url: string; postData: string | null }[] = [];
  page.on('request', (request) =>
    requests.push({ url: request.url(), postData: request.postData() }),
  );

  /** 確認の数と自分の票を、票から数え直した形 */
  function withVotes(item: Listed): Listed {
    const votes = state.votes.get(item.id) ?? new Map();
    return {
      ...item,
      confirms: [...votes.values()].filter((kind) => kind === 'confirm').length,
      myVote: votes.get(USER.id) ?? null,
    };
  }

  async function handle(route: Route) {
    const request = route.request();
    const { pathname, search } = new URL(request.url());
    const method = request.method();
    const raw = request.postData();
    const body: unknown = raw ? JSON.parse(raw) : undefined;
    if (pathname !== '/api/spots')
      calls.push({ method, path: pathname, search, body });
    const json = (value: unknown, status = 200) =>
      route.fulfill({ status, json: value });
    const loginRequired = () => json({ error: 'ログインが必要です' }, 401);

    if (pathname === '/api/spots') return json(data);
    if (pathname === '/api/auth-providers')
      return json({ google: true, line: true });
    if (pathname === '/api/auth/get-session')
      // Better Auth の get-session と同じ形（未ログインは null）
      return json(
        state.signedIn
          ? {
              session: {
                id: 'session-1',
                token: 'token-1',
                userId: USER.id,
                expiresAt: '2027-01-05T00:00:00.000Z',
                createdAt: '2026-12-05T00:00:00.000Z',
                updatedAt: '2026-12-05T00:00:00.000Z',
                ipAddress: null,
                userAgent: null,
              },
              user: USER,
            }
          : null,
      );
    if (pathname === '/api/auth/sign-out' && method === 'POST') {
      state.signedIn = false;
      return json({ success: true });
    }
    if (pathname === '/api/favorites') {
      if (!state.signedIn) return loginRequired();
      if (method === 'PUT') {
        const change = body as { add?: string[]; remove?: string[] };
        const next = state.favorites.filter(
          (id) => !(change.remove ?? []).includes(id),
        );
        for (const id of change.add ?? [])
          if (!next.includes(id)) next.push(id);
        state.favorites = next;
      }
      return json({ spotIds: state.favorites });
    }
    if (pathname === '/api/reviews/mine') {
      if (!state.signedIn) return loginRequired();
      return json({ reviews: state.ownReviews });
    }
    if (pathname === '/api/reviews') {
      if (method === 'GET') return json({ reviews: state.reviews });
      if (!state.signedIn) return loginRequired();
      const input = body as { spotId: string; body: string };
      const review = {
        id: NEW_REVIEW_ID,
        authorName: USER.name,
        body: input.body.trim(),
        createdAt: '2026-12-05T03:00:00.000Z',
      };
      state.reviews = [review, ...state.reviews];
      state.ownReviews = [
        { id: review.id, spotId: input.spotId, hidden: false },
      ];
      return json({ review }, 201);
    }
    const reviewId = /^\/api\/reviews\/([0-9a-f-]{36})$/.exec(pathname)?.[1];
    if (reviewId && method === 'DELETE') {
      if (!state.signedIn) return loginRequired();
      state.reviews = state.reviews.filter((r) => r.id !== reviewId);
      state.ownReviews = state.ownReviews.filter((r) => r.id !== reviewId);
      return json({ ok: true });
    }
    if (pathname === '/api/account' && method === 'DELETE') {
      if (!state.signedIn) return loginRequired();
      state.signedIn = false;
      state.favorites = [];
      return json({ ok: true });
    }
    if (pathname === '/api/submissions') {
      if (method === 'GET')
        return json({
          submissions: state.submissions
            .filter((item) => item.status === 'published')
            .map(toPublic),
        });
      if (!state.signedIn) return loginRequired();
      const input = body as Pick<
        Listed,
        'name' | 'category' | 'lat' | 'lon' | 'cost' | 'note'
      >;
      const submission = listed({
        ...input,
        id: NEW_SUBMISSION_ID,
        authorName: USER.name,
        createdAt: '2026-12-05T03:00:00.000Z',
        mine: true,
      });
      state.submissions = [submission, ...state.submissions];
      return json({ submission }, 201);
    }
    if (pathname === '/api/submissions/pending') {
      if (!state.signedIn) return loginRequired();
      // 自分の投稿（確認待ち・非公開 → 公開中）、ほかの人の確認待ち（古い順）
      const own = state.submissions.filter((item) => item.mine);
      const others = state.submissions
        .filter((item) => !item.mine && item.status === 'pending')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      return json({
        submissions: [
          ...own.filter((item) => item.status !== 'published'),
          ...own.filter((item) => item.status === 'published'),
          ...others,
        ].map(withVotes),
      });
    }
    const vote = /^\/api\/submissions\/([0-9a-f-]{36})\/(confirm|report)$/.exec(
      pathname,
    );
    if (vote && method === 'POST') {
      if (!state.signedIn) return loginRequired();
      const item = state.submissions.find((s) => s.id === vote[1]);
      if (!item || item.status !== 'pending')
        return json({ error: '見つかりません' }, 404);
      if (item.mine)
        return json({ error: '自分の投稿は確認・報告できません' }, 403);
      const votes = state.votes.get(item.id) ?? new Map();
      votes.set(USER.id, vote[2] === 'confirm' ? 'confirm' : 'wrong');
      state.votes.set(item.id, votes);
      const { confirms } = withVotes(item);
      return json({ ok: true, status: item.status, confirms });
    }
    const submissionId = /^\/api\/submissions\/([0-9a-f-]{36})$/.exec(
      pathname,
    )?.[1];
    if (submissionId && method === 'DELETE') {
      if (!state.signedIn) return loginRequired();
      const item = state.submissions.find((s) => s.id === submissionId);
      if (!item?.mine) return json({ error: '見つかりません' }, 404);
      state.submissions = state.submissions.filter((s) => s !== item);
      return json({ ok: true });
    }
    return json({ error: '見つかりません' }, 404);
  }

  await page.route((url) => url.pathname.startsWith('/api/'), handle);
  return {
    state,
    calls,
    requests,
    /** 指定した要求（method と path）だけを取り出す */
    sent: (method: string, path: string) =>
      calls.filter((call) => call.method === method && call.path === path),
  };
}

async function expectAccessible(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

async function openNoritake(page: Page) {
  await page.getByLabel('スポット名・場所').fill('ノリタケ');
  await page.getByRole('option', { name: /ノリタケの森/ }).click();
  await expect(
    page.getByRole('heading', { name: 'ノリタケの森' }),
  ).toBeVisible();
}

/** 地図上の要素が、地図の中心に来るまで待つ（地図の中心がその場所になった） */
async function waitUntilCentered(page: Page, name: string) {
  const map = page.locator('.maplibregl-map').first();
  const marker = page.locator(`[aria-label="${name}"]`).first();
  await expect
    .poll(async () => {
      const a = await map.boundingBox();
      const b = await marker.boundingBox();
      if (!a || !b) return Infinity;
      return Math.hypot(
        a.x + a.width / 2 - (b.x + b.width / 2),
        a.y + a.height / 2 - (b.y + b.height / 2),
      );
    })
    .toBeLessThan(20);
}

test.beforeEach(async ({ page }) => {
  // スポットの確認期限（validUntil）が実行日で変わらないよう、日付を固定する
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  // ログインから戻ってきた端末と同じく、起動時にログイン状態を確かめる目印を置く
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('e2e.hintSet')) {
      sessionStorage.setItem('e2e.hintSet', '1');
      localStorage.setItem('lespot.signedInHint', '1');
    }
  });
});

test('shows the signed-in name and signs out', async ({ page }) => {
  const api = await mockApi(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'アカウント' }).click();
  const sheet = page.getByRole('dialog', { name: 'アカウント' });
  await expect(sheet.getByText('としてログインしています')).toBeVisible();
  await expect(sheet.getByText(USER.name, { exact: true })).toBeVisible();
  await expect(
    sheet.getByRole('button', { name: 'アカウントを削除する' }),
  ).toBeVisible();
  await expect(
    sheet.getByRole('button', { name: 'Googleでログイン' }),
  ).toHaveCount(0);
  await expectAccessible(page);

  await sheet.getByRole('button', { name: 'ログアウト' }).click();
  await expect(
    sheet.getByRole('button', { name: 'Googleでログイン' }),
  ).toBeVisible();
  await expect(
    sheet.getByRole('button', { name: 'LINEでログイン' }),
  ).toBeVisible();
  await expect(sheet.getByText('としてログインしています')).toHaveCount(0);
  expect(api.sent('POST', '/api/auth/sign-out')).toHaveLength(1);
  // ログアウトしたら、次の起動ではログイン状態を確かめない
  expect(
    await page.evaluate(() => localStorage.getItem('lespot.signedInHint')),
  ).toBeNull();
  await expectAccessible(page);
});

test('writes a review, lists it, and deletes it', async ({ page }) => {
  const api = await mockApi(page);
  await page.goto('/');
  await openNoritake(page);
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click();
  await page.getByRole('button', { name: '口コミを見る' }).click();
  await expect(page.getByText(OTHER_REVIEW.body)).toBeVisible();
  // ほかの人の口コミは通報できる。ログイン中なので「ログインして書く」は出ない
  await expect(
    page.getByRole('button', { name: `${OTHER_NAME}さんの口コミを通報` }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'ログインして書く' }),
  ).toHaveCount(0);
  await expect(
    page.getByText(`アカウントの表示名「${USER.name}」で公開されます。`),
  ).toBeVisible();
  expect(api.sent('GET', '/api/reviews/mine')).toHaveLength(1);
  // 開いたスポットの口コミを読む
  const reads = api.sent('GET', '/api/reviews');
  expect(reads.length).toBeGreaterThan(0);
  for (const read of reads)
    expect(new URLSearchParams(read.search).get('spotId')).toBe(noritake.id);
  await expectAccessible(page);

  const text = '入口の左にベンチが3つある';
  await page.getByRole('textbox', { name: '口コミを書く' }).fill(`  ${text} `);
  await page.getByRole('button', { name: '投稿する', exact: true }).click();
  await expect(page.getByText(text, { exact: true })).toBeVisible();
  expect(api.sent('POST', '/api/reviews').map((call) => call.body)).toEqual([
    { spotId: noritake.id, body: text },
  ]);
  // 新しい口コミが先頭に出て、1スポット1件なので書く欄は消える
  await expect(page.getByRole('listitem').filter({ hasText: text })).toHaveText(
    new RegExp(`${USER.name}・2026年12月5日`),
  );
  const items = page
    .getByRole('region', { name: '口コミ' })
    .getByRole('listitem');
  await expect(items.first()).toContainText(text);
  await expect(page.getByRole('textbox', { name: '口コミを書く' })).toHaveCount(
    0,
  );
  await expect(
    page.getByText(
      'このスポットには口コミを書いています（1スポットにつき1件）。',
    ),
  ).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: '自分の口コミを消す' }).click();
  await expect(page.getByText(text, { exact: true })).toHaveCount(0);
  expect(api.sent('DELETE', `/api/reviews/${NEW_REVIEW_ID}`)).toHaveLength(1);
  await expect(page.getByText(OTHER_REVIEW.body)).toBeVisible();
  await expect(
    page.getByRole('textbox', { name: '口コミを書く' }),
  ).toBeVisible();
  await expectAccessible(page);
});

test('moves device favorites into the account and saves new ones there', async ({
  page,
}) => {
  await page.addInitScript((id) => {
    if (!sessionStorage.getItem('e2e.favoritesSet')) {
      sessionStorage.setItem('e2e.favoritesSet', '1');
      localStorage.setItem('lespot.favorites.v1', JSON.stringify([id]));
    }
  }, localSaved.id);
  const api = await mockApi(page);
  await page.goto('/');
  // ログインを確かめたら、端末内の保存分をアカウントへ引き継ぎ、端末内からは消す
  await expect.poll(() => api.sent('PUT', '/api/favorites').length).toBe(1);
  expect(api.sent('GET', '/api/favorites')).toHaveLength(1);
  expect(api.sent('PUT', '/api/favorites')[0]!.body).toEqual({
    add: [localSaved.id],
  });
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('lespot.favorites.v1')),
    )
    .toBeNull();

  await openNoritake(page);
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(
    page.getByRole('button', { name: '保存済み', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(api.sent('PUT', '/api/favorites')[1]!.body).toEqual({
    add: [noritake.id],
  });
  expect(api.state.favorites).toEqual([localSaved.id, noritake.id]);
  // アカウントに保存したものは端末内には書かない
  expect(
    await page.evaluate(() => localStorage.getItem('lespot.favorites.v1')),
  ).toBeNull();

  // スマートフォンでは詳細のシートが下のボタンに重なるので、先に閉じる
  await page.getByRole('button', { name: 'スポット詳細を閉じる' }).click();
  await page.getByRole('button', { name: '保存済みの場所（2件）' }).click();
  const sheet = page.getByRole('dialog', { name: '保存済みの場所' });
  await expect(
    sheet.getByText('アカウントに保存しています', { exact: false }),
  ).toBeVisible();
  await expect(sheet.getByText(noritake.name)).toBeVisible();
  await expect(sheet.getByText(localSaved.name)).toBeVisible();
  await expectAccessible(page);
});

test.describe('spot submissions', () => {
  // 現在地（GPS）は地図の初期の中心（栄）と違う場所にする
  // 座標の桁は、スポット・投稿・地図の初期位置と重ならないものにする
  const GPS = { latitude: 35.16543, longitude: 136.90217 };
  test.use({ geolocation: GPS, permissions: ['geolocation'] });

  // 現在地を許可したときだけ出るマーカー（role="img"、名前「現在地」）も axe の対象にする
  test('the current location marker has no axe violations', async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto('/');
    await waitUntilCentered(page, '現在地');
    await expectAccessible(page);
  });

  test('posts at the map centre, not the current location, and confirms, reports and cancels', async ({
    page,
  }) => {
    const api = await mockApi(page);
    await page.goto('/');
    // 起動時の現在地の取得で、地図が現在地へ動く
    await waitUntilCentered(page, '現在地');

    const name = '架空テスト用の新しいトイレ';
    await page.getByRole('button', { name: '投稿', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'スポットを投稿' });
    await expect(sheet.getByText('場所：いまの地図の中心')).toBeVisible();
    await sheet.getByRole('textbox', { name: '名前' }).fill(name);
    await sheet.getByRole('combobox', { name: '種類' }).selectOption('toilet');
    await expectAccessible(page);

    // 地図の中心が現在地とほぼ同じなら、送る前にもう一度確かめる。やめれば送らない
    await sheet.getByRole('button', { name: 'この場所を投稿する' }).click();
    await expect(
      sheet.getByText(
        'この場所は現在地とほぼ同じです。現在地が公開されます。投稿しますか？',
      ),
    ).toBeVisible();
    await expect(sheet.getByRole('button', { name: 'やめる' })).toBeFocused();
    await expectAccessible(page);
    await sheet.getByRole('button', { name: 'やめる' }).click();
    await expect(
      sheet.getByRole('button', { name: 'この場所を投稿する' }),
    ).toBeFocused();
    expect(api.sent('POST', '/api/submissions')).toHaveLength(0);

    // シートを閉じて地図を別の場所（ノリタケの森）へ動かし、開き直して送る。書きかけは残る
    await sheet.getByRole('button', { name: 'スポットの投稿を閉じる' }).click();
    await expect(
      page.getByRole('button', { name: '投稿の続きを書く' }),
    ).toBeVisible();
    await openNoritake(page);
    await waitUntilCentered(page, 'ノリタケの森を選択');
    await page.getByRole('button', { name: 'スポット詳細を閉じる' }).click();
    await page.getByRole('button', { name: '投稿', exact: true }).click();
    await expect(sheet.getByRole('textbox', { name: '名前' })).toHaveValue(
      name,
    );
    await expect(sheet.getByRole('combobox', { name: '種類' })).toHaveValue(
      'toilet',
    );
    await sheet.getByRole('button', { name: 'この場所を投稿する' }).click();
    await expect(sheet.getByText(/確認待ちに入りました/)).toBeVisible();

    const posts = api.sent('POST', '/api/submissions');
    expect(posts).toHaveLength(1);
    const body = posts[0]!.body as Record<string, unknown>;
    // 送るのは決まった項目だけ（現在地・精度などは入れない）
    expect(Object.keys(body).sort()).toEqual(
      ['category', 'cost', 'lat', 'lon', 'name', 'note'].sort(),
    );
    expect(body).toMatchObject({
      name,
      category: 'toilet',
      cost: 'unknown',
      note: '',
    });
    // 場所は地図の中心（ノリタケの森）で、現在地ではない
    expect(body.lat).toBeCloseTo(noritake.lat, 5);
    expect(body.lon).toBeCloseTo(noritake.lon, 5);
    expect(body.lat).not.toBeCloseTo(GPS.latitude, 3);
    expect(body.lon).not.toBeCloseTo(GPS.longitude, 3);
    // 現在地（緯度・経度とも、丸めた値も含めて）は、どの要求の URL・本文にも入らない
    expect(api.requests.length).toBeGreaterThan(0);
    for (const { url, postData } of api.requests)
      for (const value of [
        String(GPS.latitude),
        String(GPS.longitude),
        GPS.latitude.toFixed(4),
        GPS.longitude.toFixed(4),
      ]) {
        expect(decodeURIComponent(url)).not.toContain(value);
        expect(postData ?? '').not.toContain(value);
      }
    await expect(sheet.getByRole('textbox', { name: '名前' })).toHaveValue('');
    await expectAccessible(page);

    // 確認待ち：ほかの人の投稿に「正しい」「間違っている」を入れる
    await sheet.getByRole('button', { name: '確認待ち', exact: true }).click();
    await expect(
      sheet.getByRole('button', { name: '確認待ち', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    const mine = sheet.getByRole('listitem').filter({ hasText: name });
    await expect(mine).toContainText('確認 0/3');
    await expect(
      mine.getByRole('button', { name: `取り消す（${name}）` }),
    ).toBeVisible();
    await expect(
      sheet.getByRole('button', { name: `この場所は正しい（${name}）` }),
    ).toHaveCount(0);
    await expectAccessible(page);

    const a = '架空テスト用の確認待ちベンチA';
    const confirmA = sheet.getByRole('button', {
      name: `この場所は正しい（${a}）`,
    });
    await confirmA.click();
    await expect(confirmA).toHaveAttribute('aria-pressed', 'true');
    await expect(
      sheet.getByRole('listitem').filter({ hasText: a }),
    ).toContainText('確認 2/3・「正しい」に入れました');
    expect(
      api.sent(
        'POST',
        '/api/submissions/44444444-4444-4444-8444-444444444444/confirm',
      ),
    ).toHaveLength(1);

    const b = '架空テスト用の確認待ちベンチB';
    const reportB = sheet.getByRole('button', { name: `間違っている（${b}）` });
    await reportB.click();
    await expect(reportB).toHaveAttribute('aria-pressed', 'true');
    await expect(
      sheet.getByRole('listitem').filter({ hasText: b }),
    ).toContainText('「間違っている」と報告しました');
    expect(
      api.sent(
        'POST',
        '/api/submissions/55555555-5555-4555-8555-555555555555/report',
      ),
    ).toHaveLength(1);
    await expectAccessible(page);

    // 自分の公開中の投稿の取り消しは2段階。やめると送らず、ボタンへフォーカスを戻す
    const own = OWN_PUBLISHED.name;
    // 取り消す前は、地図に公開中の投稿のピンがある
    const ownPin = page.locator(`[aria-label="${own}（利用者の投稿）を選択"]`);
    await expect(ownPin).toHaveCount(1);
    const cancelOwn = sheet.getByRole('button', { name: `取り消す（${own}）` });
    await cancelOwn.click();
    await expect(
      sheet.getByText(
        '公開中の投稿です。取り消すと地図から消え、元に戻せません。',
      ),
    ).toBeVisible();
    await expectAccessible(page);
    await sheet.getByRole('button', { name: 'やめる' }).click();
    await expect(cancelOwn).toBeFocused();
    const ownPath = '/api/submissions/33333333-3333-4333-8333-333333333333';
    expect(api.sent('DELETE', ownPath)).toHaveLength(0);

    const publishedReads = api.sent('GET', '/api/submissions').length;
    await cancelOwn.click();
    await sheet
      .getByRole('button', { name: `取り消しを確定する（${own}）` })
      .click();
    await expect(
      sheet.getByText(`「${own}」の投稿を取り消しました。`),
    ).toBeVisible();
    await expect(
      sheet.getByRole('listitem').filter({ hasText: own }),
    ).toHaveCount(0);
    expect(api.sent('DELETE', ownPath)).toHaveLength(1);
    // 公開中の投稿を取り消したので、地図のピン（公開済みの一覧）を読み直す
    await expect
      .poll(() => api.sent('GET', '/api/submissions').length)
      .toBe(publishedReads + 1);
    await expect(ownPin).toHaveCount(0);

    // 確認待ちの自分の投稿は、1回で取り消せる
    await mine.getByRole('button', { name: `取り消す（${name}）` }).click();
    await expect(
      sheet.getByText(`「${name}」の投稿を取り消しました。`),
    ).toBeVisible();
    expect(
      api.sent('DELETE', `/api/submissions/${NEW_SUBMISSION_ID}`),
    ).toHaveLength(1);
    await expectAccessible(page);
  });
});

test('deletes the account after a second confirmation', async ({ page }) => {
  const api = await mockApi(page, { favorites: [noritake.id] });
  await page.goto('/');
  await expect(
    page.getByRole('button', { name: '保存済みの場所（1件）' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'アカウント' }).click();
  const sheet = page.getByRole('dialog', { name: 'アカウント' });
  await expect(sheet.getByText('としてログインしています')).toBeVisible();

  // 1回目は確かめるだけ。やめれば元に戻り、何も送らない
  await sheet.getByRole('button', { name: 'アカウントを削除する' }).click();
  await expect(sheet.getByText(/元に戻すことはできません/)).toBeVisible();
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'やめる' }).click();
  await expect(sheet.getByRole('button', { name: 'ログアウト' })).toBeVisible();
  expect(api.sent('DELETE', '/api/account')).toHaveLength(0);

  await sheet.getByRole('button', { name: 'アカウントを削除する' }).click();
  await sheet.getByRole('button', { name: '削除する', exact: true }).click();
  await expect(
    sheet.getByRole('button', { name: 'Googleでログイン' }),
  ).toBeVisible();
  await expect(sheet.getByText('としてログインしています')).toHaveCount(0);
  expect(api.sent('DELETE', '/api/account')).toHaveLength(1);
  // ログイン状態を確かめ直して未ログインになり、保存済みは端末内の一覧（空）に戻る
  expect(
    await page.evaluate(() => localStorage.getItem('lespot.signedInHint')),
  ).toBeNull();
  await expect(
    page.getByRole('button', { name: '保存済みの場所', exact: true }),
  ).toBeVisible();
  await expectAccessible(page);
});
