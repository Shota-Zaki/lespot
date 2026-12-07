import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 起点（検索の中心）の表示と、絞り込み・バッジの一貫性（2026-12-07）。
// API は Cloudflare Worker にしか無いので、ここでは応答を差し替える。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string; facilities: string[] }[];
};
const NOT_MATCHING =
  '共有されたスポットは、いまの検索条件に合わないため表示していません';

async function expectAccessible(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

/** パス・クエリ・ハッシュ（origin を除く） */
function pathOf(page: Page): string {
  const url = new URL(page.url());
  return `${url.pathname}${url.search}${url.hash}`;
}

const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, level: 2 });
const closeButton = (page: Page) =>
  page.getByRole('button', { name: 'スポット詳細を閉じる' });
const listButton = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/ });
/** 一覧の見出しの下の行（「〜から近い順 · 直線距離」） */
const sortLine = (page: Page) => page.locator('#results header p');
const areaSelect = (page: Page) => page.getByLabel('検索する地域');

async function openFilters(page: Page) {
  await page.getByRole('button', { name: /^検索条件を開く/ }).click();
  await expect(areaSelect(page)).toBeVisible();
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

test('names the spot from a shared URL as the origin, until an area is chosen', async ({
  page,
}) => {
  await page.goto('/?spot=noritake-garden');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await listButton(page).click();
  await expect(sortLine(page)).toHaveText('ノリタケの森から近い順 · 直線距離');
  await expect(page.getByText(/栄から近い順/)).toHaveCount(0);
  // スポット名が見出しに入っても、横にはみ出さない
  await expectAccessible(page);

  await openFilters(page);
  await expect(areaSelect(page)).toHaveValue('spot');
  await expect(
    areaSelect(page).locator('option', { hasText: '選んだスポット' }),
  ).toHaveCount(1);
  await areaSelect(page).selectOption('yaba');
  await expect(sortLine(page)).toHaveText('矢場町から近い順 · 直線距離');
  await expect(areaSelect(page)).toHaveValue('yaba');
  await expect(
    areaSelect(page).locator('option', { hasText: '選んだスポット' }),
  ).toHaveCount(0);
  // URL に増えるクエリは無い
  expect(pathOf(page)).toBe('/');
});

test('names the spot chosen from a suggestion as the origin', async ({
  page,
}) => {
  await page.goto('/');
  await expect(listButton(page)).toBeVisible();
  await page.getByLabel('スポット名・場所').fill('ノリタケ');
  await page.getByRole('option', { name: /ノリタケの森/ }).click();
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expect.poll(() => pathOf(page)).toBe('/?spot=noritake-garden');
  await listButton(page).click();
  await expect(sortLine(page)).toHaveText('ノリタケの森から近い順 · 直線距離');
  await expectAccessible(page);

  await openFilters(page);
  await expect(areaSelect(page)).toHaveValue('spot');
  await areaSelect(page).selectOption('yaba');
  await expect(sortLine(page)).toHaveText('矢場町から近い順 · 直線距離');
  await expect(
    areaSelect(page).locator('option', { hasText: '選んだスポット' }),
  ).toHaveCount(0);
});

test.describe('with a current location far from the spot', () => {
  // スポットから3kmより遠い、スポットの範囲内の座標
  test.use({
    geolocation: { latitude: 34.95, longitude: 137.17 },
    permissions: ['geolocation'],
  });

  test('keeps the linked spot as the origin after the details are closed and the location updates', async ({
    page,
    context,
  }) => {
    // 更新（watchPosition）が画面へ届いたことだけを数える（値はメモリだけに持つ）
    await page.addInitScript(() => {
      const watched: number[] = [];
      Object.defineProperty(window, '__watchedLatitudes', { value: watched });
      const geolocation = navigator.geolocation;
      const original = geolocation.watchPosition.bind(geolocation);
      geolocation.watchPosition = (success, error, options) =>
        original(
          (position) => {
            watched.push(position.coords.latitude);
            success(position);
          },
          error,
          options,
        );
    });
    await page.goto('/?spot=noritake-garden');
    await expect(heading(page, 'ノリタケの森')).toBeVisible();
    await expect(page.getByRole('img', { name: '現在地' })).toBeAttached();
    const countBefore = await listButton(page).getAttribute('aria-label');

    await closeButton(page).click();
    await expect(closeButton(page)).toHaveCount(0);
    await context.setGeolocation({ latitude: 34.9512, longitude: 137.1712 });
    await expect
      .poll(() =>
        page.evaluate(() =>
          (
            window as unknown as { __watchedLatitudes: number[] }
          ).__watchedLatitudes.includes(34.9512),
        ),
      )
      .toBe(true);
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );

    // 起点はスポットのまま：件数も見出しも変わらない
    await expect(listButton(page)).toHaveAttribute('aria-label', countBefore!);
    await listButton(page).click();
    await expect(sortLine(page)).toHaveText(
      'ノリタケの森から近い順 · 直線距離',
    );
    await expect(page.getByText(/現在地から近い順/)).toHaveCount(0);

    // URLとストレージに現在地の数値を書かない
    const stored = await page.evaluate(() =>
      JSON.stringify([
        location.href,
        { ...localStorage },
        { ...sessionStorage },
      ]),
    );
    for (const value of ['34.95', '137.17'])
      expect(stored).not.toContain(value);
    expect(pathOf(page)).toBe('/');
  });
});

