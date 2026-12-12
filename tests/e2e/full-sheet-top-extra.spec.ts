import { readFileSync } from 'node:fs';
import { test, expect, type Locator, type Page } from '@playwright/test';

// full-sheet-top.spec.ts の追加の確かめ（テスト役、2026-12-12）。
// Escape だけで閉じたときのフォーカス、キーボードだけの操作、full→half→peek→閉じる、
// 一覧から詳細へ切り替えたとき、横向き、PC 幅で × を押したときのフォーカスと重ね順。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};

type Box = { x: number; y: number; width: number; height: number };

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
});

const SIZES = [
  { width: 390, height: 844 },
  { width: 390, height: 664 },
  { width: 320, height: 740 },
  { width: 390, height: 600 },
];

const listButton = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/ });
const listButtonAnyState = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/, includeHidden: true });
const results = (page: Page) => page.locator('#results');
const grip = (page: Page) =>
  results(page).getByRole('button', { name: 'シートを拡大または縮小' });
const closeResults = (page: Page) =>
  page.getByRole('button', { name: '結果一覧を閉じる' });
const title = (page: Page) => page.locator('#results-title');
const placeSheet = (page: Page) =>
  page.locator('section[aria-labelledby="selected-place-title"]');

async function boxOf(target: Locator): Promise<Box> {
  return (await target.boundingBox())!;
}

async function sheetHeight(page: Page) {
  return results(page).evaluate((el) => (el as HTMLElement).offsetHeight);
}

async function waitSettled(page: Page) {
  let last = -1;
  await expect
    .poll(async () => {
      const now = await sheetHeight(page);
      const settled = now === last;
      last = now;
      return settled;
    })
    .toBe(true);
  return last;
}

async function start(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
}

async function openFull(page: Page) {
  await listButton(page).click();
  await expect(results(page)).toBeVisible();
  const half = await waitSettled(page);
  await grip(page).click();
  await expect.poll(() => sheetHeight(page)).toBeGreaterThan(half);
  await expect(listButton(page)).toBeHidden();
}

async function dragGrip(page: Page, dy: number) {
  const box = await boxOf(grip(page));
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy, { steps: 5 });
  await page.mouse.up();
}

async function activeIsBody(page: Page) {
  return page.evaluate(
    () => document.activeElement === document.body || !document.activeElement,
  );
}

async function expectOnTop(target: Locator, what: string) {
  const onTop = await target.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const top = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2,
    );
    return top && element.contains(top)
      ? true
      : (top?.outerHTML.slice(0, 200) ?? '(なし)');
  });
  expect(onTop, `${what} の中心で押せる`).toBe(true);
}

