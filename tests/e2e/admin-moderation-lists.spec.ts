import { test, expect, type Page } from '@playwright/test';

// 管理画面の口コミ・投稿の一覧が、ビルドした /admin.html（zod で応答を確かめる束）で
// 形の合う要素を表示し、合わない要素だけを捨てることを確かめる。
// /api/admin/* は page.route で差し替える（本番・D1・本物の管理キーには接続しない）。

const KEY = 'dummy-key-for-e2e';
const STORED = { revision: 1, data: { schemaVersion: 1, spots: [] } };

test.beforeEach(({ page }, testInfo) => {
  void page;
  test.skip(testInfo.project.name !== 'desktop', 'PC の幅で1回だけ');
});

async function open(page: Page, heading: string) {
  await page.route('**/api/admin/spots', (route) =>
    route.fulfill({ json: STORED }),
  );
  await page.goto('/admin.html');
  await page.getByLabel('管理キー').fill(KEY);
  await page.getByRole('button', { name: 'ログイン' }).click();
  const section = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: heading }) });
  await section.getByRole('button', { name: '読み込む' }).click();
  await expect(
    section.getByRole('button', { name: '読み込み直す' }),
  ).toBeVisible();
  return section;
}

const SUBMISSION = {
  id: 'sub-1',
  name: '公園のベンチ',
  category: 'rest',
  lat: 35.17,
  lon: 136.9,
  cost: 'free',
  note: '入口の右',
  authorName: 'ざき',
  status: 'pending',
  publishedBy: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  confirms: 1,
  wrongs: 0,
};

test('管理画面：投稿の一覧は、知らない category と cost の無い投稿を捨てずに表示し、形の合わない投稿だけ捨てる', async ({
  page,
}) => {
  const { cost: _cost, ...withoutCost } = SUBMISSION;
  void _cost;
  await page.route('**/api/admin/submissions', (route) =>
    route.fulfill({
      json: {
        submissions: [
          { ...SUBMISSION, id: 'a', name: '知らない種類', category: 'park' },
          { ...withoutCost, id: 'b', name: '料金なし' },
          { ...SUBMISSION, id: 'c', name: '状態が変', status: 'draft' },
          { ...SUBMISSION, id: 'd', name: '緯度が文字列', lat: '35' },
          {
            ...SUBMISSION,
            id: 'e',
            name: '運営者が公開',
            status: 'published',
            publishedBy: 'admin',
            extra: 'x',
          },
        ],
      },
    }),
  );

  const section = await open(page, '利用者の投稿');

  await expect(section.getByText('park・料金：無料')).toBeVisible();
  await expect(
    section.getByText('ベンチ・休憩スペース・料金：未確認'),
  ).toBeVisible();
  await expect(
    section.getByText('公開中・確認1件・報告0件（運営者が公開）'),
  ).toBeVisible();
  await expect(section.getByText('状態が変')).toHaveCount(0);
  await expect(section.getByText('緯度が文字列')).toHaveCount(0);
  await expect(section.getByRole('button', { name: '削除する' })).toHaveCount(
    3,
  );
});

test('管理画面：口コミの一覧は、status を確かめず（hidden 以外は公開中）、形の合わない口コミだけ捨てる', async ({
  page,
}) => {
  const review = {
    id: 'r-1',
    spotId: 'spot-x',
    authorName: 'ざき',
    body: '公開の口コミ',
    status: 'visible',
    createdAt: '2026-12-01T00:00:00.000Z',
    reports: 2,
  };
  await page.route('**/api/admin/reviews', (route) =>
    route.fulfill({
      json: {
        reviews: [
          review,
          { ...review, id: 'r-2', body: '非公開の口コミ', status: 'hidden' },
          { ...review, id: 'r-3', body: '知らない状態', status: 'gone' },
          { ...review, id: 'r-4', body: '通報が文字列', reports: '2' },
        ],
      },
    }),
  );

  const section = await open(page, '口コミの確認');

  await expect(
    section.getByText('公開の口コミ', { exact: true }),
  ).toBeVisible();
  await expect(section.getByText('非公開の口コミ')).toBeVisible();
  await expect(section.getByText('知らない状態')).toBeVisible();
  await expect(section.getByText('通報が文字列')).toHaveCount(0);
  await expect(section.getByText('spot-x・公開中・通報2件')).toHaveCount(2);
  await expect(section.getByText('spot-x・非公開・通報2件')).toHaveCount(1);
});
