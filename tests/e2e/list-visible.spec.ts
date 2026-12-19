import { readFileSync } from 'node:fs';
import { test, expect, type Locator, type Page } from '@playwright/test';
import {
  type Box,
  expectAccessible,
  hasWebGl,
  intersects,
  listButton,
  peekHeight,
  results,
  resultsGrip,
  sheetHeight,
  waitUntilSteady,
} from './helpers';

// 「現在地から探す」や地域の選択で開いた一覧が、ちゃんと見えること（2026-12-20）。
// 1. スマホ幅の小さい表示（peek）に、最初のスポットのカードの直線距離までが入る
// 2. PC 幅でも、検索条件の「現在地から探す」を押すと面が閉じて一覧が見える
// 3. 一覧を開いている間、右上の一覧ボタンのアイコンが見える
// API は Cloudflare Worker にしか無いので、ここでは応答を差し替える。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};
/** 名古屋駅（初期データで3km以内に19件） */
const NAGOYA = { latitude: 35.1709, longitude: 136.8815 };
const TOKYO = { latitude: 35.6812, longitude: 139.7671 };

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
}
async function settledHeight(page: Page) {
  await waitUntilSteady(async () => {
    const { y, height } = await boxOf(results(page));
    return [y, height];
  }, '一覧のシートが落ち着く');
  return sheetHeight(page);
}
/** つまみを下へ引いて一段小さくする（peek からは閉じる） */
async function pullDown(page: Page) {
  const box = await boxOf(resultsGrip(page));
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 80, { steps: 5 });
  await page.mouse.up();
}
/** 部品の箱が一覧の箱と画面の中に全部入り、上の端でも下の端でも、ほかの物に覆われていない */
async function expectShownInList(target: Locator, name: string) {
  await expect(target, name).toHaveCount(1);
  const state = await target.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const sheet = document.querySelector('#results')!.getBoundingClientRect();
    const seen = [box.top + 1, box.bottom - 1].every((y) =>
      el.contains(document.elementFromPoint(box.left + box.width / 2, y)),
    );
    return {
      inside:
        box.height > 0 &&
        box.top >= sheet.top &&
        box.bottom <= Math.min(sheet.bottom, innerHeight),
      seen,
      top: box.top - sheet.top,
      bottom: box.bottom - sheet.top,
      sheet: sheet.height,
    };
  });
  expect(state, name).toMatchObject({ inside: true, seen: true });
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

