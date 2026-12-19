import { readFileSync } from 'node:fs';
import { test, expect, type Page, type TestInfo } from '@playwright/test';
import {
  expectAccessible,
  hasWebGl,
  listButton,
  peekHeight,
  placeSheet,
  results,
  resultsGrip,
  sheetHeight,
  waitUntilSteady,
} from './helpers';

// 「現在地から探す」を1回押すと、近い順の一覧まで届くこと（2026-12-19）。
// 待つ間の操作は代表の3例だけをここで確かめる（全部の操作は tests/locate-nearest.test.tsx）。
// API は Cloudflare Worker にしか無いので、ここでは応答を差し替える。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string; lat: number; lon: number }[];
};
/** 名古屋駅（初期データで3km以内に19件） */
const NAGOYA = { latitude: 35.1709, longitude: 136.8815 };
/**
 * スマホ幅（390×664・320×740）で一覧（peek）の上へ持ち上がったボタンの下に、どのピンも来ない現在地
 * （いちばん近いピンでも、ボタンの箱から 90px 以上離れる。名古屋駅では 390×664 でピンが下に来て、ボタンが隠れる）
 */
const CLEAR = { latitude: 35.1609, longitude: 136.8715 };
/** 3km以内に0件、10km以内に22件 */
const MINATO = { latitude: 35.1, longitude: 136.85 };
const TOKYO = { latitude: 35.6812, longitude: 139.7671 };
const FROM_HERE = '現在地から近い順 · 直線距離';
const EMPTY_HERE = '現在地の近くにはまだ登録がありません';

const locateButton = (page: Page) => page.locator('[data-locate-button]');
const locateLabel = (page: Page) =>
  locateButton(page).getByText('現在地', { exact: true });
const sortLine = (page: Page) => page.locator('#results header p');
const listTitle = (page: Page) => page.locator('#results-title');
const closeList = (page: Page) =>
  page.getByRole('button', { name: '結果一覧を閉じる' });
const filterToggle = (page: Page) =>
  page.getByRole('button', { name: /^検索条件を(開く|閉じる)/ });
const filterPanel = (page: Page) =>
  page.getByRole('region', { name: 'こだわり条件メニュー' });
const me = (page: Page) => page.getByRole('img', { name: '現在地' });
const isPhone = (testInfo: TestInfo) => testInfo.project.name !== 'desktop';

/** 目視用の画像（E2E_SHOT_DIR を指定したときだけ書き出す） */
async function shot(page: Page, testInfo: TestInfo, step: string) {
  const dir = process.env.E2E_SHOT_DIR;
  if (dir)
    await page.screenshot({
      path: `${dir}/${testInfo.project.name}-${step}.png`,
    });
}

async function start(page: Page, path = '/') {
  await page.goto(path);
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
}
async function settledHeight(page: Page) {
  await waitUntilSteady(() => sheetHeight(page), '一覧の高さが落ち着く');
  return sheetHeight(page);
}
/** 要素の箱が画面の中に全部入り、中心でいちばん上にある（スクロールせずに押せる） */
async function expectPressableAsIs(page: Page, name: string | RegExp) {
  const button = results(page).getByRole('button', { name });
  await expect(button).toBeVisible();
  expect(
    await button.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const top = document.elementFromPoint(
        box.x + box.width / 2,
        box.y + box.height / 2,
      );
      return (
        box.top >= 0 &&
        box.bottom <= innerHeight &&
        box.left >= 0 &&
        box.right <= innerWidth &&
        el.contains(top)
      );
    }),
  ).toBe(true);
  return button;
}
const focusOnBody = (page: Page) =>
  page.evaluate(
    () => !document.activeElement || document.activeElement === document.body,
  );

test.beforeEach(async ({ page }) => {
  // スポットの確認期限（validUntil）が実行日で変わらないよう、日付を固定する
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
});

