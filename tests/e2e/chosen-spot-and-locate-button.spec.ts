import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 名前で選んだスポットが絞り込みに合わないときの動きと、
// スマホ幅で詳細を出している間の現在地ボタンの位置（2026-12-08）。
// API は Cloudflare Worker にしか無いので、ここでは応答を差し替える。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};
const UNFILTERED = '絞り込みを外して表示しました';

async function expectAccessible(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, level: 2 });
const closeButton = (page: Page) =>
  page.getByRole('button', { name: 'スポット詳細を閉じる' });
const listButton = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/ });
const sortLine = (page: Page) => page.locator('#results header p');
const chargeChip = (page: Page) =>
  page
    .getByRole('group', { name: 'ワンタップ絞り込み' })
    .getByRole('button', { name: '充電' });

/** 「充電」を入れて0件にしてから、検索候補の「ノリタケの森」を選ぶ */
async function chooseHiddenSpot(page: Page) {
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  await chargeChip(page).click();
  await expect(chargeChip(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(listButton(page)).toHaveAttribute(
    'aria-label',
    'スポット一覧を開く（0件）',
  );
  await page.getByLabel('スポット名・場所').fill('ノリタケ');
  await page.getByRole('option', { name: /ノリタケの森/ }).click();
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

test('opens a spot chosen by name after dropping the filters that hide it, and says so', async ({
  page,
}) => {
  await chooseHiddenSpot(page);

  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expect(page.getByRole('status').getByText(UNFILTERED)).toBeVisible();
  await expect(chargeChip(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByLabel('スポット名・場所')).toHaveValue('ノリタケの森');
  await expect(page).toHaveURL(/\/\?spot=noritake-garden$/);
  await expectAccessible(page);
});

test.describe('with a current location far from the spot', () => {
  // スポットから3kmより遠い、スポットの範囲内の座標
  test.use({
    geolocation: { latitude: 34.95, longitude: 137.17 },
    permissions: ['geolocation'],
  });

  test('keeps the spot chosen by name open when the location is known, and writes no coordinates', async ({
    page,
  }) => {
    await chooseHiddenSpot(page);

    await expect(heading(page, 'ノリタケの森')).toBeVisible();
    await expect(page.getByRole('status').getByText(UNFILTERED)).toBeVisible();
    await expect(page.getByRole('img', { name: '現在地' })).toBeAttached();
    await expect(heading(page, 'ノリタケの森')).toBeVisible();

    // URL のクエリは spot だけ。URL とストレージに現在地の数値を書かない
    const url = new URL(page.url());
    expect([...url.searchParams.entries()]).toEqual([
      ['spot', 'noritake-garden'],
    ]);
    expect(url.hash).toBe('');
    const stored = await page.evaluate(() =>
      JSON.stringify([
        location.href,
        { ...localStorage },
        { ...sessionStorage },
      ]),
    );
    for (const value of ['34.95', '137.17'])
      expect(stored).not.toContain(value);

    // 起点はスポットのまま
    await closeButton(page).click();
    await listButton(page).click();
    await expect(sortLine(page)).toHaveText(
      'ノリタケの森から近い順 · 直線距離',
    );
  });
});

// ---- ここから下は、スマホ幅で詳細（小さい表示）を出している間の現在地ボタン ----

type Box = { x: number; y: number; width: number; height: number };

const locateButton = (page: Page) => page.getByTitle('現在地に戻る');
const placeSheet = (page: Page) =>
  page.locator('section[aria-labelledby="selected-place-title"]');

/** 2つの箱が重なるか（接するだけは重ならない） */
function intersects(a: Box, b: Box) {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

async function boxOf(page: Page): Promise<Box> {
  return (await locateButton(page).boundingBox())!;
}

/** 現在地ボタンの中心でいちばん上にあるのが現在地ボタンか。違えば、いちばん上の要素を返す */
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

/** 現在地ボタンがシートの上端より上にあり、押せる位置にある */
async function expectLifted(page: Page) {
  await expect
    .poll(async () => {
      const button = await boxOf(page);
      const sheet = (await placeSheet(page).boundingBox())!;
      return sheet.y - (button.y + button.height);
    })
    .toBeGreaterThanOrEqual(0);
  expect(await locateOnTop(page)).toBe(true);
}

/** 現在地ボタンが、測っておいた元の位置にある（差 1px 以内） */
async function expectAt(page: Page, base: Box) {
  await expect
    .poll(async () => {
      const box = await boxOf(page);
      return Math.max(Math.abs(box.x - base.x), Math.abs(box.y - base.y));
    })
    .toBeLessThanOrEqual(1);
}

/** 起動時の位置情報の通知（トースト）を閉じる。閉じると、現在地ボタンの上の吹き出しに同じ知らせが出る */
async function dismissToast(page: Page) {
  const close = page.getByRole('button', { name: '通知を閉じる' });
  // 知らせは自分で消えることがある（8秒）。押す前に消えたら、そのまま進む
  await close.click({ timeout: 1000 }).catch(() => undefined);
  await expect(close).toHaveCount(0);
}

/**
 * しばらくの間（画面の更新40回ぶん）、現在地ボタンを見張る。
 * 途中で位置が動いたか、持ち上げの目印（CSS 変数 --locate-lift）が付いたかを返す。
 * 「持ち上げない」ことを、遅れて持ち上がる場合も含めて確かめるために使う。
 */
async function watchLocateButton(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ moved: boolean; lifted: boolean }>((resolve) => {
        const button = document.querySelector<HTMLElement>(
          '[data-locate-button]',
        )!;
        const first = button.getBoundingClientRect();
        let moved = false;
        let lifted = false;
        let frames = 0;
        const step = (): void => {
          const rect = button.getBoundingClientRect();
          if (Math.abs(rect.x - first.x) > 1 || Math.abs(rect.y - first.y) > 1)
            moved = true;
          if (button.parentElement?.style.getPropertyValue('--locate-lift'))
            lifted = true;
          frames += 1;
          if (frames < 40) requestAnimationFrame(step);
          else resolve({ moved, lifted });
        };
        requestAnimationFrame(step);
      }),
  );
}

/** シートを出していないときの現在地ボタンの位置を測る */
async function measureBase(page: Page): Promise<Box> {
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  return boxOf(page);
}

test('on phone widths the locate button sits above the place sheet in peek size, clear of other controls', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'desktop', 'スマホ幅だけの動き');
  const base = await measureBase(page);
  await page.goto('/?spot=noritake-garden');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expectLifted(page);

  // 地図を作れる環境では、地図の部品（ピン・警告・ズームのつまみ）が出るまで待ってから比べる
  const withMap = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
  if (withMap) {
    await expect(page.locator('button[data-spot-id]').first()).toBeVisible();
    await expect(page.getByTestId('slide-zoom-control')).toBeVisible();
    await expect(
      page.getByRole('status').filter({ hasText: '地図を読み込めません' }),
    ).toBeVisible();
    await expectLifted(page);
  }

  // ほかの操作・表示と重ならない
  const button = await boxOf(page);
  const viewport = page.viewportSize()!;
  // 右端のズームのつまみの押せる帯（右端から 48px）にかからない
  expect(button.x + button.width).toBeLessThanOrEqual(viewport.width - 48);
  const others = [
    page.getByRole('region', { name: 'スポット検索' }),
    page.getByRole('button', { name: 'アカウント', exact: true }),
    page.getByRole('button', { name: '使い方・情報', exact: true }),
    listButton(page),
    // 地図の警告（タイルは止めてあるので、地図を作れる環境では出る）
    page
      .getByRole('status')
      .filter({ hasText: '地図を読み込めません' })
      .locator('..'),
    page.locator('.maplibregl-ctrl-attrib'),
    page.getByRole('button', { name: '通知を閉じる' }).locator('..'),
    page.getByTestId('slide-zoom-control'),
    placeSheet(page),
  ];
  let compared = 0;
  for (const other of others) {
    for (const item of await other.all()) {
      if (!(await item.isVisible())) continue;
      // 見えているかを確かめた後に消えた部品（自分で消える知らせなど）は比べない
      const box = await item.boundingBox();
      if (!box) continue;
      compared += 1;
      expect(
        intersects(button, box),
        `現在地ボタン ${JSON.stringify(button)} が ${item} ${JSON.stringify(box)} に重ならないこと`,
      ).toBe(false);
    }
  }
  // 検索の入れ物・右上の3つ・シートは必ず比べている。地図を作れる環境では、名前のボタン・警告・ズームのつまみも比べている
  expect(compared).toBeGreaterThanOrEqual(withMap ? 8 : 5);

  // 位置情報を許可していないときの吹き出しは、持ち上げている間は画面に描かない
  await dismissToast(page);
  const bubble = page
    .getByRole('status')
    .filter({ hasText: '位置情報が許可されていません' });
  // 読み上げ用には残っている（1px 角）
  await expect(bubble).toHaveCount(1);
  const bubbleBox = await bubble.boundingBox();
  if (bubbleBox) {
    expect(bubbleBox.width).toBeLessThanOrEqual(1);
    expect(bubbleBox.height).toBeLessThanOrEqual(1);
  }
  await expectLifted(page);
  await expectAccessible(page);

  // 「詳細を見る」で開いた間は、今までどおりシートの下
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click();
  await expect.poll(() => locateOnTop(page)).not.toBe(true);
  await expectAt(page, base);
  await page.getByRole('button', { name: '詳細を閉じる', exact: true }).click();
  await expectLifted(page);

  // × で閉じると、元の位置へ戻る
  await closeButton(page).click();
  await expect(closeButton(page)).toHaveCount(0);
  await expectAt(page, base);
  expect(await locateOnTop(page)).toBe(true);

  // 一覧のボタンで開く half は、この画面（mobile・narrow）では持ち上げる場所が無いので、
  // ボタンを動かさずに隠す（2026-12-12。持ち上げる場合は locate-button-over-results.spec.ts）
  await listButton(page).click();
  await expect(page.locator('#results')).toBeVisible();
  await expect(locateButton(page)).toBeHidden();
  await expectAt(page, base);
});

test('on PC widths the locate button stays where it was when the place panel opens', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'PC の幅だけの確認');
  const base = await measureBase(page);
  await page.goto('/?spot=noritake-garden');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  // PC でも持ち上げる高さは渡るが、CSS（799px 以下だけ）が使わないので動かない
  expect((await watchLocateButton(page)).moved).toBe(false);
  await expectAt(page, base);
  const box = await boxOf(page);
  expect(Math.abs(box.width - base.width)).toBeLessThanOrEqual(1);
  expect(await locateOnTop(page)).toBe(true);
});