test.describe('the small list on phone widths', () => {
  // 画面の大きさは各テストで変えるので、スマホの設定の mobile で1回だけ確かめる
  test.skip(({ viewport }) => viewport?.width !== 390, 'スマホ幅だけの大きさ');
  test.use({ geolocation: NAGOYA, permissions: ['geolocation'] });

  // 最初のスポットが「地下鉄名古屋駅・親子ベンチ（東改札外）」（スマホの幅では名前が2行）で、
  // 持ち上がった現在地ボタンからどのピンも 19px 以上離れている（ボタンが隠れない）現在地。合わせ込みの式から選んだ
  for (const [size, latitude, longitude] of [
    [{ width: 390, height: 664 }, 35.1685, 136.8803],
    [{ width: 390, height: 844 }, 35.1637, 136.8815],
    [{ width: 320, height: 740 }, 35.1706, 136.8803],
    [{ width: 320, height: 568 }, 35.1646, 136.8803],
    [{ width: 375, height: 553 }, 35.1646, 136.8809],
    [{ width: 600, height: 800 }, 35.1712, 136.8818],
  ] as const)
    test(`${size.width}×${size.height}: shows the first spot without scrolling, from the button and from an area`, async ({
      page,
      context,
    }) => {
      await context.setGeolocation({ latitude, longitude });
      await page.setViewportSize(size);
      await start(page);
      await expect(me(page)).toBeAttached();
      await locateButton(page).click();
      await expect(sortLine(page)).toHaveText('現在地から近い順 · 直線距離');
      // この6つの大きさは、どれも上限の 206px になる
      expect(peekHeight(page)).toBe(206);
      expect(await settledHeight(page)).toBe(206);
      await expect(locateButton(page)).toHaveAttribute('aria-busy', 'false');

      const card = results(page).getByRole('article').first();
      await expect(card).toHaveAccessibleName(
        '地下鉄名古屋駅・親子ベンチ（東改札外）',
      );
      await expectShownInList(card.locator('h2 > button'), '名前');
      await expectShownInList(card.getByLabel(/^現在地から徒歩/), '徒歩の目安');
      await expectShownInList(card.getByText(/^直線/), '直線距離');
      await expectAccessible(page);

      // 現在地ボタンは一覧の 12px 上で、右上の列と重ならない
      await expect(locateButton(page)).toBeVisible();
      const button = await boxOf(locateButton(page));
      const sheet = await boxOf(results(page));
      expect(Math.abs(sheet.y - button.y - button.height - 12)).toBeLessThan(1);
      for (const other of [
        page.getByRole('button', { name: 'アカウント', exact: true }),
        page.getByRole('button', { name: '使い方・情報', exact: true }),
        listButton(page),
      ])
        expect(intersects(button, await boxOf(other))).toBe(false);

      // 地域を選んで開いたときも同じ高さ
      await page.getByRole('button', { name: '結果一覧を閉じる' }).click();
      await expect(results(page)).toHaveCount(0);
      await filterToggle(page).click();
      await page.getByLabel('検索する地域').selectOption('hisaya');
      await filterToggle(page).click();
      await expect(sortLine(page)).toHaveText('久屋大通から近い順 · 直線距離');
      expect(await settledHeight(page)).toBe(206);
    });

  test('the note about the walking time is left out only in the small size', async ({
    page,
  }) => {
    const note = results(page).getByText(/^徒歩分数は直線距離を分速80m/);
    await start(page);
    await expect(me(page)).toBeAttached();
    await locateButton(page).click();
    await expect(sortLine(page)).toHaveText('現在地から近い順 · 直線距離');
    await expect(note).toBeHidden();
    // 徒歩の数字の「約」は残る
    await expect(
      results(page)
        .getByLabel(/^現在地から徒歩約\d+分（直線距離からの目安）$/)
        .first(),
    ).toBeVisible();
    const peek = await settledHeight(page);
    await resultsGrip(page).click();
    await expect.poll(() => sheetHeight(page)).toBeGreaterThan(peek);
    const half = await settledHeight(page);
    await expectShownInList(note, 'half の注記');
    await resultsGrip(page).click();
    await expect.poll(() => sheetHeight(page)).toBeGreaterThan(half);
    await settledHeight(page);
    await expectShownInList(note, 'full の注記');
    await pullDown(page);
    await expect.poll(() => sheetHeight(page)).toBe(half);
    await expect(note).toBeVisible();
    await settledHeight(page);
    await pullDown(page);
    await expect.poll(() => sheetHeight(page)).toBe(peek);
    await expect(note).toBeHidden();
  });

  // 一覧の高さを余白に足さないと、5件のうちのどれかが一覧に 39px 以上入ってしまい、
  // 足すとズーム 13.2 以上で5件とも入る現在地。合わせ込みの式から選んだ
  for (const [size, latitude, longitude] of [
    [{ width: 390, height: 664 }, 35.1705, 136.8975],
    [{ width: 390, height: 844 }, 35.1645, 136.898],
    [{ width: 320, height: 740 }, 35.1645, 136.898],
    [{ width: 320, height: 568 }, 35.1675, 136.9005],
    [{ width: 375, height: 553 }, 35.17, 136.8985],
  ] as const)
    test(`${size.width}×${size.height}: the list hides neither the current location nor the nearest pins`, async ({
      page,
      context,
    }) => {
      await context.setGeolocation({ latitude, longitude });
      await page.setViewportSize(size);
      await start(page);
      test.skip(!(await hasWebGl(page)), '地図を作れない環境ではピンが出ない');
      await expect(me(page)).toBeAttached();
      await locateButton(page).click();
      await settledHeight(page);
      const ids = await results(page)
        .getByRole('article')
        .evaluateAll((cards) =>
          cards.slice(0, 5).map((card) => card.id.replace('spot-', '')),
        );
      expect(ids).toHaveLength(5);
      const map = page.locator('[data-zoom]');
      await waitUntilSteady(
        async () => [
          await map.getAttribute('data-zoom'),
          await page.locator(`[data-spot-id="${ids[0]}"]`).boundingBox(),
        ],
        '地図が落ち着く',
      );
      const sheet = await boxOf(results(page));
      const here = await boxOf(me(page));
      const frame = await boxOf(map);
      // 現在地の印は画面の中心のままで、一覧の上端との間に 16px 以上ある
      expect(
        Math.abs(here.y + here.height / 2 - (frame.y + frame.height / 2)),
      ).toBeLessThanOrEqual(2);
      expect(sheet.y - (here.y + here.height / 2)).toBeGreaterThanOrEqual(16);

      // 近い順5件のピンは、一覧と上の部品（検索欄・右上の列）を避けて入る
      const zoom = Number(await map.getAttribute('data-zoom'));
      // 最小ズームでは入らないことがあるので、そうでない場面で確かめていることを先に見る
      expect(zoom).toBeGreaterThan(13);
      const search = await boxOf(
        page.getByRole('region', { name: 'スポット検索' }),
      );
      for (const id of ids) {
        const pin = await boxOf(page.locator(`[data-spot-id="${id}"] svg`));
        expect(pin.y, id).toBeGreaterThanOrEqual(search.y + search.height);
        expect(pin.y + pin.height, id).toBeLessThanOrEqual(sheet.y);
        expect(pin.x, id).toBeGreaterThanOrEqual(0);
        expect(
          intersects(pin, await boxOf(listButton(page))),
          `${id} と一覧ボタン`,
        ).toBe(false);
      }
    });

  for (const [size, height] of [
    [{ width: 740, height: 360 }, 170],
    [{ width: 664, height: 390 }, 170],
    [{ width: 568, height: 320 }, 170],
    [{ width: 375, height: 431 }, 191],
    [{ width: 320, height: 480 }, 206],
    [{ width: 390, height: 664 }, 206],
  ] as const)
    test(`${size.width}×${size.height}: ${height}px high, and half is higher`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await start(page);
      await expect(me(page)).toBeAttached();
      await locateButton(page).click();
      await expect(results(page)).toBeVisible();
      expect(peekHeight(page)).toBe(height);
      expect(await settledHeight(page)).toBe(height);
      await resultsGrip(page).click();
      await expect.poll(() => sheetHeight(page)).toBeGreaterThan(height);
      // 一段下げると peek に戻り、もう一段下げると閉じる
      await settledHeight(page);
      await pullDown(page);
      await expect.poll(() => sheetHeight(page)).toBe(height);
      await settledHeight(page);
      await pullDown(page);
      await expect(results(page)).toHaveCount(0);
    });
});