test.describe('near registered spots', () => {
  test.use({ geolocation: NAGOYA, permissions: ['geolocation'] });

  test('one press opens the list sorted from the current location', async ({
    page,
  }, testInfo) => {
    await start(page);
    await expect(me(page)).toBeAttached();
    // 起動時の取得では一覧を開かない
    await expect(results(page)).toHaveCount(0);

    await locateButton(page).click();
    await expect(sortLine(page)).toHaveText(FROM_HERE);
    await expect(results(page)).toBeVisible();
    await expect(results(page).getByRole('article').first()).toBeAttached();
    if (isPhone(testInfo))
      expect(await settledHeight(page)).toBe(peekHeight(page));
    else {
      // PC 幅では左の一覧が開く
      const box = (await results(page).boundingBox())!;
      expect(box.x).toBeLessThan(40);
      expect(box.width).toBeLessThanOrEqual(412);
    }
    // 取り直しの結果が届いた後も、開いたまま
    await expect(locateButton(page)).toHaveAttribute('aria-busy', 'false');
    await expect(sortLine(page)).toHaveText(FROM_HERE);
    if (isPhone(testInfo))
      expect(await sheetHeight(page)).toBe(peekHeight(page));
    await expectAccessible(page);
    await shot(page, testInfo, 'list-open');
  });

  test('「現在地から探す」 in the filters closes them and opens the list', async ({
    page,
  }, testInfo) => {
    await start(page);
    await expect(me(page)).toBeAttached();
    await filterToggle(page).click();
    await filterPanel(page)
      .getByRole('button', { name: '現在地から探す' })
      .click();
    await expect(sortLine(page)).toHaveText(FROM_HERE);
    // 面はどの幅でも閉じる（PC 幅は 2026-12-20 から）
    await expect(filterPanel(page)).toHaveCount(0);
    const height = await settledHeight(page);
    if (isPhone(testInfo)) expect(height).toBe(peekHeight(page));
    // 一覧の見出しが見えていて、何にも覆われていない
    expect(
      await listTitle(page).evaluate((el) => {
        const box = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(box.x + 20, box.y + box.height / 2),
        );
      }),
    ).toBe(true);
    expect(await focusOnBody(page)).toBe(false);
    await closeList(page).click();
    await expect(filterToggle(page)).toBeFocused();
    await filterToggle(page).click();
    await expect(page.getByLabel('検索する地域')).toHaveValue('current');
  });

  test('an open list keeps its size', async ({ page }, testInfo) => {
    test.skip(!isPhone(testInfo), 'シートの大きさはスマホ幅だけ');
    await start(page);
    await expect(me(page)).toBeAttached();
    await listButton(page).click();
    const half = await settledHeight(page);
    // 一覧を開いたまま押す（half・full では現在地ボタンが隠れるので、検索条件から押す）
    const press = async () => {
      await filterToggle(page).click();
      await filterPanel(page)
        .getByRole('button', { name: '現在地から探す' })
        .click();
      await expect(filterPanel(page)).toHaveCount(0);
      await expect(locateButton(page)).toHaveAttribute('aria-busy', 'false');
    };
    await press();
    expect(await settledHeight(page)).toBe(half);
    await expect(sortLine(page)).toHaveText(FROM_HERE);
    await resultsGrip(page).click();
    await expect.poll(() => sheetHeight(page)).toBeGreaterThan(half);
    const full = await settledHeight(page);
    await press();
    expect(await settledHeight(page)).toBe(full);
  });

  test('works with the keyboard, and Escape returns to the button', async ({
    page,
  }) => {
    await start(page);
    await expect(me(page)).toBeAttached();
    // 下のバーの「保存済みの場所」の次が現在地ボタン（知らせの × などは間に無い）
    await page.locator('[data-dock-tab="saved"]').focus();
    await page.keyboard.press('Tab');
    await expect(locateButton(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(sortLine(page)).toHaveText(FROM_HERE);
    await expect(locateButton(page)).toHaveAttribute('aria-busy', 'false');
    expect(await focusOnBody(page)).toBe(false);
    // Escape はパネルの中で効く
    await listTitle(page).focus();
    await page.keyboard.press('Escape');
    await expect(results(page)).toHaveCount(0);
    await expect(locateButton(page)).toBeFocused();
  });

  test('details from a shared URL turn into the list only when the button is pressed', async ({
    page,
  }) => {
    await start(page, '/?spot=noritake-garden');
    await expect(placeSheet(page)).toBeVisible();
    await expect(me(page)).toBeAttached();
    await expect(placeSheet(page)).toBeVisible();
    await expect(page).toHaveURL(/\/\?spot=noritake-garden$/);

    await locateButton(page).click();
    await expect(placeSheet(page)).toHaveCount(0);
    await expect(sortLine(page)).toHaveText(FROM_HERE);
    await expect.poll(() => new URL(page.url()).search).toBe('');
  });
});

test.describe('nothing within 10 km (Tokyo)', () => {
  test.use({ geolocation: TOKYO, permissions: ['geolocation'] });

  test('says so and leads to Sakae', async ({ page }, testInfo) => {
    await start(page);
    await expect(me(page)).toBeAttached();
    await locateButton(page).click();
    await expect(
      results(page).getByRole('heading', { name: EMPTY_HERE }),
    ).toBeVisible();
    await settledHeight(page);
    const button = await expectPressableAsIs(page, '栄周辺のスポットを見る');
    await expectAccessible(page);
    await shot(page, testInfo, 'empty-tokyo');

    await button.click();
    await expect(sortLine(page)).toHaveText('栄から近い順 · 直線距離');
    await expect(results(page).getByRole('article').first()).toBeAttached();
    await expect(listTitle(page)).toBeFocused();
  });
});

test.describe('nothing within 3 km, some within 10 km', () => {
  test.use({ geolocation: MINATO, permissions: ['geolocation'] });

  test('leads to the 10 km radius', async ({ page }, testInfo) => {
    await start(page);
    await expect(me(page)).toBeAttached();
    await locateButton(page).click();
    await expect(
      results(page).getByRole('heading', { name: EMPTY_HERE }),
    ).toBeVisible();
    await settledHeight(page);
    const button = await expectPressableAsIs(page, '10km以内で探す（22件）');
    await expectAccessible(page);
    await shot(page, testInfo, 'empty-10km');

    await button.click();
    await expect(listTitle(page)).toContainText('22件');
    await expect(results(page).getByRole('article')).toHaveCount(22);
    await expect(listTitle(page)).toBeFocused();
    await expect(sortLine(page)).toHaveText(FROM_HERE);
  });
});

test.describe('with a location of unusual digits', () => {
  // ほかの数値（スポットの座標・地図の初期位置）と重ならない桁にする
  test.use({
    geolocation: { latitude: 35.17123, longitude: 136.88456 },
    permissions: ['geolocation'],
  });

  test('writes the coordinates nowhere', async ({ page, context }) => {
    const seen: string[] = [];
    page.on('console', (message) => seen.push(message.text()));
    page.on('request', (request) =>
      seen.push(`${request.url()} ${request.postData() ?? ''}`),
    );
    await start(page);
    await expect(me(page)).toBeAttached();
    await locateButton(page).click();
    await expect(sortLine(page)).toHaveText(FROM_HERE);
    await expect(locateButton(page)).toHaveAttribute('aria-busy', 'false');
    await results(page).locator('article h2 > button').first().click();
    await expect(placeSheet(page)).toBeVisible();
    const stored = await page.evaluate(() =>
      JSON.stringify([
        location.href,
        { ...localStorage },
        { ...sessionStorage },
        document.cookie,
      ]),
    );
    const all = [stored, JSON.stringify(await context.cookies()), ...seen].join(
      '\n',
    );
    for (const value of ['35.1712', '136.8845'])
      expect(all).not.toContain(value);
  });
});

test.describe('while waiting for the location', () => {
  /** 結果をテストが手で届ける位置情報に差し替える */
  async function holdLocation(page: Page) {
    await page.addInitScript(() => {
      const waiting: PositionCallback[] = [];
      Object.assign(window, {
        locateRequests: waiting,
        arrive: (latitude: number, longitude: number) =>
          waiting.at(-1)!({
            coords: { latitude, longitude, accuracy: 20 },
            timestamp: 0,
          } as GeolocationPosition),
      });
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (ok: PositionCallback) => waiting.push(ok),
          watchPosition: () => 1,
          clearWatch: () => undefined,
        },
      });
    });
  }
  /** 現在地を届け、画面に現在地の印が出るまで待つ */
  async function arrive(page: Page) {
    await page.evaluate(
      ([lat, lon]) =>
        (
          window as unknown as { arrive: (lat: number, lon: number) => void }
        ).arrive(lat!, lon!),
      [NAGOYA.latitude, NAGOYA.longitude],
    );
    await expect(locateButton(page)).toHaveAttribute('aria-busy', 'false');
  }
  const requestCount = (page: Page) =>
    page.evaluate(
      () =>
        (window as unknown as { locateRequests: unknown[] }).locateRequests
          .length,
    );

  test.beforeEach(async ({ page }) => {
    await holdLocation(page);
    await start(page);
    await expect(locateButton(page)).toHaveAttribute('aria-busy', 'true');
    // 起動時の取得中に押す：一覧はまだ開かず、新しい取得も始めない
    await locateButton(page).click();
    await expect(results(page)).toHaveCount(0);
    expect(await requestCount(page)).toBe(1);
  });

  test('a press during the start-up request opens the list when it arrives', async ({
    page,
  }, testInfo) => {
    await arrive(page);
    await expect(sortLine(page)).toHaveText(FROM_HERE);
    if (isPhone(testInfo))
      expect(await settledHeight(page)).toBe(peekHeight(page));
    expect(await requestCount(page)).toBe(1);
  });

  test('a pin chosen meanwhile keeps its details and the map', async ({
    page,
  }) => {
    test.skip(!(await hasWebGl(page)), '地図を作れない環境ではピンが出ない');
    await expect(page.getByTestId('slide-zoom-control')).toBeVisible();
    const pins = page.locator('button[data-spot-id]');
    await expect(pins.first()).toBeAttached();
    await waitUntilSteady(
      () => pins.first().boundingBox(),
      'ピンの位置が落ち着く',
    );
    // 画面の中にあって、中心で押せるピンを1つ選ぶ
    const id = await pins.evaluateAll(
      (items) =>
        items
          .find((item) => {
            const box = item.getBoundingClientRect();
            return item.contains(
              document.elementFromPoint(
                box.x + box.width / 2,
                box.y + box.height / 2,
              ),
            );
          })
          ?.getAttribute('data-spot-id') ?? null,
    );
    expect(id).not.toBeNull();
    const pin = page.locator(`button[data-spot-id="${id}"]`);
    await pin.click();
    await expect(placeSheet(page)).toBeVisible();
    await waitUntilSteady(() => pin.boundingBox(), '選んだピンが落ち着く');
    const before = (await pin.boundingBox())!;

    await arrive(page);
    await expect(me(page)).toBeAttached();
    await waitUntilSteady(() => pin.boundingBox(), '地図が落ち着く');
    const after = (await pin.boundingBox())!;
    expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
    await expect(placeSheet(page)).toBeVisible();
    await expect(results(page)).toHaveCount(0);
  });

  test('closing the list meanwhile keeps it closed', async ({ page }) => {
    await listButton(page).click();
    await expect(sortLine(page)).toHaveText('栄から近い順 · 直線距離');
    await closeList(page).click();
    await expect(results(page)).toHaveCount(0);
    await arrive(page);
    await expect(results(page)).toHaveCount(0);
    // 起点は現在地になっている
    await listButton(page).click();
    await expect(sortLine(page)).toHaveText(FROM_HERE);
  });

  test('the info panel opened meanwhile stays', async ({ page }) => {
    const info = page.getByRole('button', {
      name: '使い方・情報',
      exact: true,
    });
    await info.click();
    await expect(info).toHaveAttribute('aria-pressed', 'true');
    await arrive(page);
    await expect(info).toHaveAttribute('aria-pressed', 'true');
    await expect(results(page)).toHaveCount(0);
  });
});

