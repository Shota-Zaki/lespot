import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 保存・口コミ・アカウント・規約ページ（I-28〜I-31）を、ログインしていない利用者の目線で確かめる。
// API は Cloudflare Worker にしか無いので、ここでは応答を差し替える。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8'));

async function expectAccessible(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

async function openNoritake(page: Page) {
  await page.goto('/');
  await page.getByLabel('スポット名・場所').fill('ノリタケ');
  await page.getByRole('option', { name: /ノリタケの森/ }).click();
  await expect(
    page.getByRole('heading', { name: 'ノリタケの森' }),
  ).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  // スポットの確認期限（validUntil）が実行日で変わらないよう、日付を固定する
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
});

test('saves a place on the device and lists it without calling the account API', async ({
  page,
}) => {
  const accountCalls: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (/^\/api\/(auth|favorites|reviews|account)/.test(pathname))
      accountCalls.push(pathname);
  });
  await openNoritake(page);
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(
    page.getByRole('button', { name: '保存済み', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');

  // スマートフォンでは詳細のシートが下のボタンに重なるので、先に閉じる
  await page.getByRole('button', { name: 'スポット詳細を閉じる' }).click();
  await page.getByRole('button', { name: '保存済みの場所' }).click();
  const sheet = page.getByRole('dialog', { name: '保存済みの場所' });
  await expect(sheet.getByText('この端末に保存しています')).toBeVisible();
  await expect(sheet.getByText('ノリタケの森')).toBeVisible();
  await expectAccessible(page);

  // 開き直しても残る（端末内に保存している）
  await page.reload();
  await page.getByRole('button', { name: '保存済みの場所' }).click();
  await expect(
    page
      .getByRole('dialog', { name: '保存済みの場所' })
      .getByText('ノリタケの森'),
  ).toBeVisible();
  // ログインしていない閲覧では、ログイン・保存・口コミのAPIを呼ばない
  expect(accountCalls).toEqual([]);
});

test('shows reviews on demand and asks for login to write', async ({
  page,
}) => {
  let reviewRequests = 0;
  await page.route('**/api/reviews?*', (r) => {
    reviewRequests += 1;
    return r.fulfill({
      json: {
        reviews: [
          {
            id: 'r1',
            authorName: 'のだ',
            body: '屋根があって雨の日も座れた',
            createdAt: '2026-12-01T03:00:00.000Z',
          },
        ],
      },
    });
  });
  await page.route('**/api/auth-providers', (r) =>
    r.fulfill({ json: { google: true, line: true } }),
  );
  await page.route('**/api/auth/get-session', (r) => r.fulfill({ json: null }));
  await openNoritake(page);
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click();
  // 押すまでは読み込まない
  expect(reviewRequests).toBe(0);
  await page.getByRole('button', { name: '口コミを見る' }).click();
  await expect(page.getByText('屋根があって雨の日も座れた')).toBeVisible();
  expect(reviewRequests).toBe(1);
  await expect(page.getByRole('textbox', { name: '口コミを書く' })).toHaveCount(
    0,
  );
  await expectAccessible(page);

  await page.getByRole('button', { name: 'ログインして書く' }).click();
  await expect(
    page.getByRole('button', { name: 'Googleでログイン' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'LINEでログイン' }),
  ).toBeVisible();
  await expectAccessible(page);
});

test('says login is not ready where the API does not exist', async ({
  page,
}) => {
  await page.route('**/api/auth-providers', (r) =>
    r.fulfill({ status: 404, body: '' }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'アカウント' }).click();
  await expect(
    page
      .getByRole('dialog', { name: 'アカウント' })
      .getByText(/ログインは準備中です/),
  ).toBeVisible();
  await expectAccessible(page);
});

test('serves the terms and privacy pages', async ({ page }) => {
  for (const [path, title] of [
    ['/terms.html', '利用規約'],
    ['/privacy.html', 'プライバシーポリシー'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(title);
    await expectAccessible(page);
  }
});