test.describe('「現在地から探す」 in the filters on PC widths', () => {
  test.skip(({ viewport }) => viewport?.width === 390, 'PC 幅だけの確認');
  test.skip(({ viewport }) => viewport?.width === 320, 'PC 幅だけの確認');
  test.use({ permissions: ['geolocation'] });

  async function pressInFilters(page: Page) {
    await filterToggle(page).click();
    await filterPanel(page)
      .getByRole('button', { name: '現在地から探す' })
      .click();
    await expect(filterPanel(page)).toHaveCount(0);
    await expect(filterToggle(page)).toBeFocused();
  }

  test('closes the filters, and the first spot in the list can be pressed', async ({
    page,
    context,
  }) => {
    await context.setGeolocation(NAGOYA);
    await start(page);
    await expect(me(page)).toBeAttached();
    await pressInFilters(page);
    await expect(sortLine(page)).toHaveText('現在地から近い順 · 直線距離');
    await expect(locateButton(page)).toHaveAttribute('aria-busy', 'false');
    await expect(filterToggle(page)).toBeFocused();
    await settledHeight(page);
    const card = results(page).getByRole('article').first();
    const title = card.locator('h2 > button');
    await expectShownInList(
      results(page).getByText(/^徒歩分数は直線距離を分速80m/),
      '徒歩の注記',
    );
    await expectShownInList(title, '名前');
    await expectShownInList(card.getByText(/^直線/), '直線距離');
    await expectAccessible(page);
    const name = (await title.innerText()).trim();
    await title.click();
    await expect(
      page.locator('#selected-place-title', { hasText: name }),
    ).toBeVisible();
  });

  test('closes the filters, and the button of the empty list can be pressed', async ({
    page,
    context,
  }) => {
    await context.setGeolocation(TOKYO);
    await start(page);
    await expect(me(page)).toBeAttached();
    await pressInFilters(page);
    const next = results(page).getByRole('button', {
      name: '栄周辺のスポットを見る',
    });
    await expectShownInList(next, '次に押すボタン');
    await expectAccessible(page);
    await next.click();
    await expect(sortLine(page)).toHaveText('栄から近い順 · 直線距離');
  });
});