test.describe('the look of the button', () => {
  async function expectLabelInside(page: Page) {
    await expect(locateLabel(page)).toBeVisible();
    const gap = await locateButton(page).evaluate((button) => {
      const outer = button.getBoundingClientRect();
      const boxes = Array.from(button.children).map((child) =>
        child.getBoundingClientRect(),
      );
      return Math.min(
        ...boxes.flatMap((box) => [
          box.left - outer.left,
          box.top - outer.top,
          outer.right - box.right,
          outer.bottom - box.bottom,
        ]),
      );
    });
    // 枠線（1px）の内側に、アイコンと文字が収まる
    expect(gap).toBeGreaterThanOrEqual(1);
  }
  async function expectSize(page: Page, width: number, height: number) {
    const box = (await locateButton(page).boundingBox())!;
    expect(box.width).toBeCloseTo(width, 0);
    expect(box.height).toBeCloseTo(height, 0);
  }

  test('shows 「現在地」 in the box of the same size as before', async ({
    page,
  }, testInfo) => {
    await start(page);
    await expect(locateButton(page)).toHaveAccessibleName('現在地から探す');
    await expect(locateButton(page)).toHaveAttribute(
      'title',
      '現在地から近い順に探す',
    );
    await expectSize(page, 58, isPhone(testInfo) ? 68 : 58);
    await expectLabelInside(page);
    if (!isPhone(testInfo)) {
      await page.setViewportSize({ width: 600, height: 800 });
      await expectSize(page, 68, 68);
      await expectLabelInside(page);
    }
  });

  test('keeps the text inside the box when the browser text size is 200%', async ({
    page,
  }, testInfo) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Page.enable');
    await cdp.send('Page.setFontSizes', {
      fontSizes: { standard: 32, fixed: 26 },
    });
    await start(page);
    expect(
      await page.evaluate(
        () => getComputedStyle(document.documentElement).fontSize,
      ),
    ).toBe('32px');
    await expectSize(page, 58, isPhone(testInfo) ? 68 : 58);
    await expectLabelInside(page);
    await shot(page, testInfo, 'text-200');
  });
});