test.describe('on phone widths (extra)', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'スマホ幅だけの動き');

  for (const size of SIZES) {
    const name = `${size.width}×${size.height}`;

    test(`${name}: Escape from full (first close in the page) moves focus back to the list button`, async ({
      page,
    }) => {
      await start(page, size);
      await openFull(page);
      await title(page).focus();
      await page.keyboard.press('Escape');
      await expect(results(page)).toHaveCount(0);
      await expect(listButton(page)).toBeVisible();
      await expect(listButton(page)).toBeFocused();
      expect(await activeIsBody(page)).toBe(false);
    });

    test(`${name}: keyboard only — open, grow to full with Enter on the grip, Tab to ×, Enter closes and focus returns`, async ({
      page,
    }) => {
      await start(page, size);
      await listButton(page).focus();
      await page.keyboard.press('Enter');
      await expect(results(page)).toBeVisible();
      const half = await waitSettled(page);
      await grip(page).focus();
      await page.keyboard.press('Enter');
      await expect.poll(() => sheetHeight(page)).toBeGreaterThan(half);
      await expect(listButton(page)).toBeHidden();
      // つまみから Tab で × へ（見出しは tabIndex -1）
      await page.keyboard.press('Tab');
      await expect(closeResults(page)).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(results(page)).toHaveCount(0);
      await expect(listButton(page)).toBeFocused();
      await expect(listButton(page)).toHaveAttribute('aria-pressed', 'false');
    });
  }

  for (const size of [SIZES[0]!, SIZES[3]!]) {
    const name = `${size.width}×${size.height}`;

    test(`${name}: full → half → peek → closed with the grip shows the list button at each step`, async ({
      page,
    }) => {
      await start(page, size);
      // 390×600 の peek では、位置情報の知らせがつまみの上に重なる（origin/main でも同じ。今回の対象外）。
      // ここでは full から閉じるまでの流れを見るため、知らせを先に閉じる
      await page
        .getByRole('button', { name: '通知を閉じる' })
        .click({ timeout: 3000 })
        .catch(() => undefined);
      await openFull(page);
      const full = await sheetHeight(page);

      await dragGrip(page, 80);
      await expect.poll(() => sheetHeight(page)).toBeLessThan(full);
      await expect(listButton(page)).toBeVisible();
      await expect(listButton(page)).toHaveAttribute('aria-pressed', 'true');
      const half = await waitSettled(page);

      await dragGrip(page, 80);
      await expect.poll(() => sheetHeight(page)).toBeLessThan(half);
      await expect(listButton(page)).toBeVisible();
      await waitSettled(page);

      await dragGrip(page, 80);
      await expect(results(page)).toHaveCount(0);
      await expect(listButton(page)).toBeVisible();
      await expect(listButton(page)).toHaveAttribute('aria-pressed', 'false');

      // 開き直すと half（full の状態が残って一覧ボタンが隠れたままにならない）
      await listButton(page).click();
      await expect(results(page)).toBeVisible();
      await expect(listButton(page)).toBeVisible();
    });

    test(`${name}: closing half with × still returns focus to the list button`, async ({
      page,
    }) => {
      await start(page, size);
      await listButton(page).click();
      await expect(results(page)).toBeVisible();
      await closeResults(page).click();
      await expect(results(page)).toHaveCount(0);
      await expect(listButton(page)).toBeFocused();
    });

    test(`${name}: opening a spot from the full list shows the list button again, closing details does not drop focus to body`, async ({
      page,
    }) => {
      await start(page, size);
      await openFull(page);
      const card = results(page).getByRole('article').first();
      await card.getByRole('button').first().click();
      await expect(placeSheet(page)).toBeVisible();
      await expect(listButton(page)).toBeVisible();
      await expectOnTop(listButton(page), '一覧ボタン');
      await page.getByRole('button', { name: 'スポット詳細を閉じる' }).click();
      await expect(placeSheet(page)).toHaveCount(0);
      expect(await activeIsBody(page)).toBe(false);
    });
  }

  test('landscape 664×390: the full sheet starts below the search box and × is pressable', async ({
    page,
  }) => {
    await start(page, { width: 664, height: 390 });
    await listButton(page).click();
    await expect(results(page)).toBeVisible();
    await waitSettled(page);
    await grip(page).click();
    await expect(listButtonAnyState(page)).toBeHidden();
    await waitSettled(page);
    const sheet = await boxOf(results(page));
    const search = await boxOf(
      page.locator('section[aria-label="スポット検索"]'),
    );
    expect(sheet.y).toBeGreaterThanOrEqual(search.y + search.height);
    await expectOnTop(closeResults(page), '×');
    await expectOnTop(grip(page), 'つまみ');
    await closeResults(page).click();
    await expect(results(page)).toHaveCount(0);
    await expect(listButton(page)).toBeFocused();
  });

  // 背の低い横向きでも、full は half より低くならない（2026-12-12 の手直し）
  for (const size of [
    { width: 740, height: 360 },
    { width: 664, height: 390 },
  ]) {
    test(`landscape ${size.width}×${size.height}: the full sheet is at least as tall as the half sheet`, async ({
      page,
    }) => {
      await start(page, size);
      await listButton(page).click();
      await expect(results(page)).toBeVisible();
      const half = await waitSettled(page);
      await grip(page).click();
      await expect(listButtonAnyState(page)).toBeHidden();
      const full = await waitSettled(page);
      expect(full).toBeGreaterThanOrEqual(half);
      const sheet = await boxOf(results(page));
      const search = await boxOf(
        page.locator('section[aria-label="スポット検索"]'),
      );
      expect(sheet.y).toBeGreaterThanOrEqual(search.y + search.height);
      await expectOnTop(closeResults(page), '×');
      await expectOnTop(grip(page), 'つまみ');
    });
  }

  test('390×844: closing the full list while the spots failed to load moves the focus to the list heading, not body', async ({
    page,
  }) => {
    await page.route('**/api/spots', (r) =>
      r.fulfill({ status: 500, json: { error: 'unavailable' } }),
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    // 読み込みに失敗すると、一覧が自動で開いて失敗を知らせる
    await expect(
      results(page).getByText('スポットを読み込めませんでした'),
    ).toBeVisible();
    const half = await waitSettled(page);
    await grip(page).click();
    await expect.poll(() => sheetHeight(page)).toBeGreaterThan(half);
    await expect(listButtonAnyState(page)).toBeHidden();
    await closeResults(page).click();
    // 閉じても失敗の間は一覧が残る（full のまま）。フォーカスは見出しへ
    await expect(results(page)).toBeVisible();
    await expect(title(page)).toBeFocused();
    expect(await activeIsBody(page)).toBe(false);
  });
});

test('on PC widths × returns focus to the list button and the sheet stays under the top-right column', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'PC の幅だけの確認');
  await start(page, { width: 1280, height: 800 });
  await listButton(page).click();
  await expect(results(page)).toBeVisible();
  // PC では full のクラスが付いても z-index・隠すクラスは効かない
  expect(
    await results(page).evaluate((el) => getComputedStyle(el).zIndex),
  ).toBe('1050');
  await expect(listButton(page)).toBeVisible();
  await closeResults(page).click();
  await expect(results(page)).toHaveCount(0);
  await expect(listButton(page)).toBeFocused();
});
