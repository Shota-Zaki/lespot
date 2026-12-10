import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 名前で選んだスポットを必ず開く動きと、スマホ幅で持ち上げる現在地ボタンについて、
// chosen-spot-and-locate-button.spec.ts に無い操作を確かめる（2026-12-08、テスト役が追加）。
// API は Cloudflare Worker にしか無いので、ここでは応答を差し替える。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};
const UNFILTERED = '絞り込みを外して表示しました';

const heading = (page: Page, name: string | RegExp) =>
  page.getByRole('heading', { name, level: 2 });
const closeButton = (page: Page) =>
  page.getByRole('button', { name: 'スポット詳細を閉じる' });
const listButton = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/ });
const searchInput = (page: Page) => page.getByLabel('スポット名・場所');
const quickChips = (page: Page) =>
  page.getByRole('group', { name: 'ワンタップ絞り込み' }).getByRole('button');
const quickChip = (page: Page, name: string) =>
  page
    .getByRole('group', { name: 'ワンタップ絞り込み' })
    .getByRole('button', { name, exact: true });
const notice = (page: Page) => page.getByRole('status').getByText(UNFILTERED);
const openFilters = (page: Page) =>
  page.getByRole('button', { name: /^検索条件を開く/ }).click();

/** パス・クエリ・ハッシュ（origin を除く） */
function pathOf(page: Page): string {
  const url = new URL(page.url());
  return `${url.pathname}${url.search}${url.hash}`;
}
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\（）]/g, '\\$&');
}

async function start(page: Page) {
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  await dismissToast(page);
}
/** 出ている知らせ（トースト）を閉じる。知らせは下のドックの上（スマホ幅はパネルの上か、画面の下のほう）に出る */
async function dismissToast(page: Page) {
  const close = page.getByRole('button', { name: '通知を閉じる' });
  // 知らせは自分で消えることがある（8秒）。押す前に消えたら、そのまま進む
  await close.click({ timeout: 1000 }).catch(() => undefined);
  await expect(close).toHaveCount(0);
}
/** 検索欄に文字を入れ、候補からそのスポットを選ぶ */
async function chooseFromSuggestions(page: Page, text: string, name: string) {
  await searchInput(page).fill(text);
  await page
    .getByRole('option', { name: new RegExp(`^${escapeRegExp(name)}`) })
    .first()
    .click();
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

// ---- 名前で選んだスポット ----

test('every published spot opens by name even with every one-tap filter on', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await start(page);
  for (const spot of data.spots) {
    // ワンタップを全部入れる（公開中のデータでは0件になる）
    for (const chip of await quickChips(page).all())
      if ((await chip.getAttribute('aria-pressed')) !== 'true')
        await chip.click();
    await expect(listButton(page)).toHaveAttribute(
      'aria-label',
      'スポット一覧を開く（0件）',
    );
    await chooseFromSuggestions(page, spot.name, spot.name);
    await expect(heading(page, spot.name), spot.id).toBeVisible();
    await expect(notice(page), spot.id).toBeVisible();
    expect(pathOf(page), spot.id).toBe(`/?spot=${spot.id}`);
    for (const chip of await quickChips(page).all())
      await expect(chip, spot.id).toHaveAttribute('aria-pressed', 'false');
    await dismissToast(page);
  }
});