// ---- テスト役が足した確認（2026-12-19）：取得の成否をテストが手で決める場面を、実ブラウザで通す ----

test.describe('keyboard focus when the list opens in half (nothing near)', () => {
  // 東京。ほかの数値と重ならない桁にして、座標が外へ出ないことも一緒に確かめる
  test.use({
    geolocation: { latitude: 35.68137, longitude: 139.76729 },
    permissions: ['geolocation'],
  });

  for (const close of ['Escape', '×'] as const)
    test(`Enter keeps the focus off the body, and ${close} returns to the button`, async ({
      page,
      context,
    }) => {
      const seen: string[] = [];
      page.on('console', (message) => seen.push(message.text()));
      page.on('request', (request) =>
        seen.push(`${request.url()} ${request.postData() ?? ''}`),
      );
      await start(page);
      await expect(me(page)).toBeAttached();
      await locateButton(page).focus();
      await page.keyboard.press('Enter');
      await expect(
        results(page).getByRole('heading', { name: EMPTY_HERE }),
      ).toBeVisible();
      await expect(locateButton(page)).toHaveAttribute('aria-busy', 'false');
      await settledHeight(page);
      expect(await focusOnBody(page)).toBe(false);
      if (close === 'Escape') {
        await listTitle(page).focus();
        await page.keyboard.press('Escape');
      } else await closeList(page).click();
      await expect(results(page)).toHaveCount(0);
      await expect(locateButton(page)).toBeFocused();

      const stored = await page.evaluate(() =>
        JSON.stringify([
          location.href,
          { ...localStorage },
          { ...sessionStorage },
        ]),
      );
      const all = [
        stored,
        JSON.stringify(await context.cookies()),
        ...seen,
      ].join('\n');
      for (const value of ['35.681', '139.767'])
        expect(all).not.toContain(value);
    });
});

