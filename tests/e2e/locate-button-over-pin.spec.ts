import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

// スマホ幅でシートの上へ持ち上げた現在地ボタンが、ピンを覆わないこと（2026-12-12）。
// ボタンの箱とピンのアイコンの箱が重なる間は、ボタンを隠す（位置は変えない）。PC の幅は変えない。
// API は Cloudflare Worker にしか無いので、ここでは応答を差し替える。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};

type Box = { x: number; y: number; width: number; height: number };
type Point = { x: number; y: number };

test.beforeEach(async ({ page }) => {
  // スポットの確認期限（validUntil）が実行日で変わらないよう、日付を固定する
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
});

/** 報告の2例：開く URL、選んだスポット、変更前に持ち上げたボタンの下にあったピン */
const CASES = [
  {
    project: 'mobile',
    selected: 'osm-bench-6344772940',
    covered: 'shirakawa-science-museum-bench',
  },
  {
    project: 'narrow',
    selected: 'shimozono-park-bench-northwest',
    covered: 'shimozono-park-bench-east',
  },
] as const;

const locateButton = (page: Page) => page.locator('[data-locate-button]');
const listButton = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/ });
const placeSheet = (page: Page) =>
  page.locator('section[aria-labelledby="selected-place-title"]');
const results = (page: Page) => page.locator('#results');

async function boxOf(page: Page): Promise<Box> {
  return (await locateButton(page).boundingBox())!;
}

/** 地図を作れる環境か（ピンは地図が無いと描かれない） */
async function canDrawMap(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
}

/** ピンのアイコン（スポットは svg、投稿は中の丸）の箱の中心 */
async function pinCenter(page: Page, id: string): Promise<Point> {
  return page.evaluate((spotId) => {
    const pin = document.querySelector(`[data-spot-id="${spotId}"]`)!;
    const icon = (pin.querySelector('svg') ?? pin).getBoundingClientRect();
    return { x: icon.x + icon.width / 2, y: icon.y + icon.height / 2 };
  }, id);
}

/** ピンの中心でいちばん上にあるのがそのピンか。違えば、いちばん上の要素を返す */
async function pinOnTop(page: Page, id: string) {
  const point = await pinCenter(page, id);
  return page.evaluate(
    ([spotId, x, y]) => {
      const top = document.elementFromPoint(Number(x), Number(y));
      return top?.closest(`[data-spot-id="${spotId}"]`)
        ? true
        : (top?.outerHTML.slice(0, 200) ?? '(なし)');
    },
    [id, point.x, point.y] as const,
  );
}

/** 現在地ボタンの中心でいちばん上にあるのが現在地ボタンか */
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

/** 現在地ボタンの箱と重なる、地図の中のピン（スポット・投稿）のアイコン */
async function pinsUnderButton(page: Page) {
  return page.evaluate(() => {
    const button = document
      .querySelector('[data-locate-button]')!
      .getBoundingClientRect();
    const icons = document.querySelectorAll(
      '#spot-map [data-spot-id] svg, #spot-map [data-submission-id]',
    );
    return Array.from(icons)
      .filter((icon) => {
        const box = icon.getBoundingClientRect();
        return (
          box.left < button.right &&
          button.left < box.right &&
          box.top < button.bottom &&
          button.top < box.bottom
        );
      })
      .map(
        (icon) =>
          icon.closest('[data-spot-id]')?.getAttribute('data-spot-id') ??
          icon
            .closest('[data-submission-id]')
            ?.getAttribute('data-submission-id') ??
          '?',
      );
  });
}

/** 完了条件7：ボタンが見えている間は、どのピンのアイコンもボタンの箱に重ならない */
async function expectNoPinUnderVisibleButton(page: Page) {
  if (!(await locateButton(page).isVisible())) return;
  expect(await pinsUnderButton(page)).toEqual([]);
}

/** 現在地ボタンが隠れている：描かない・フォーカスできない・アクセシビリティツリーに出ない */
async function expectHidden(page: Page) {
  await expect(locateButton(page)).toBeHidden();
  await expect(
    page.getByRole('button', { name: '現在地から探す', exact: true }),
  ).toHaveCount(0);
  // Tab を繰り返しても当たらない
  await page.locator('body').focus();
  for (let step = 0; step < 40; step += 1) {
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(
        () => !!document.activeElement?.closest('[data-locate-button]'),
      ),
    ).toBe(false);
  }
  // 位置情報の吹き出し（読み上げ用）は残る
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: '位置情報が許可されていません' }),
  ).toHaveCount(1);
}

/**
 * 地図の上で、ピンにもほかの部品にも当たらない点（ドラッグの始点）を探す。
 * 終点（始点 + by）も画面の中に収める（画面の外で離すと、離したことが地図に届かない）
 */
