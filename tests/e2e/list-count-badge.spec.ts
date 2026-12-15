import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

// 一覧ボタンの件数の丸で、数字が下にずれていた（2026-12-12、オーナーが iPhone の実機で報告）。
// 丸は box-sizing: border-box で高さ19px・上下の枠2pxなので、行の高さが中身の15pxと同じでないと、
// 数字が丸の真ん中から外れる。どの幅でも「行の高さ＋上下の枠＝丸の高さ」であることを確かめる。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8'));

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
});

test('the number in the list button badge is vertically centred', async ({
  page,
}) => {
  await page.goto('/');
  const badge = page.locator('[data-count]');
  await expect(badge).toBeVisible();
  const m = await badge.evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      height: el.getBoundingClientRect().height,
      lineHeight: parseFloat(s.lineHeight),
      borders: parseFloat(s.borderTopWidth) + parseFloat(s.borderBottomWidth),
      paddingY: parseFloat(s.paddingTop) + parseFloat(s.paddingBottom),
    };
  });
  expect(m.lineHeight + m.borders + m.paddingY).toBeCloseTo(m.height, 0);
});