test('a spot chosen from the search history rows opens after dropping the filter, and the history stores no filters', async ({
  page,
}) => {
  await start(page);
  await quickChip(page, '充電').click();
  await chooseFromSuggestions(page, 'ノリタケ', 'ノリタケの森');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await dismissToast(page);

  // 絞り込みを入れ直し、検索語を消して、検索履歴の行から選ぶ
  await quickChip(page, '充電').click();
  await expect(heading(page, 'ノリタケの森')).toHaveCount(0);
  await searchInput(page).fill('');
  await searchInput(page).click();
  const history = page.getByRole('list', { name: '検索履歴' });
  await history.getByRole('button', { name: /^ノリタケの森/ }).click();
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expect(notice(page)).toBeVisible();
  await expect(quickChip(page, '充電')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  expect(pathOf(page)).toBe('/?spot=noritake-garden');
  await dismissToast(page);

  // 履歴の下に並ぶスポットの行
  await quickChip(page, '充電').click();
  await searchInput(page).fill('');
  await searchInput(page).click();
  await history.getByRole('button', { name: /^鶴舞公園/ }).click();
  await expect(heading(page, '鶴舞公園')).toBeVisible();
  await expect(notice(page)).toBeVisible();
  expect(pathOf(page)).toBe('/?spot=tsuruma-park');

  // ストレージに増えるのは検索履歴だけ。履歴にはスポットの名前・場所・ID だけを書く
  const stored = await page.evaluate(() => ({
    local: { ...localStorage },
    session: { ...sessionStorage },
  }));
  expect(Object.keys(stored.session)).toEqual([]);
  expect(Object.keys(stored.local)).toEqual(['lespot.searchHistory.v1']);
  expect(JSON.parse(stored.local['lespot.searchHistory.v1']!)).toEqual([
    {
      id: 'spot:tsuruma-park',
      label: '鶴舞公園',
      sublabel: expect.any(String),
      spotId: 'tsuruma-park',
    },
    {
      id: 'spot:noritake-garden',
      label: 'ノリタケの森',
      sublabel: expect.any(String),
      spotId: 'noritake-garden',
    },
  ]);
});

test('Enter opens the first suggestion after dropping the filter that hides it', async ({
  page,
}) => {
  await start(page);
  await quickChip(page, '充電').click();
  await searchInput(page).fill('ノリタケ');
  await searchInput(page).press('Enter');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expect(notice(page)).toBeVisible();
  await expect(quickChip(page, '充電')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  expect(pathOf(page)).toBe('/?spot=noritake-garden');
});

test('a saved place opens after dropping a filter that hides it, and keeps a filter it matches', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem(
      'lespot.favorites.v1',
      JSON.stringify(['tsuruma-park', 'noritake-garden']),
    ),
  );
  await start(page);
  const saved = page.getByRole('dialog', { name: '保存済みの場所' });

  await quickChip(page, '充電').click();
  await page.getByRole('button', { name: /^保存済みの場所/ }).click();
  await saved
    .getByRole('button', { name: /^鶴舞公園(?!の保存をやめる)/ })
    .click();
  await expect(heading(page, '鶴舞公園')).toBeVisible();
  await expect(notice(page)).toBeVisible();
  expect(pathOf(page)).toBe('/?spot=tsuruma-park');
  await dismissToast(page);

  // ノリタケの森は無料。「無料」は残り、知らせは出ない
  await closeButton(page).click();
  await quickChip(page, '無料').click();
  await page.getByRole('button', { name: /^保存済みの場所/ }).click();
  await saved
    .getByRole('button', { name: /^ノリタケの森(?!の保存をやめる)/ })
    .click();
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expect(quickChip(page, '無料')).toHaveAttribute('aria-pressed', 'true');
  await expect(notice(page)).toHaveCount(0);
});

test('drops stacked filters from the filter drawer (category, cost tier, power) but keeps the radius', async ({
  page,
}) => {
  await start(page);
  await openFilters(page);
  await page.getByLabel('カテゴリ').selectOption('cafe');
  await page
    .getByRole('group', { name: '料金区分' })
    .getByRole('button')
    .last()
    .click();
  await page
    .getByRole('group', { name: '充電・電源の有無' })
    .getByRole('button')
    .nth(1)
    .click();
  await expect(listButton(page)).toHaveAttribute(
    'aria-label',
    'スポット一覧を開く（0件）',
  );

  await chooseFromSuggestions(page, 'ノリタケ', 'ノリタケの森');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expect(notice(page)).toBeVisible();
  expect(pathOf(page)).toBe('/?spot=noritake-garden');

  // 知らせを閉じてから検索条件を開く（スマホ幅では、知らせが検索条件の面に重なるため）
  await dismissToast(page);
  await page.getByRole('button', { name: /^検索条件を開く/ }).click();
  await expect(page.getByLabel('カテゴリ')).toHaveValue('all');
  await expect(page.getByLabel('直線距離')).toHaveValue('10000');
  const pressed = await page
    .locator('[aria-label="こだわり条件メニュー"] button[aria-pressed="true"]')
    .allTextContents();
  expect(pressed.length).toBeGreaterThan(0);
  expect(pressed.filter((text) => text.trim() !== '指定なし')).toEqual([]);
});