async function emptyMapPoint(page: Page, by: Point): Promise<Point> {
  // タイルを止めているので、地図の上に警告（「地図を再読み込み」）が出る。
  // 負荷が高いと警告がドラッグの途中で出て、離した点が警告の上になり、MapLibre に離したことが届かない
  // （ドラッグが終わらず、moveend が来ない）。警告が出て地図の上の部品が決まってから点を選ぶ
  await expect(
    page.getByRole('status').filter({ hasText: '地図を読み込めません' }),
  ).toBeVisible();
  const point = await page.evaluate((move) => {
    const sheet =
      document.querySelector('#results') ??
      document.querySelector('section[aria-labelledby="selected-place-title"]');
    const bottom = sheet ? sheet.getBoundingClientRect().top - 8 : innerHeight;
    const onScreen = (x: number, y: number) =>
      x >= 8 && x <= innerWidth - 8 && y >= 8 && y <= innerHeight - 8;
    for (let y = 140; y < bottom; y += 12)
      for (let x = 24; x < innerWidth - 60; x += 12) {
        if (!onScreen(x + move.x, y + move.y)) continue;
        const top = document.elementFromPoint(x, y);
        if (top?.classList.contains('maplibregl-canvas')) return { x, y };
      }
    return null;
  }, by);
  expect(point, '地図の空いている点').not.toBeNull();
  return point!;
}

/** マウスで地図をドラッグする。止まってから離して、慣性で動かないようにする */
async function dragMap(page: Page, by: Point) {
  const from = await emptyMapPoint(page, by);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 12 });
  await page.waitForTimeout(300);
  await page.mouse.up();
}

/** 指で地図をドラッグする（フォーカスを動かさない）。止まってから離す */
async function touchDragMap(page: Page, by: Point) {
  const from = await emptyMapPoint(page, by);
  const cdp = await page.context().newCDPSession(page);
  const at = (p: Point) => [{ x: p.x, y: p.y }];
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: at(from),
  });
  for (let step = 1; step <= 12; step += 1)
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: at({
        x: from.x + (by.x * step) / 12,
        y: from.y + (by.y * step) / 12,
      }),
    });
  await page.waitForTimeout(300);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  });
  await cdp.detach();
}

/** 地図の中に全体が見えていて、ボタンの下にないピン（選んだスポットのピンでもよい）を1つ選ぶ */
async function pickPin(page: Page): Promise<string> {
  const id = await page.evaluate(() => {
    const button = document
      .querySelector('[data-locate-button]')!
      .getBoundingClientRect();
    const sheet =
      document.querySelector('#results') ??
      document.querySelector('section[aria-labelledby="selected-place-title"]');
    const bottom = sheet ? sheet.getBoundingClientRect().top : innerHeight;
    for (const pin of document.querySelectorAll('#spot-map [data-spot-id]')) {
      const spotId = pin.getAttribute('data-spot-id');
      const box = pin.querySelector('svg')!.getBoundingClientRect();
      const inside =
        box.left >= 8 &&
        box.right <= innerWidth - 60 &&
        box.top >= 150 &&
        box.bottom <= bottom - 8;
      const clearOfButton =
        box.right < button.left - 4 ||
        button.right + 4 < box.left ||
        box.bottom < button.top - 4 ||
        button.bottom + 4 < box.top;
      if (inside && clearOfButton) return spotId;
    }
    return null;
  });
  expect(id, '動かすピン').not.toBeNull();
  return id!;
}

/**
 * 完了条件5・6：見えているボタンの中心へピンを動かすと隠れて、ピンが押せる。
 * 元の位置へ戻すと、ボタンは同じ位置に戻って押せる。
 */
async function dragPinUnderButtonAndBack(page: Page) {
  await expect(locateButton(page)).toBeVisible();
  await expect.poll(() => pinsUnderButton(page)).toEqual([]);
  expect(await locateOnTop(page)).toBe(true);
  const before = await boxOf(page);

  const id = await pickPin(page);
  const pin = await pinCenter(page, id);
  const by = {
    x: before.x + before.width / 2 - pin.x,
    y: before.y + before.height / 2 - pin.y,
  };
  await dragMap(page, by);

  await expect(locateButton(page)).toBeHidden();
  await expect.poll(() => pinOnTop(page, id)).toBe(true);
  expect(await pinsUnderButton(page)).toContain(id);

  // 元へ戻す
  await dragMap(page, { x: -by.x, y: -by.y });
  await expect(locateButton(page)).toBeVisible();
  await expect.poll(() => pinsUnderButton(page)).toEqual([]);
  const after = await boxOf(page);
  expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
  await expect.poll(() => locateOnTop(page)).toBe(true);
  await expectNoPinUnderVisibleButton(page);
}

