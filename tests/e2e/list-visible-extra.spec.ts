import { readFileSync } from 'node:fs';
import { test, expect, type Locator, type Page } from '@playwright/test';
import {
  type Box,
  bar,
  closeNotice,
  expectAccessible,
  hasWebGl,
  listButton,
  peekHeight,
  results,
  resultsGrip,
  sheetHeight,
  waitUntilSteady,
} from './helpers';

// テスト役の追加（2026-12-20 開いた一覧をちゃんと見えるようにする）。list-visible.spec.ts で見ていない点を確かめる。
// - 一覧の高さが 170px と 206px の間になる画面（高さ 390〜462）とその前後の、偶数・奇数の高さでの地図の合わせ込み
// - 一覧を開いたままの回転・大きさの変更（799px と 800px の境目も）
// - PC の作りのいちばん狭い幅で、キーボードだけで検索条件から押す
// - 一覧ボタンをキーボードで開け閉めしたときの色
// - 徒歩の注記が、799px の小さい表示では消え、800px では出ること
// - 位置情報を断った知らせが小さい一覧に重なっている間の操作と、閉じた後の見え方

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};
/** 5件を入れるズームが、下のどの大きさでも最小（13）より大きい現在地 */
const FITS = { latitude: 35.167, longitude: 136.8955 };
const FROM_HERE = '現在地から近い順 · 直線距離';

const locateButton = (page: Page) => page.locator('[data-locate-button]');
const sortLine = (page: Page) => page.locator('#results header p');
const me = (page: Page) => page.getByRole('img', { name: '現在地' });
const filterToggle = (page: Page) =>
  page.getByRole('button', { name: /^検索条件を(開く|閉じる)/ });
const filterPanel = (page: Page) =>
  page.getByRole('region', { name: 'こだわり条件メニュー' });
const boxOf = async (target: Locator): Promise<Box> =>
  (await target.boundingBox())!;

async function start(page: Page) {
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  await expect(me(page)).toBeAttached();
}
/** 一覧・現在地の印・地図のズームが止まるまで待つ */
async function settle(page: Page) {
  await waitUntilSteady(
    async () => [
      await results(page).boundingBox(),
      await me(page).boundingBox(),
      await page.locator('[data-zoom]').getAttribute('data-zoom'),
    ],
    '一覧と地図が落ち着く',
  );
}
/** 最初のカードの名前の真ん中が、ほかの物に覆われずに見えている */
async function expectFirstNameShown(page: Page) {
  const title = results(page).locator('article h2 > button').first();
  expect(
    await title.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return el.contains(
        document.elementFromPoint(
          box.x + box.width / 2,
          box.y + box.height / 2,
        ),
      );
    }),
  ).toBe(true);
}

test.beforeEach(async ({ page }) => {
  // スポットの確認期限（validUntil）が実行日で変わらないよう、日付を固定する
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
});
test.use({ geolocation: FITS, permissions: ['geolocation'] });