test.describe('with a request the test settles', () => {
  /** 取得の結果をテストが決める位置情報。settle(null) は拒否で失敗させる */
  async function manualLocation(page: Page) {
    await page.addInitScript(() => {
      const calls: [PositionCallback, PositionErrorCallback][] = [];
      Object.assign(window, {
        geoCalls: calls,
        settle: (at: [number, number] | null) => {
          const [ok, fail] = calls.at(-1)!;
          if (at)
            ok({
              coords: { latitude: at[0], longitude: at[1], accuracy: 20 },
              timestamp: 0,
            } as GeolocationPosition);
          else fail({ code: 1 } as GeolocationPositionError);
        },
      });
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition: (
            ok: PositionCallback,
            fail: PositionErrorCallback,
          ) => calls.push([ok, fail]),
          watchPosition: () => 1,
          clearWatch: () => undefined,
        },
      });
    });
  }
  type Place = { latitude: number; longitude: number };
  async function settle(page: Page, at: Place | null) {
    await page.evaluate(
      (value) =>
        (
          window as unknown as { settle: (at: [number, number] | null) => void }
        ).settle(value),
      at ? ([at.latitude, at.longitude] as [number, number]) : null,
    );
    await expect(locateButton(page)).toHaveAttribute('aria-busy', 'false');
  }
  const calls = (page: Page) =>
    page.evaluate(
      () => (window as unknown as { geoCalls: unknown[] }).geoCalls.length,
    );
  test.beforeEach(({ page }) => manualLocation(page));

  for (const [result, at] of [
    ['a near location', NAGOYA],
    ['a location with nothing near', TOKYO],
    ['a refusal', null],
  ] as const)
    test(`from the filters, the focus never falls to the body (${result})`, async ({
      page,
    }) => {
      await start(page);
      await settle(page, null);
      await filterToggle(page).click();
      const inFilters = filterPanel(page).getByRole('button', {
        name: '現在地から探す',
      });
      await inFilters.focus();
      await page.keyboard.press('Enter');
      // 待つ間
      await expect(filterPanel(page)).toHaveCount(0);
      await expect(locateButton(page)).toHaveAttribute('aria-busy', 'true');
      await expect(filterToggle(page)).toBeFocused();
      await expect(results(page)).toHaveCount(0);
      await settle(page, at);
      if (!at) {
        await expect(results(page)).toHaveCount(0);
        await expect(filterToggle(page)).toBeFocused();
        return;
      }
      await expect(sortLine(page)).toHaveText(FROM_HERE);
      await settledHeight(page);
      expect(await focusOnBody(page)).toBe(false);
      await closeList(page).click();
      await expect(filterToggle(page)).toBeFocused();
    });

  test('a double click asks once, and a list in peek keeps its height when the next request fails', async ({
    page,
  }, testInfo) => {
    await start(page);
    await settle(page, null);
    await locateButton(page).dblclick();
    expect(await calls(page)).toBe(2);
    await settle(page, CLEAR);
    await expect(sortLine(page)).toHaveText(FROM_HERE);
    await settledHeight(page);
    // 現在地が分かっている状態で、一覧を開いたまま押して取り直しが失敗する
    await locateButton(page).focus();
    await page.keyboard.press('Enter');
    expect(await calls(page)).toBe(3);
    await settle(page, null);
    await expect(sortLine(page)).toHaveText(FROM_HERE);
    await expect(results(page)).toBeVisible();
    if (isPhone(testInfo))
      expect(await settledHeight(page)).toBe(peekHeight(page));
  });

  test('details from a shared URL stay when the request fails, and change when it arrives', async ({
    page,
  }) => {
    await start(page, '/?spot=noritake-garden');
    await settle(page, null);
    await locateButton(page).click();
    await expect(placeSheet(page)).toBeVisible();
    await settle(page, null);
    await expect(placeSheet(page)).toBeVisible();
    await expect(results(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/\?spot=noritake-garden$/);
    await locateButton(page).click();
    await settle(page, NAGOYA);
    await expect(placeSheet(page)).toHaveCount(0);
    await expect(sortLine(page)).toHaveText(FROM_HERE);
    await expect.poll(() => new URL(page.url()).search).toBe('');
  });

  for (const textSize of [16, 32])
    test(`while locating, the spinner and the text stay inside the same box (text ${textSize}px)`, async ({
      page,
    }, testInfo) => {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Page.enable');
      await cdp.send('Page.setFontSizes', {
        fontSizes: { standard: textSize, fixed: 13 },
      });
      await start(page);
      await expect(locateButton(page)).toHaveAttribute('aria-busy', 'true');
      await expect(locateButton(page)).toBeEnabled();
      await expect(locateLabel(page)).toBeVisible();
      const look = await locateButton(page).evaluate((button) => {
        const outer = button.getBoundingClientRect();
        const label = button.lastElementChild!;
        const range = document.createRange();
        range.selectNodeContents(label);
        // 文字の実際の箱（折り返しやはみ出しも含む）
        const text = range.getBoundingClientRect();
        return {
          width: outer.width,
          height: outer.height,
          lines: range.getClientRects().length,
          inside:
            text.left >= outer.left + 1 &&
            text.right <= outer.right - 1 &&
            text.top >= outer.top + 1 &&
            text.bottom <= outer.bottom - 1 &&
            button.scrollWidth <= button.clientWidth &&
            button.scrollHeight <= button.clientHeight,
        };
      });
      expect(look.width).toBeCloseTo(58, 0);
      expect(look.height).toBeCloseTo(isPhone(testInfo) ? 68 : 58, 0);
      expect(look.lines).toBe(1);
      expect(look.inside).toBe(true);
      if (textSize === 16) await expectAccessible(page);
    });

  test('on a 600px wide screen the list opens in the small size too', async ({
    page,
  }, testInfo) => {
    test.skip(isPhone(testInfo), '幅を変えて確かめるので1つの設定でよい');
    await page.setViewportSize({ width: 600, height: 800 });
    await start(page);
    await settle(page, NAGOYA);
    await expect(results(page)).toHaveCount(0);
    await locateButton(page).click();
    await expect(sortLine(page)).toHaveText(FROM_HERE);
    expect(await settledHeight(page)).toBe(peekHeight(page));
    await expectAccessible(page);
  });
});