for (const example of CASES) {
  test(`on ${example.project} the lifted locate button does not cover ${example.covered} next to ${example.selected}`, async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== example.project,
      '報告の画面の大きさだけで確かめる',
    );
    await page.goto(`/?spot=${example.selected}`);
    await expect(placeSheet(page)).toBeVisible();
    test.skip(!(await canDrawMap(page)), '地図を作れない環境ではピンが無い');
    await expect(
      page.locator(`[data-spot-id="${example.covered}"]`),
    ).toBeAttached();

    // 完了条件1・2：覆われていたピンが押せる
    await expect.poll(() => pinOnTop(page, example.covered)).toBe(true);
    // 完了条件3：選んだスポットのピンも押せる
    expect(await pinOnTop(page, example.selected)).toBe(true);
    // 完了条件4：ボタンは隠れている
    await expectHidden(page);
    await expectNoPinUnderVisibleButton(page);
  });
}

test('the lifted locate button hides while a dragged pin is under it, and comes back where it was (place sheet)', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'desktop', 'スマホ幅だけの動き');
  await page.goto('/?spot=noritake-garden');
  await expect(placeSheet(page)).toBeVisible();
  test.skip(!(await canDrawMap(page)), '地図を作れない環境ではピンが無い');
  await expect(page.locator('#spot-map [data-spot-id]').first()).toBeVisible();
  await dragPinUnderButtonAndBack(page);
});

test('the lifted locate button hides while a dragged pin is under it, and comes back where it was (results sheet)', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'mobile',
    '一覧の peek は 390px 幅で確かめる',
  );
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  test.skip(!(await canDrawMap(page)), '地図を作れない環境ではピンが無い');
  await page.getByRole('button', { name: /^検索条件を開く/ }).click();
  await page.getByLabel('検索する地域').selectOption('hisaya');
  await page.getByRole('button', { name: /^検索条件を閉じる/ }).click();
  await expect(results(page)).toBeVisible();
  await expect
    .poll(() =>
      results(page).evaluate((el) => (el as HTMLElement).offsetHeight),
    )
    .toBe(170);
  await expect(page.locator('#spot-map [data-spot-id]').first()).toBeVisible();
  await dragPinUnderButtonAndBack(page);
});

test('the lifted locate button stays while it has keyboard focus, and hides after the focus leaves', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === 'desktop', 'スマホ幅だけの動き');
  await page.goto('/?spot=noritake-garden');
  await expect(placeSheet(page)).toBeVisible();
  test.skip(!(await canDrawMap(page)), '地図を作れない環境ではピンが無い');
  await expect(page.locator('#spot-map [data-spot-id]').first()).toBeVisible();
  await expect(locateButton(page)).toBeVisible();
  await expect.poll(() => pinsUnderButton(page)).toEqual([]);

  // シートのつまみ（DOM で現在地ボタンのすぐ後）から Shift+Tab でボタンへ（地図のピンを順に通ると、
  // 地図の入れ物が動くことがある。「保存済みの場所」はシートに覆われて隠れるので出発点にしない。2026-12-12）
  await placeSheet(page)
    .getByRole('button', { name: 'シートを拡大または縮小' })
    .focus();
  await page.keyboard.press('Shift+Tab');
  expect(
    await locateButton(page).evaluate(
      (el) => document.activeElement === el && el.matches(':focus-visible'),
    ),
    'Tab で現在地ボタンにフォーカスが当たる',
  ).toBe(true);
  const before = await boxOf(page);

  // 指でピンをボタンの下へ動かす（フォーカスは動かない）
  const id = await pickPin(page);
  const pin = await pinCenter(page, id);
  await touchDragMap(page, {
    x: before.x + before.width / 2 - pin.x,
    y: before.y + before.height / 2 - pin.y,
  });
  await expect.poll(() => pinsUnderButton(page)).toContain(id);
  // フォーカスがある間は隠さない
  await expect(locateButton(page)).toBeVisible();
  await expect(locateButton(page)).toBeFocused();

  // フォーカスが外れると隠れる
  await page.keyboard.press('Shift+Tab');
  await expect(locateButton(page)).not.toBeFocused();
  await expect(locateButton(page)).toBeHidden();
  await expect.poll(() => pinOnTop(page, id)).toBe(true);
});

test('on PC widths the locate button stays where it was and visible for the reported spots', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'PC の幅だけの確認');
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  const base = await boxOf(page);
  for (const example of CASES) {
    await page.goto(`/?spot=${example.selected}`);
    await expect(placeSheet(page)).toBeVisible();
    await expect(locateButton(page)).toBeVisible();
    await expect
      .poll(async () => {
        const box = await boxOf(page);
        return Math.max(Math.abs(box.x - base.x), Math.abs(box.y - base.y));
      })
      .toBeLessThanOrEqual(1);
    expect(await locateOnTop(page)).toBe(true);
  }
});