test.describe('the icon of the list button', () => {
  test.use({ geolocation: NAGOYA, permissions: ['geolocation'] });

  /** ボタンの文字（アイコンの線）と背景の色、その比 */
  const colors = (target: Locator) =>
    target.evaluate((el) => {
      const style = getComputedStyle(el);
      const light = (color: string) => {
        const [r, g, b] = color
          .match(/[\d.]+/g)!
          .slice(0, 3)
          .map((value) => {
            const c = Number(value) / 255;
            return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const [a, b] = [light(style.color), light(style.backgroundColor)];
      return {
        icon: getComputedStyle(el.querySelector('path') ?? el).stroke,
        color: style.color,
        background: style.backgroundColor,
        ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
      };
    });

  test('is white on the accent colour while the list is open, with and without the pointer', async ({
    page,
  }, testInfo) => {
    await start(page);
    await expect(me(page)).toBeAttached();
    const closed = await colors(listButton(page));
    expect(closed.icon).toBe('rgb(65, 73, 75)');
    expect(closed.background).toBe('rgb(255, 255, 255)');

    await locateButton(page).click();
    await expect(listButton(page)).toHaveAttribute('aria-pressed', 'true');
    // 色は 140ms ほどで変わるので、落ち着いてから見る
    const settled = async () => {
      await waitUntilSteady(() => colors(listButton(page)), '色が落ち着く');
      return colors(listButton(page));
    };
    const open = await settled();
    expect(open.icon).toBe('rgb(255, 255, 255)');
    expect(open.ratio).toBeGreaterThanOrEqual(3);
    if (testInfo.project.name === 'desktop') {
      await listButton(page).hover();
      const hovered = await settled();
      expect(hovered.icon).toBe('rgb(255, 255, 255)');
      expect(hovered.ratio).toBeGreaterThanOrEqual(3);
    }

    // 閉じると、開く前の見た目に戻る
    await page.getByRole('button', { name: '結果一覧を閉じる' }).click();
    await page.mouse.move(1, 1);
    await expect.poll(() => colors(listButton(page))).toEqual(closed);
  });

  test('the other pressed buttons keep their colour', async ({ page }) => {
    await start(page);
    const info = page.getByRole('button', {
      name: '使い方・情報',
      exact: true,
    });
    await info.click();
    await expect(info).toHaveAttribute('aria-pressed', 'true');
    const accent = await page.evaluate(() => {
      const probe = document.createElement('i');
      probe.style.color = 'var(--accent)';
      document.body.append(probe);
      const { color } = getComputedStyle(probe);
      probe.remove();
      return color;
    });
    await expect.poll(async () => (await colors(info)).color).toBe(accent);
  });
});