// ---- レビュー・テストの指摘への対応（2026-12-19） ----

test.describe('a pin comes under the lifted button after a tap', () => {
  /** スマホ幅の2つの大きさで、一覧（peek）の上へ持ち上がったボタンの下にピンが来る現在地（44px 以上重なる） */
  const UNDER = (() => {
    const spot = data.spots.find(({ id }) => id === 'noritake-garden')!;
    return { latitude: spot.lat - 0.0032, longitude: spot.lon + 0.0084 };
  })();
  test.use({ geolocation: CLEAR, permissions: ['geolocation'] });

  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(!isPhone(testInfo), 'ボタンを隠すのはスマホ幅だけ');
    test.skip(!(await hasWebGl(page)), '地図を作れない環境ではピンが出ない');
  });
  /** ボタンは隠れ、フォーカスは一覧の見出しにある */
  async function expectFocusOnTitle(page: Page) {
    await expect(sortLine(page)).toHaveText(FROM_HERE);
    await expect(locateButton(page)).toBeHidden();
    await expect(listTitle(page)).toBeFocused();
    expect(await settledHeight(page)).toBe(peekHeight(page));
  }

  for (const close of ['Escape', '×'] as const)
    test(`with the list open: the focus moves to the heading, and ${close} returns to the button`, async ({
      page,
      context,
    }) => {
      await start(page);
      await expect(me(page)).toBeAttached();
      await locateButton(page).tap();
      await expect(sortLine(page)).toHaveText(FROM_HERE);
      await settledHeight(page);
      await expect(locateButton(page)).toHaveAttribute('aria-busy', 'false');
      await context.setGeolocation(UNDER);
      await locateButton(page).tap();
      await expectFocusOnTitle(page);
      if (close === 'Escape') await page.keyboard.press('Escape');
      else await closeList(page).tap();
      await expect(results(page)).toHaveCount(0);
      await expect(locateButton(page)).toBeFocused();
    });

  test('from the details of a shared URL', async ({ page, context }) => {
    await context.setGeolocation(UNDER);
    await start(page, '/?spot=noritake-garden');
    await expect(placeSheet(page)).toBeVisible();
    await expect(me(page)).toBeAttached();
    await locateButton(page).tap();
    await expectFocusOnTitle(page);
  });

  test('with the keyboard the button stays visible and focused', async ({
    page,
    context,
  }) => {
    await start(page);
    await expect(me(page)).toBeAttached();
    await locateButton(page).tap();
    await settledHeight(page);
    await expect(locateButton(page)).toHaveAttribute('aria-busy', 'false');
    await context.setGeolocation(UNDER);
    await page.keyboard.press('Tab');
    await locateButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(locateButton(page)).toHaveAttribute('aria-busy', 'false');
    await expect
      .poll(() =>
        page.evaluate(() => {
          const button = document
            .querySelector('[data-locate-button]')!
            .getBoundingClientRect();
          return Array.from(
            document.querySelectorAll('#spot-map [data-spot-id] svg'),
          ).some((icon) => {
            const box = icon.getBoundingClientRect();
            return (
              box.left < button.right &&
              button.left < box.right &&
              box.top < button.bottom &&
              button.top < box.bottom
            );
          });
        }),
      )
      .toBe(true);
    await expect(locateButton(page)).toBeVisible();
    await expect(locateButton(page)).toBeFocused();
  });
});

test.describe('the spots fail to load after the list opened small', () => {
  test.use({ geolocation: NAGOYA, permissions: ['geolocation'] });

  test('「再試行」 can be pressed without scrolling', async ({
    page,
  }, testInfo) => {
    let settleSpots: (ok: boolean) => void = () => undefined;
    const decided = new Promise<boolean>((resolve) => {
      settleSpots = resolve;
    });
    let calls = 0;
    await page.route('**/api/spots', async (route) => {
      calls += 1;
      if (calls === 1 && !(await decided)) await route.fulfill({ status: 500 });
      else await route.fulfill({ json: data });
    });
    await page.goto('/');
    await expect(me(page)).toBeAttached();
    await locateButton(page).click();
    await expect(sortLine(page)).toHaveText(FROM_HERE);
    if (isPhone(testInfo))
      expect(await settledHeight(page)).toBe(peekHeight(page));
    settleSpots(false);
    await expect(
      results(page).getByText('スポットを読み込めませんでした'),
    ).toBeVisible();
    await settledHeight(page);
    const retry = await expectPressableAsIs(page, '再試行');
    await shot(page, testInfo, 'load-failed');
    await retry.click();
    await expect(results(page).getByRole('article').first()).toBeVisible();
  });
});