test('a spot outside the radius opens by name without the notice when no other filter hides it', async ({
  page,
}) => {
  await start(page);
  await openFilters(page);
  await page.getByLabel('直線距離').selectOption('500');
  await chooseFromSuggestions(page, '新瑞橋', '新瑞橋駅');
  await expect(heading(page, /新瑞橋駅/)).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  expect(pathOf(page)).toBe('/?spot=aratamabashi-station-support-bench');
});

test('back and forward still keep the filters and do not open a spot they hide', async ({
  page,
}) => {
  await start(page);
  await quickChip(page, '充電').click();
  await page.evaluate(() => {
    history.pushState(null, '', '/?spot=noritake-garden');
    history.pushState(null, '', '/');
  });
  await page.goBack();
  await expect.poll(() => pathOf(page)).toBe('/');
  await expect(heading(page, 'ノリタケの森')).toHaveCount(0);
  await expect(quickChip(page, '充電')).toHaveAttribute('aria-pressed', 'true');
  await expect(notice(page)).toHaveCount(0);
});

test.describe('with a current location', () => {
  // ほかの数値（スポットの座標・地図の初期位置）と重ならない桁にする
  const GPS = { latitude: 34.95123, longitude: 137.17456 };
  test.use({ geolocation: GPS, permissions: ['geolocation'] });

  test('choosing a hidden spot by name writes no coordinates to the URL, storage, console or requests', async ({
    page,
  }) => {
    const seen: string[] = [];
    page.on('console', (message) => seen.push(message.text()));
    page.on('request', (request) =>
      seen.push(`${request.url()} ${request.postData() ?? ''}`),
    );
    await page.goto('/');
    await expect(page.getByRole('img', { name: '現在地' })).toBeAttached();
    await quickChip(page, '充電').click();
    await chooseFromSuggestions(page, 'ノリタケ', 'ノリタケの森');
    await expect(heading(page, 'ノリタケの森')).toBeVisible();
    await expect(notice(page)).toBeVisible();
    await closeButton(page).click();
    await page.getByTitle('現在地に戻る').click();
    await listButton(page).click();
    await expect(page.locator('#results header p')).toHaveText(
      '現在地から近い順 · 直線距離',
    );

    const stored = await page.evaluate(() =>
      JSON.stringify([
        location.href,
        { ...localStorage },
        { ...sessionStorage },
        document.cookie,
      ]),
    );
    const all = [stored, ...seen].join('\n');
    for (const value of ['34.95', '137.17']) expect(all).not.toContain(value);
  });
});

// ---- スマホ幅で持ち上げる現在地ボタン ----

type Box = { x: number; y: number; width: number; height: number };

const locateButton = (page: Page) => page.getByTitle('現在地に戻る');
const sheet = (page: Page) =>
  page.locator(
    'section[aria-labelledby="selected-place-title"], section[aria-labelledby="selected-submission-title"]',
  );
const phoneOnly = (name: string) => name === 'desktop';