test.describe('the lifted locate button with a current location far from the spot', () => {
  test.use({
    geolocation: { latitude: 34.95, longitude: 137.17 },
    permissions: ['geolocation'],
  });

  test('pressing it over the place sheet makes the current location the origin and puts it back', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name === 'desktop', 'スマホ幅だけの動き');
    const base = await measureBase(page);
    await page.goto('/?spot=noritake-garden');
    await expect(heading(page, 'ノリタケの森')).toBeVisible();
    await expect(page.getByRole('img', { name: '現在地' })).toBeAttached();
    await expectLifted(page);

    // 詳細を閉じずに押す
    await locateButton(page).click();
    await expect(closeButton(page)).toHaveCount(0);
    await expectAt(page, base);
    await listButton(page).click();
    await expect(sortLine(page)).toHaveText('現在地から近い順 · 直線距離');
    await expectAt(page, base);

    const stored = await page.evaluate(() =>
      JSON.stringify([
        location.href,
        { ...localStorage },
        { ...sessionStorage },
      ]),
    );
    for (const value of ['34.95', '137.17'])
      expect(stored).not.toContain(value);
  });
});

test('on a short phone screen the locate button is not lifted into the top-right column', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', '390px 幅で1回だけ確かめる');
  // 横向きに近い、背の低い画面。持ち上げると右上の列（スポット一覧）に近づきすぎる
  await page.setViewportSize({ width: 390, height: 420 });
  const base = await measureBase(page);
  await page.goto('/?spot=noritake-garden');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  expect(await watchLocateButton(page)).toEqual({
    moved: false,
    lifted: false,
  });
  // 今までどおりの位置（シートの下）
  await expectAt(page, base);
  expect(await locateOnTop(page)).not.toBe(true);
});
