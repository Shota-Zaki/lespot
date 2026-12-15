import { test, expect, type Locator, type Page } from '@playwright/test';

// 管理画面の通信が失敗したときの文言を、ビルドした /admin.html で確かめる。
// /api/admin/* は page.route で差し替える（本番・D1・本物の管理キーには接続しない）。

const KEY = 'dummy-key-for-e2e';
const FAILED = '操作に失敗しました';
const HTML_502 = {
  status: 502,
  contentType: 'text/html',
  body: '<html><body>Bad Gateway</body></html>',
};
const STORED = { revision: 1, data: { schemaVersion: 1, spots: [] } };

async function login(page: Page) {
  await page.goto('/admin.html');
  await page.getByLabel('管理キー').fill(KEY);
  await page.getByRole('button', { name: 'ログイン' }).click();
}

/** 生の解釈エラー（英語）や HTML が出ていない（ログイン後の画面には「JSONバックアップ」のボタンがあるので、見る範囲を渡す） */
async function expectNoRawError(area: Locator) {
  const text = await area.innerText();
  expect(text).not.toContain('JSON');
  expect(text).not.toContain('Unexpected');
  expect(text).not.toContain('Bad Gateway');
  expect(text).not.toContain('<html');
}

test.beforeEach(({ page }, testInfo) => {
  void page;
  test.skip(testInfo.project.name !== 'desktop', 'PC の幅で1回だけ');
});

test('管理画面：ログインで HTML の 502 が返ると「操作に失敗しました」', async ({
  page,
}) => {
  await page.route('**/api/admin/spots', (route) => route.fulfill(HTML_502));

  await login(page);

  await expect(page.getByText(FAILED)).toBeVisible();
  await expect(page.getByLabel('管理キー')).toBeVisible();
  await expectNoRawError(page.locator('body'));
});

test('管理画面：ログインで HTML の 200 が返っても「操作に失敗しました」', async ({
  page,
}) => {
  await page.route('**/api/admin/spots', (route) =>
    route.fulfill({ ...HTML_502, status: 200 }),
  );

  await login(page);

  await expect(page.getByText(FAILED)).toBeVisible();
  await expect(page.getByLabel('管理キー')).toBeVisible();
  await expectNoRawError(page.locator('body'));
});

test('管理画面：ログインで JSON の 401 が返ると、その文言を出す', async ({
  page,
}) => {
  const headers: Record<string, string>[] = [];
  await page.route('**/api/admin/spots', (route) => {
    headers.push(route.request().headers());
    return route.fulfill({ status: 401, json: { error: '認証が必要です' } });
  });

  await login(page);

  await expect(page.getByText('認証が必要です')).toBeVisible();
  expect(headers).toHaveLength(1);
  expect(headers[0]!.authorization).toBe(`Bearer ${KEY}`);
});

for (const panel of [
  {
    heading: '口コミの確認',
    url: '**/api/admin/reviews',
    missing: '口コミの機能はまだこの環境で使えません',
  },
  {
    heading: '利用者の投稿',
    url: '**/api/admin/submissions',
    missing: '投稿の機能はまだこの環境で使えません',
  },
]) {
  const open = async (page: Page) => {
    await page.route('**/api/admin/spots', (route) =>
      route.fulfill({ json: STORED }),
    );
    await login(page);
    const section = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: panel.heading }) });
    await section.getByRole('button', { name: '読み込む' }).click();
    return section;
  };

  test(`管理画面：${panel.heading}の一覧が 404 なら「まだこの環境で使えません」`, async ({
    page,
  }) => {
    await page.route(panel.url, (route) =>
      route.fulfill({ status: 404, json: { error: '見つかりません' } }),
    );

    const section = await open(page);

    await expect(section.getByRole('alert')).toHaveText(panel.missing);
  });

  test(`管理画面：${panel.heading}の一覧が HTML の 404 でも「まだこの環境で使えません」`, async ({
    page,
  }) => {
    await page.route(panel.url, (route) =>
      route.fulfill({ ...HTML_502, status: 404 }),
    );

    const section = await open(page);

    await expect(section.getByRole('alert')).toHaveText(panel.missing);
    await expectNoRawError(section.getByRole('alert'));
  });

  test(`管理画面：${panel.heading}の一覧が HTML の 502 なら「操作に失敗しました」`, async ({
    page,
  }) => {
    await page.route(panel.url, (route) => route.fulfill(HTML_502));

    const section = await open(page);

    await expect(section.getByRole('alert')).toHaveText(FAILED);
    await expectNoRawError(section.getByRole('alert'));
  });

  test(`管理画面：${panel.heading}の一覧が JSON の 401 なら、その文言を出す`, async ({
    page,
  }) => {
    const headers: Record<string, string>[] = [];
    await page.route(panel.url, (route) => {
      headers.push(route.request().headers());
      return route.fulfill({ status: 401, json: { error: '認証が必要です' } });
    });

    const section = await open(page);

    await expect(section.getByRole('alert')).toHaveText('認証が必要です');
    expect(headers[0]!.authorization).toBe(`Bearer ${KEY}`);
  });
}
