import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

// 端末に残っている保存済みの ID のうち、先頭が - のものは読み込み時に黙って捨てる。
// ほかの ID（形は合うが、もう掲載していないスポットを含む）は今までどおり読む。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8'));
const STORAGE_KEY = 'lespot.favorites.v1';

test.beforeEach(async ({ page }) => {
  // スポットの確認期限（validUntil）が実行日で変わらないよう、日付を固定する
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
});

test('ignores a saved id that starts with a hyphen and keeps the others', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const accountCalls: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (/^\/api\/(auth|favorites|reviews|account)/.test(pathname))
      accountCalls.push(pathname);
  });
  const saved = ['-a', 'noritake-garden', 'gone-spot', '-'];
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key!, value!),
    [STORAGE_KEY, JSON.stringify(saved)],
  );

  await page.goto('/');
  await page.getByRole('button', { name: '保存済みの場所' }).click();
  const sheet = page.getByRole('dialog', { name: '保存済みの場所' });
  await expect(sheet.getByText('この端末に保存しています')).toBeVisible();
  await expect(sheet.getByText('ノリタケの森')).toBeVisible();
  await expect(sheet.getByRole('listitem')).toHaveCount(1);
  // 形の合う「もう無いスポット」は1件と数える。先頭が - の2件は数えない
  await expect(
    sheet.getByText(
      '掲載が終わったスポットが1件あります（一覧には出ません）。',
    ),
  ).toBeVisible();

  // 読み込むだけでは、端末の値を書き換えない
  expect(
    await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY),
  ).toBe(JSON.stringify(saved));
  expect(errors).toEqual([]);
  expect(accountCalls).toEqual([]);
});