async function boxOf(page: Page): Promise<Box> {
  return (await locateButton(page).boundingBox())!;
}
async function locateOnTop(page: Page) {
  const box = await boxOf(page);
  return page.evaluate(
    ([x, y]) => {
      const top = document.elementFromPoint(x!, y!);
      return top?.closest('[data-locate-button]')
        ? true
        : (top?.outerHTML.slice(0, 200) ?? '(なし)');
    },
    [box.x + box.width / 2, box.y + box.height / 2],
  );
}
/** 現在地ボタンの下端がシートの上端の 12px 上（差 1px 以内）にあり、右端から 56px 以上あいていて、押せる */
async function expectLifted(page: Page) {
  await expect
    .poll(async () => {
      const button = await boxOf(page);
      const top = (await sheet(page).boundingBox())!.y;
      return Math.abs(top - (button.y + button.height) - 12);
    })
    .toBeLessThanOrEqual(1);
  const button = await boxOf(page);
  expect(
    page.viewportSize()!.width - (button.x + button.width),
  ).toBeGreaterThanOrEqual(56);
  expect(await locateOnTop(page)).toBe(true);
}
async function expectAt(page: Page, base: Box) {
  await expect
    .poll(async () => {
      const box = await boxOf(page);
      return Math.max(Math.abs(box.x - base.x), Math.abs(box.y - base.y));
    })
    .toBeLessThanOrEqual(1);
}
async function measureBase(page: Page): Promise<Box> {
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  return boxOf(page);
}
async function hasWebGl(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
}
function intersects(a: Box, b: Box) {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

/** 利用者の投稿（架空）。2件目は名前とメモが長く、シートが高くなる */
const SUBMISSIONS = [
  {
    id: '33333333-3333-4333-8333-333333333333',
    name: '架空テスト用の公開中ベンチ',
    category: 'rest',
    lat: 35.1702,
    lon: 136.9092,
    cost: 'unknown',
    note: '',
    authorName: 'テスト花子',
    publishedBy: 'users',
  },
  {
    id: '44444444-4444-4444-8444-444444444444',
    name: '架空テスト用のとても長い名前の投稿（広場の奥の屋根のある休憩コーナーの横のベンチ）',
    category: 'rest',
    lat: 35.1716,
    lon: 136.9076,
    cost: 'free',
    note: '検証専用の長いメモ。屋根があり、雨の日でも座れます。近くに自販機とトイレがあります。夜は照明が少ないので注意してください。週末は混み合います。',
    authorName: 'テスト花子',
    publishedBy: 'admin',
  },
];

test('on phone widths the locate button also sits above a user post sheet, whatever its height', async ({
  page,
}, testInfo) => {
  test.skip(phoneOnly(testInfo.project.name), 'スマホ幅だけの動き');
  await page.unroute('**/api/submissions');
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: SUBMISSIONS } }),
  );
  const base = await measureBase(page);
  test.skip(
    !(await hasWebGl(page)),
    'この Chromium では WebGL が使えず、投稿のピンが出ないため',
  );
  for (const item of SUBMISSIONS) {
    await page
      .locator(`button[data-submission-id="${item.id}"]`)
      .click({ force: true });
    await expect(page.locator('#selected-submission-title')).toHaveText(
      item.name,
    );
    await expectLifted(page);
    // 利用者の投稿では URL に何も足さない
    expect(pathOf(page)).toBe('/');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }
  await page.getByRole('button', { name: '投稿の詳細を閉じる' }).click();
  await expectAt(page, base);
});

test('on phone widths the lifted locate button follows the sheet when another pin with a taller sheet is opened', async ({
  page,
}, testInfo) => {
  test.skip(phoneOnly(testInfo.project.name), 'スマホ幅だけの動き');
  const base = await measureBase(page);
  test.skip(
    !(await hasWebGl(page)),
    'この Chromium では WebGL が使えず、ピンが出ないため',
  );
  await page.goto('/?spot=tsuruma-park');
  await expect(heading(page, '鶴舞公園')).toBeVisible();
  await expectLifted(page);
  const first = (await sheet(page).boundingBox())!.height;

  // 同じ公園のベンチ（設備の行が多く、シートが高い）のピンを押す
  await page.locator('button[data-spot-id="osm-bench-6398525641"]').click();
  await expect(heading(page, '鶴舞周辺のベンチ（02）')).toBeVisible();
  await expect
    .poll(async () => (await sheet(page).boundingBox())!.height)
    .toBeGreaterThan(first);
  await expectLifted(page);

  await closeButton(page).click();
  await expect(closeButton(page)).toHaveCount(0);
  await expectAt(page, base);
});