test.describe('phone widths', () => {
  // 画面の大きさは各テストで変えるので、スマホの設定の mobile で1回だけ確かめる
  test.skip(({ viewport }) => viewport?.width !== 390, 'スマホ幅だけの大きさ');

  // 高さ 390〜462 では一覧の高さが 50dvh − 25px になり、奇数の高さでは 0.5px の端数が出る
  for (const height of [
    388, 389, 391, 430, 431, 461, 462, 463, 480, 481, 553, 559, 560, 561,
  ])
    test(`375×${height}: the five nearest pins stay above the open list`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 375, height });
      await start(page);
      test.skip(!(await hasWebGl(page)), '地図を作れない環境ではピンが出ない');
      await locateButton(page).click();
      await expect(sortLine(page)).toHaveText(FROM_HERE);
      await settle(page);
      expect(await sheetHeight(page)).toBe(peekHeight(page));

      const ids = await results(page)
        .getByRole('article')
        .evaluateAll((cards) =>
          cards.slice(0, 5).map((card) => card.id.replace('spot-', '')),
        );
      expect(ids).toHaveLength(5);
      const sheet = await boxOf(results(page));
      const search = await boxOf(
        page.getByRole('region', { name: 'スポット検索' }),
      );
      const outside: string[] = [];
      for (const id of ids) {
        const pin = await boxOf(page.locator(`[data-spot-id="${id}"] svg`));
        if (
          pin.y < search.y + search.height ||
          pin.y + pin.height > sheet.y ||
          pin.x < 0 ||
          pin.x + pin.width > 375
        )
          outside.push(id);
      }
      expect(outside, '一覧と検索欄の間に入っていないピン').toEqual([]);
      // 現在地の印の中心は、一覧の上端より上にある
      const here = await boxOf(me(page));
      expect(sheet.y - (here.y + here.height / 2)).toBeGreaterThanOrEqual(16);
    });

  test('the open list follows the screen when it turns or changes size', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await start(page);
    test.skip(!(await hasWebGl(page)), '地図を作れない環境では印が動かない');
    await locateButton(page).click();
    await expect(sortLine(page)).toHaveText(FROM_HERE);
    // 地図の移動（アニメーション）が終わってから回す
    await settle(page);
    for (const size of [
      { width: 664, height: 390 },
      { width: 390, height: 664 },
      { width: 320, height: 568 },
      { width: 390, height: 844 },
      { width: 799, height: 700 },
    ]) {
      const name = `${size.width}×${size.height}`;
      await page.setViewportSize(size);
      await expect
        .poll(() => sheetHeight(page), { message: name })
        .toBe(peekHeight(page));
      await settle(page);
      const sheet = await boxOf(results(page));
      expect(sheet.y + sheet.height, name).toBeLessThanOrEqual(size.height + 1);
      if (await locateButton(page).isVisible()) {
        const button = await boxOf(locateButton(page));
        expect(
          Math.abs(sheet.y - button.y - button.height - 12),
          name,
        ).toBeLessThan(1);
      }
    }
    // 800px からは左の一覧になり、799px へ戻すと小さい表示に戻る
    await page.setViewportSize({ width: 800, height: 700 });
    await expect
      .poll(() => sheetHeight(page))
      .toBeGreaterThan(peekHeight(page));
    expect((await boxOf(results(page))).width).toBeLessThanOrEqual(412);
    await page.setViewportSize({ width: 799, height: 700 });
    await expect.poll(() => sheetHeight(page)).toBe(peekHeight(page));
  });

  test('the note about the walking time follows the 799px / 800px boundary', async ({
    page,
  }) => {
    const note = results(page).getByText(/^徒歩分数は直線距離を分速80m/);
    await page.setViewportSize({ width: 799, height: 700 });
    await start(page);
    await locateButton(page).click();
    await expect(sortLine(page)).toHaveText(FROM_HERE);
    await expect(note).toBeHidden();
    await page.setViewportSize({ width: 800, height: 700 });
    await expect(note).toBeVisible();
    await page.setViewportSize({ width: 799, height: 700 });
    await expect(note).toBeHidden();
  });

  for (const size of [
    { width: 390, height: 664 },
    { width: 375, height: 553 },
    { width: 320, height: 568 },
  ])
    test(`${size.width}×${size.height}: the refusal notice leaves the small list usable, and the first spot shows after it is closed`, async ({
      page,
    }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'geolocation', {
          configurable: true,
          value: {
            getCurrentPosition: (
              _ok: PositionCallback,
              fail: PositionErrorCallback,
            ) => fail({ code: 1 } as GeolocationPositionError),
            watchPosition: () => 1,
            clearWatch: () => undefined,
          },
        });
      });
      await page.setViewportSize(size);
      await page.goto('/');
      await filterToggle(page).click();
      await page.getByLabel('検索する地域').selectOption('hisaya');
      await filterPanel(page)
        .getByRole('button', { name: '現在地から探す' })
        .click();
      await expect(bar(page)).toBeVisible();
      const peek = peekHeight(page);
      await expect.poll(() => sheetHeight(page)).toBe(peek);
      // つまみは、知らせが出ている間も押せる
      await resultsGrip(page).click();
      await expect.poll(() => sheetHeight(page)).toBeGreaterThan(peek);
      await waitUntilSteady(() => boxOf(resultsGrip(page)), 'つまみが止まる');
      const grip = await boxOf(resultsGrip(page));
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
      await page.mouse.down();
      await page.mouse.move(grip.x + grip.width / 2, grip.y + 100, {
        steps: 5,
      });
      await page.mouse.up();
      await expect.poll(() => sheetHeight(page)).toBe(peek);
      await expect(bar(page)).toBeVisible();
      // 知らせを閉じると、最初のカードの名前が見えて、押せる
      await closeNotice(page).click();
      await expect(bar(page)).toHaveCount(0);
      expect(await sheetHeight(page)).toBe(peek);
      await waitUntilSteady(() => boxOf(results(page)), '一覧が止まる');
      await expectFirstNameShown(page);
      await results(page).locator('article h2 > button').first().click();
      await expect(page.locator('#selected-place-title')).toBeVisible();
    });

  test('the grip moves between the sizes with the keyboard and by dragging', async ({
    page,
  }) => {
    await start(page);
    await locateButton(page).click();
    await settle(page);
    const peek = peekHeight(page);
    expect(await sheetHeight(page)).toBe(peek);
    await resultsGrip(page).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => sheetHeight(page)).toBeGreaterThan(peek);
    await settle(page);
    const half = await sheetHeight(page);
    await page.keyboard.press('Space');
    await expect.poll(() => sheetHeight(page)).toBeGreaterThan(half);
    const pull = async (distance: number) => {
      await settle(page);
      const grip = await boxOf(resultsGrip(page));
      const x = grip.x + grip.width / 2;
      const y = grip.y + grip.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + distance, { steps: 5 });
      await page.mouse.up();
    };
    await pull(80);
    await expect.poll(() => sheetHeight(page)).toBe(half);
    await pull(80);
    await expect.poll(() => sheetHeight(page)).toBe(peek);
    await pull(-80);
    await expect.poll(() => sheetHeight(page)).toBe(half);
  });
});

