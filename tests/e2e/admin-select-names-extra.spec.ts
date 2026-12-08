import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 管理画面の select の名前（2026-12-08）の追加観点（テスト役）。ビルドした /admin.html を実ブラウザで動かし、
// /api/admin/spots は page.route で差し替える（本番・D1・本物の管理キーには接続しない）。

const spot = {
  id: 'e2e-select',
  name: '名前の確認',
  category: 'rest',
  cost: 'free',
  lat: 35.1709,
  lon: 136.9084,
  address: '名古屋市中区栄3',
  conditions: '無料で休憩できる',
  facilities: ['ベンチ3台'],
  sourceUrl: 'https://example.com/source',
  sourceLabel: '現地調査記録',
  rights: '独自調査',
  verifiedAt: '2026-12-01',
  validUntil: '2027-12-01',
  published: true,
  fixture: false,
  amenities: { toilet: true, desk: false },
  photos: [
    { url: '/photos/a.jpg', role: 'spot' },
    { url: '/photos/b.jpg', role: 'landmark' },
  ],
};

async function openEditor(page: Page) {
  await page.route('**/api/admin/spots', async (route: Route) => {
    await route.fulfill({
      json: { revision: 1, data: { schemaVersion: 1, spots: [spot] } },
    });
  });
  await page.goto('/admin.html');
  await page.getByLabel('管理キー').fill('dummy-key-for-e2e');
  await page.getByRole('button', { name: 'ログイン' }).click();
  await page.getByRole('button', { name: '編集' }).first().click();
  await expect(
    page.getByRole('heading', { name: 'スポットを編集' }),
  ).toBeVisible();
}

const choice = (page: Page, label: string) =>
  page.getByRole('combobox', { name: label, exact: true });

/** 各 select の名前・名前のもとの要素が、同じ label の中の文字か（別の行のラベルを指していないか） */
async function selectNames(page: Page) {
  return page.locator('select').evaluateAll((selects) =>
    selects.map((select) => {
      const ids = (select.getAttribute('aria-labelledby') ?? '').split(' ');
      const sources = ids.map((id) => document.getElementById(id));
      const label = select.closest('label');
      return {
        text: sources.map((el) => el?.textContent?.trim() ?? '').join(' '),
        insideOwnLabel: sources.every(
          (el) => el !== null && label !== null && label.contains(el),
        ),
      };
    }),
  );
}

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'PC の幅で確かめる');
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('every select points its name at the text of its own label, also after a photo row is removed', async ({
  page,
}) => {
  await openEditor(page);
  await choice(page, 'カテゴリ').selectOption('smoking');
  const expected = [
    'カテゴリ',
    '料金',
    '喫煙所の屋内／屋外',
    '座れる人数の目安',
    '屋内（屋根付き）',
    'トイレ',
    '充電',
    '机',
    '自販機',
    '種別',
    '種別',
  ];
  expect(await selectNames(page)).toEqual(
    expected.map((text) => ({ text, insideOwnLabel: true })),
  );
  const roles = choice(page, '種別');
  await expect(roles).toHaveCount(2);
  await expect(roles.nth(1)).toHaveValue('landmark');

  // 1行目を消しても、残った行の名前は自分の行のラベル（値は2行目のもの）
  // 写真の1行目の「削除」（スポット一覧の「削除」ではない）
  await roles
    .first()
    .locator('xpath=ancestor::label[1]/..')
    .getByRole('button', { name: '削除', exact: true })
    .click();
  await expect(roles).toHaveCount(1);
  await expect(roles).toHaveValue('landmark');
  await expect(roles).toHaveAccessibleName('種別');
  expect(await selectNames(page)).toEqual(
    expected.slice(0, -1).map((text) => ({ text, insideOwnLabel: true })),
  );
  const duplicated = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
    return ids.filter((id, at) => ids.indexOf(id) !== at);
  });
  expect(duplicated).toEqual([]);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('clicking the text of every select label moves the focus to that select', async ({
  page,
}) => {
  await openEditor(page);
  await choice(page, 'カテゴリ').selectOption('smoking');
  const labels = [
    'カテゴリ',
    '料金',
    '喫煙所の屋内／屋外',
    '座れる人数の目安',
    '屋内（屋根付き）',
    'トイレ',
    '充電',
    '机',
    '自販機',
  ];
  for (const label of labels) {
    const select = choice(page, label);
    await page
      .locator('label', { has: select })
      .getByText(label, { exact: true })
      .click();
    await expect(select).toBeFocused();
  }
  // 写真の2行目の「種別」を押すと、2行目の select（1行目ではない）
  const second = choice(page, '種別').nth(1);
  await second
    .locator('xpath=ancestor::label[1]')
    .getByText('種別', { exact: true })
    .click();
  await expect(second).toBeFocused();
  await expect(second).toHaveValue('landmark');
});

test('keyboard: changes a select with the arrow keys and moves on with Tab, keeping the names', async ({
  page,
}) => {
  await openEditor(page);
  const category = choice(page, 'カテゴリ');
  await category.focus();
  const before = await category.inputValue();
  await page.keyboard.press('ArrowDown');
  await expect(category).not.toHaveValue(before);
  await expect(category).toHaveAccessibleName('カテゴリ');
  await page.keyboard.press('Tab');
  await expect(choice(page, '料金')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(choice(page, '料金')).toHaveAccessibleName('料金');

  // 3択：トイレ（あり）→ なし。名前は「トイレ」、説明に「未確認」
  const toilet = choice(page, 'トイレ');
  await expect(toilet).toHaveValue('yes');
  await toilet.focus();
  await page.keyboard.press('ArrowDown');
  await expect(toilet).toHaveValue('no');
  await expect(toilet).toHaveAccessibleName('トイレ');
  await expect(toilet).toHaveAccessibleDescription(/未確認/);
  await page.keyboard.press('Tab');
  await expect(choice(page, '充電')).toBeFocused();
});

test('the add form (before editing) has the same names', async ({ page }) => {
  await page.route('**/api/admin/spots', (route: Route) =>
    route.fulfill({
      json: { revision: 1, data: { schemaVersion: 1, spots: [] } },
    }),
  );
  await page.goto('/admin.html');
  await page.getByLabel('管理キー').fill('dummy-key-for-e2e');
  await page.getByRole('button', { name: 'ログイン' }).click();
  await expect(
    page.getByRole('heading', { name: '新しいスポットを追加' }),
  ).toBeVisible();
  for (const label of [
    'カテゴリ',
    '料金',
    '座れる人数の目安',
    '屋内（屋根付き）',
    'トイレ',
    '充電',
    '机',
    '自販機',
  ]) {
    await expect(page.getByLabel(label, { exact: true })).toHaveCount(1);
    await expect(choice(page, label)).toHaveAccessibleName(label);
  }
  expect((await selectNames(page)).every((name) => name.insideOwnLabel)).toBe(
    true,
  );
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