// ---- ここから下は、テスト役が足した確認（2026-12-07） ----

test.describe('with a current location far from the spot (locate controls)', () => {
  test.use({
    geolocation: { latitude: 34.95, longitude: 137.17 },
    permissions: ['geolocation'],
  });

  test('moves the origin between the current location and a chosen spot, and sends the location nowhere', async ({
    page,
  }, testInfo) => {
    const requested: string[] = [];
    page.on('request', (request) => {
      requested.push(`${request.url()} ${request.postData() ?? ''}`);
    });
    await page.goto('/?spot=noritake-garden');
    await expect(heading(page, 'ノリタケの森')).toBeVisible();
    await expect(page.getByRole('img', { name: '現在地' })).toBeAttached();
    // 外部の地図へのリンクにも現在地を入れない（目的地だけ）
    const links = await page
      .locator('a[href]')
      .evaluateAll((anchors) =>
        anchors.map((anchor) => (anchor as HTMLAnchorElement).href),
      );
    expect(links.length).toBeGreaterThan(0);
    for (const href of links) {
      expect(href).not.toContain('34.95');
      expect(href).not.toContain('137.17');
    }

    // 右下の現在地ボタン：共有URLの詳細を出していても、起点が現在地になる。
    // スマートフォンの幅では、詳細のシートが下のボタンの列を覆っていて押せないので、
    // 詳細を閉じてから押す（閉じても起点はスポットのまま。そこから現在地へ移る）
    if (testInfo.project.name !== 'desktop') {
      await closeButton(page).click();
      await expect(closeButton(page)).toHaveCount(0);
    }
    await page.getByTitle('現在地に戻る').click();
    await expect(closeButton(page)).toHaveCount(0);
    await listButton(page).click();
    await expect(sortLine(page)).toHaveText('現在地から近い順 · 直線距離');
    await expect.poll(() => pathOf(page)).toBe('/');

    // 検索候補：起点がそのスポットになり、現在地の更新が続いていても変わらない
    await page.getByLabel('スポット名・場所').fill('ノリタケ');
    await page.getByRole('option', { name: /ノリタケの森/ }).click();
    await expect(heading(page, 'ノリタケの森')).toBeVisible();
    await expect(page.getByText(/徒歩約\d+分/).first()).toBeVisible();
    await expect.poll(() => pathOf(page)).toBe('/?spot=noritake-garden');
    await listButton(page).click();
    await expect(sortLine(page)).toHaveText(
      'ノリタケの森から近い順 · 直線距離',
    );

    // 検索条件の「現在地から探す」：起点が現在地へ戻る
    await openFilters(page);
    await expect(areaSelect(page)).toHaveValue('spot');
    await page
      .getByRole('region', { name: 'こだわり条件メニュー' })
      .getByRole('button', { name: '現在地から探す' })
      .click();
    await expect(areaSelect(page)).toHaveValue('current');
    await expect(
      areaSelect(page).locator('option', { hasText: '選んだスポット' }),
    ).toHaveCount(0);

    // URL・ストレージ・通信に現在地の数値を書かない
    const stored = await page.evaluate(() =>
      JSON.stringify([
        location.href,
        { ...localStorage },
        { ...sessionStorage },
      ]),
    );
    for (const value of ['34.95', '137.17'])
      expect(stored).not.toContain(value);
    expect(
      [...new URL(page.url()).searchParams.keys()].filter(
        (key) => key !== 'spot',
      ),
    ).toEqual([]);
    expect(requested.length).toBeGreaterThan(0);
    for (const line of requested) {
      expect(line).not.toContain('34.95');
      expect(line).not.toContain('137.17');
    }
  });
});