test.describe('the layout for PC widths', () => {
  test.skip(({ viewport }) => viewport?.width === 390, 'PC 幅だけの確認');
  test.skip(({ viewport }) => viewport?.width === 320, 'PC 幅だけの確認');

  for (const width of [800, 1280])
    test(`${width}px: 「現在地から探す」 in the filters works with the keyboard only`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 720 });
      await start(page);
      await filterToggle(page).focus();
      await page.keyboard.press('Enter');
      const locate = filterPanel(page).getByRole('button', {
        name: '現在地から探す',
      });
      for (let i = 0; i < 20; i++) {
        if (await locate.evaluate((el) => el === document.activeElement)) break;
        await page.keyboard.press('Tab');
      }
      await expect(locate).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(filterPanel(page)).toHaveCount(0);
      await expect(filterToggle(page)).toBeFocused();
      await expect(sortLine(page)).toHaveText(FROM_HERE);
      await settle(page);
      await expect(filterToggle(page)).toBeFocused();
      await expectFirstNameShown(page);
      await expectAccessible(page);
    });

  test('the list button keeps a white icon when used with the keyboard', async ({
    page,
  }) => {
    await start(page);
    const color = () =>
      listButton(page).evaluate((el) => getComputedStyle(el).color);
    await listButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(listButton(page)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(color).toBe('rgb(255, 255, 255)');
    await listButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(listButton(page)).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(color).toBe('rgb(65, 73, 75)');
  });
});