test('the lifted locate button follows width changes and rotation', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', '390px 幅から始めて1回だけ');
  await page.setViewportSize({ width: 800, height: 664 });
  const wideBase = await measureBase(page);
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/?spot=noritake-garden');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expectLifted(page);

  // 800px 以上では今までどおりの位置
  await page.setViewportSize({ width: 800, height: 664 });
  await expectAt(page, wideBase);
  await page.setViewportSize({ width: 390, height: 664 });
  await expectLifted(page);

  // 横向き（背が低い）では持ち上げず、縦へ戻すとまた上に出る
  await page.setViewportSize({ width: 664, height: 390 });
  await expect.poll(() => locateOnTop(page)).not.toBe(true);
  await page.setViewportSize({ width: 390, height: 664 });
  await expectLifted(page);

  // 799px でもシートは下に張り付くので、持ち上げる
  await page.setViewportSize({ width: 799, height: 664 });
  await expectLifted(page);
});

test('dragging the sheet grip hides the locate button when expanded and lifts it again in peek size', async ({
  page,
}, testInfo) => {
  test.skip(phoneOnly(testInfo.project.name), 'スマホ幅だけの動き');
  const base = await measureBase(page);
  await page.goto('/?spot=noritake-garden');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expectLifted(page);

  const grip = page.getByRole('button', { name: 'シートを拡大または縮小' });
  const drag = async (dy: number) => {
    const box = (await grip.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + dy / 2);
    await page.mouse.move(x, y + dy);
    await page.mouse.up();
  };

  await drag(-120);
  await expect(
    page.getByRole('button', { name: '詳細を閉じる', exact: true }),
  ).toBeVisible();
  await expect.poll(() => locateOnTop(page)).not.toBe(true);
  await expectAt(page, base);

  await drag(120);
  await expect(
    page.getByRole('button', { name: '詳細を見る', exact: true }),
  ).toBeVisible();
  await expectLifted(page);

  await drag(120);
  await expect(closeButton(page)).toHaveCount(0);
  await expectAt(page, base);
  expect(await locateOnTop(page)).toBe(true);
});

test('with a long name, many amenity tags and a long access note the lifted locate button stays clear of the top controls', async ({
  page,
}, testInfo) => {
  test.skip(phoneOnly(testInfo.project.name), 'スマホ幅だけの動き');
  const tall = {
    ...data.spots[0]!,
    id: 'e2e-tall',
    name: '検証専用のとても長い名前のスポット（地下一階の東側通路の奥にある休憩コーナーと屋外テラスの両方）',
    accessNote:
      '検証専用の行き方の説明。地下鉄の改札を出て右へ進み、二つ目の角を左に曲がって、階段を上がった先の広場の奥にあります。',
    facilities: [
      '屋根あり',
      '電源あり',
      'トイレあり',
      '机あり',
      '自販機あり',
      'Wi-Fiあり',
      '喫煙所あり',
      '冷暖房あり',
    ],
    lat: 35.1709,
    lon: 136.9084,
  };
  await page.unroute('**/api/spots');
  await page.route('**/api/spots', (r) =>
    r.fulfill({ json: { ...data, spots: [tall, ...data.spots] } }),
  );
  await page.goto('/?spot=e2e-tall');
  await expect(heading(page, /検証専用のとても長い名前/)).toBeVisible();
  await expectLifted(page);
  if (await hasWebGl(page))
    await expect(
      page.getByRole('button', { name: /^ピンの名前：/ }),
    ).toBeVisible();

  const button = await boxOf(page);
  const others = [
    page.getByRole('region', { name: 'スポット検索' }),
    page.getByRole('button', { name: 'アカウント', exact: true }),
    page.getByRole('button', { name: '使い方・情報', exact: true }),
    listButton(page),
    page.getByRole('button', { name: /^ピンの名前：/ }),
    page.getByRole('button', { name: '地図を再読み込み' }),
    page.getByRole('button', { name: '通知を閉じる' }).locator('..'),
    sheet(page),
  ];
  for (const other of others)
    for (const item of await other.all()) {
      if (!(await item.isVisible())) continue;
      // 見えているかを確かめた後に消えた部品（自分で消える知らせなど）は比べない
      const box = await item.boundingBox();
      if (!box) continue;
      expect(
        intersects(button, box),
        `現在地ボタン ${JSON.stringify(button)} が ${item} ${JSON.stringify(box)} に重ならないこと`,
      ).toBe(false);
    }
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