// 長いスポット名が見出し「<スポット名>から近い順 · 直線距離」に入っても、画面からはみ出さない
for (const [label, longName] of [
  [
    'a long Japanese name',
    '名古屋市科学館前 白川公園 北側ケヤキ並木沿いの背もたれ付きベンチ（噴水広場そば・東入口から徒歩1分・夜間照明あり）',
  ],
  [
    'a long name without a place to break',
    'Nagoya-Central-Underground-Shopping-Mall-Rest-Area-Bench-North-Entrance-No-12',
  ],
] as const) {
  test(`keeps ${label} inside the screen in the list heading and the area select`, async ({
    page,
  }, testInfo) => {
    const spots = data.spots.map((spot) =>
      spot.id === 'noritake-garden' ? { ...spot, name: longName } : spot,
    );
    await page.route('**/api/spots', (r) =>
      r.fulfill({ json: { ...data, spots } }),
    );
    // 目視用の画像（E2E_SHOT_DIR を指定したときだけ書き出す）
    const shot = async (step: string) => {
      const dir = process.env.E2E_SHOT_DIR;
      if (!dir) return;
      const name = label.includes('Japanese') ? 'ja' : 'latin';
      await page.screenshot({
        path: `${dir}/${testInfo.project.name}-${name}-${step}.png`,
      });
    };
    /** その要素が画面の幅に収まり、中身が要素からはみ出していない */
    const expectInside = async (selector: string) => {
      const box = await page.locator(selector).evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return {
          left: rect.left,
          right: rect.right,
          viewport: document.documentElement.clientWidth,
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
        };
      });
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(box.viewport);
      expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth);
    };

    await page.goto('/?spot=noritake-garden');
    await expect(heading(page, longName)).toBeVisible();
    await shot('1-details');
    await listButton(page).click();
    await expect(sortLine(page)).toHaveText(`${longName}から近い順 · 直線距離`);
    await expect(sortLine(page)).toBeVisible();
    await expectInside('#results header p');
    await expectInside('#results header');
    await expectAccessible(page);
    await shot('2-list');

    await openFilters(page);
    await expect(areaSelect(page)).toHaveValue('spot');
    await expect(areaSelect(page).locator('option:checked')).toHaveText(
      '選んだスポット',
    );
    const select = await areaSelect(page).boundingBox();
    const width = await page.evaluate(
      () => document.documentElement.clientWidth,
    );
    expect(select).not.toBeNull();
    expect(select!.x).toBeGreaterThanOrEqual(0);
    expect(select!.x + select!.width).toBeLessThanOrEqual(width);
    await expectAccessible(page);
    await shot('3-filters');
  });
}

test('shows the list and a notice when a retry finds the linked spot hidden by the search', async ({
  page,
}) => {
  let fail = true;
  await page.route('**/api/spots', (r) =>
    fail ? r.fulfill({ status: 500 }) : r.fulfill({ json: data }),
  );
  await page.goto('/?spot=noritake-garden');
  await expect(page.getByRole('alert')).toBeVisible();
  // 読み込みに失敗している間に、ノリタケの森が外れる絞り込みを入れる
  const search = page.getByLabel('スポット名・場所');
  await search.fill('鶴舞公園');
  // 検索の画面を閉じる（検索語は残る）
  await page.getByRole('button', { name: '検索を閉じる' }).click();
  await expect(search).toHaveValue('鶴舞公園');
  expect(pathOf(page)).toBe('/?spot=noritake-garden');
  fail = false;
  await page.getByRole('button', { name: '再試行' }).click();

  await expect(page.getByText(NOT_MATCHING)).toBeVisible();
  // 一覧が出る（何も無い画面にならない）。詳細は開かない
  await expect(
    page.locator('#results').getByRole('button', {
      name: '鶴舞公園',
      exact: true,
    }),
  ).toBeVisible();
  await expect(closeButton(page)).toHaveCount(0);
  await expect(heading(page, 'ノリタケの森')).toHaveCount(0);
  await expect.poll(() => pathOf(page)).toBe('/');
  await expect(search).toHaveValue('鶴舞公園');
  await expectAccessible(page);
});

test('agrees between the power and roof badges and the quick filters', async ({
  page,
}) => {
  // 設備の文だけを差し替えた合成の応答（テストの中だけで使う）
  const spots = data.spots.map((spot) =>
    spot.id === 'tsuruma-park'
      ? { ...spot, facilities: ['電源あり'] }
      : spot.id === 'noritake-garden'
        ? { ...spot, facilities: ['屋根なし'] }
        : spot,
  );
  await page.route('**/api/spots', (r) =>
    r.fulfill({ json: { ...data, spots } }),
  );
  await page.goto('/');
  await expect(listButton(page)).toBeVisible();

  // 「充電」：電源ありのスポットだけが出て、バッジも「電源あり」
  await page.getByRole('button', { name: '充電', exact: true }).click();
  await expect(listButton(page)).toHaveAttribute(
    'aria-label',
    'スポット一覧を開く（1件）',
  );
  if ((await page.locator('#results').count()) === 0)
    await listButton(page).click();
  const cards = page.locator('#results').getByRole('article');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('鶴舞公園');
  await expect(
    cards.first().getByText('電源あり', { exact: true }).first(),
  ).toBeVisible();
  await expect(cards.first().getByText('電源？')).toHaveCount(0);
  await page.getByRole('button', { name: '充電', exact: true }).click();

  // 「屋内」：屋根なしのスポットは出ない
  await page.getByRole('button', { name: '屋内', exact: true }).click();
  await expect(listButton(page)).toHaveAttribute(
    'aria-label',
    'スポット一覧を開く（0件）',
  );
  await expect(
    page.locator('#results').getByRole('button', {
      name: 'ノリタケの森',
      exact: true,
    }),
  ).toHaveCount(0);
});
