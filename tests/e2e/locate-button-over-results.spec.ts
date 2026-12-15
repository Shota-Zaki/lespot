import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// スマホ幅で一覧のシートを開いている間の現在地ボタン（2026-12-12）。
// peek と場所のある half ではシートの上端の 12px 上へ持ち上げ、場所が無いとき（full、背の低い画面の half）は隠す。
// PC の幅は変えない。API は Cloudflare Worker にしか無いので、ここでは応答を差し替える。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};

type Box = { x: number; y: number; width: number; height: number };

test.beforeEach(async ({ page }) => {
  // スポットの確認期限（validUntil）が実行日で変わらないよう、日付を固定する
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
});

const listButton = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/ });
const locateButton = (page: Page) => page.locator('[data-locate-button]');
const results = (page: Page) => page.locator('#results');
const grip = (page: Page) =>
  results(page).getByRole('button', { name: 'シートを拡大または縮小' });
const sortLine = (page: Page) => page.locator('#results header p');
const bubble = (page: Page) =>
  page.getByRole('status').filter({ hasText: '位置情報が許可されていません' });

async function expectAccessible(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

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

/** シートを出していないときの現在地ボタンの位置を測る */
async function measureBase(page: Page): Promise<Box> {
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  return boxOf(page);
}

/** 起動時の位置情報の通知（トースト）を閉じる。閉じると、現在地ボタンの上の吹き出しに同じ知らせが出る */
async function dismissToast(page: Page) {
  const close = page.getByRole('button', { name: '通知を閉じる' });
  // 知らせは自分で消えることがある（8秒）。押す前に消えたら、そのまま進む
  await close.click({ timeout: 1000 }).catch(() => undefined);
  await expect(close).toHaveCount(0);
}

/** 検索条件で地域を選び、一覧を小さい表示（peek、170px）で開く */
async function openPeek(page: Page) {
  await page.getByRole('button', { name: /^検索条件を開く/ }).click();
  await page.getByLabel('検索する地域').selectOption('hisaya');
  await page.getByRole('button', { name: /^検索条件を閉じる/ }).click();
  await expect(results(page)).toBeVisible();
  await expectSheetHeight(page, 170);
}

async function sheetHeight(page: Page) {
  return results(page).evaluate((el) => (el as HTMLElement).offsetHeight);
}

async function expectSheetHeight(page: Page, height: number) {
  await expect.poll(() => sheetHeight(page)).toBe(height);
}

/** つまみを押して一段大きくする（peek → half → full） */
async function extend(page: Page) {
  const before = await sheetHeight(page);
  await grip(page).click();
  await expect.poll(() => sheetHeight(page)).toBeGreaterThan(before);
}

/** つまみを下へ引いて一段小さくする（full → half → peek） */
async function reduce(page: Page) {
  const before = await sheetHeight(page);
  const box = (await grip(page).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 80, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => sheetHeight(page)).toBeLessThan(before);
}

/** 現在地ボタンがシートの上端の 11〜13px 上、右端から 56px 以上内側にあり、押せる */
async function expectLifted(page: Page) {
  await expect
    .poll(async () => {
      const button = await boxOf(page);
      const sheet = (await results(page).boundingBox())!;
      return sheet.y - (button.y + button.height);
    })
    .toBeGreaterThanOrEqual(11);
  const button = await boxOf(page);
  const sheet = (await results(page).boundingBox())!;
  expect(sheet.y - (button.y + button.height)).toBeLessThanOrEqual(13);
  expect(button.x + button.width).toBeLessThanOrEqual(
    page.viewportSize()!.width - 56,
  );
  await expect(locateButton(page)).toBeVisible();
  expect(await locateOnTop(page)).toBe(true);
  // 押せる（押さずに、押すための確かめだけを行う）
  await locateButton(page).click({ trial: true, timeout: 2000 });
}

/** 現在地ボタンが隠れている：描かない・フォーカスできない・アクセシビリティツリーに出ない */
async function expectCovered(page: Page) {
  await expect(locateButton(page)).toBeHidden();
  expect(
    await locateButton(page).evaluate((el) => {
      (el as HTMLElement).focus();
      return document.activeElement === el;
    }),
  ).toBe(false);
  await expect(
    page
      .getByRole('button', { name: '現在地から探す', exact: true })
      .and(locateButton(page)),
  ).toHaveCount(0);
}

/** 現在地ボタンが、測っておいた元の位置にあり（差 1px 以内）、見えていて押せる */
async function expectAtBase(page: Page, base: Box) {
  await expect
    .poll(async () => {
      const box = await boxOf(page);
      return Math.max(Math.abs(box.x - base.x), Math.abs(box.y - base.y));
    })
    .toBeLessThanOrEqual(1);
  await expect(locateButton(page)).toBeVisible();
  expect(await locateOnTop(page)).toBe(true);
}

/** 持ち上げた現在地ボタンが、ほかの操作・表示と重ならない */
async function expectClear(page: Page) {
  const button = await boxOf(page);
  const others = [
    page.getByRole('region', { name: 'スポット検索' }),
    page.getByRole('button', { name: 'アカウント', exact: true }),
    page.getByRole('button', { name: '使い方・情報', exact: true }),
    listButton(page),
    page
      .getByRole('status')
      .filter({ hasText: '地図を読み込めません' })
      .locator('..'),
    page.getByTestId('slide-zoom-control'),
    page.locator('.maplibregl-ctrl-attrib'),
    page.locator('[data-notice-bar]'),
    results(page),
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
  // 検索の入れ物・右上の3つ・一覧のシートは必ず比べている
  expect(compared).toBeGreaterThanOrEqual(5);
}

/** 地図を作れる環境では、地図の部品（ピン・警告・ズームのつまみ）が出るまで待つ */
async function waitForMap(page: Page) {
  const withMap = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
  if (!withMap) return;
  await expect(page.locator('button[data-spot-id]').first()).toBeVisible();
  await expect(page.getByTestId('slide-zoom-control')).toBeVisible();
  await expect(
    page.getByRole('status').filter({ hasText: '地図を読み込めません' }),
  ).toBeVisible();
}

async function expectBubbleKept(page: Page) {
  await expect(bubble(page)).toHaveCount(1);
}

test.describe('on phone widths', () => {
  // 画面の大きさは各テストで変えるので、スマホの設定の mobile（390×664）で1回だけ確かめる
  test.skip(({ viewport }) => viewport?.width !== 390, 'スマホ幅だけの動き');

  test('390×844: lifted over peek and half, hidden over full, back in place after closing', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const base = await measureBase(page);
    await waitForMap(page);
    await dismissToast(page);
    await expectBubbleKept(page);

    // 一覧のボタンで half を開く（地域の選択は位置情報の知らせを消すので、吹き出しの確かめには使わない）
    await listButton(page).click();
    await expect(results(page)).toBeVisible();
    await expectLifted(page);
    await expectClear(page);
    await expectBubbleKept(page);
    await expectAccessible(page);

    await reduce(page);
    await expectSheetHeight(page, 170);
    await expectLifted(page);
    await expectClear(page);
    await expectBubbleKept(page);
    await expectAccessible(page);

    await extend(page);
    await extend(page);
    await expectCovered(page);
    await expectBubbleKept(page);
    await expectAccessible(page);

    // full で隠れた状態から peek に下げると、また持ち上がる
    await reduce(page);
    await reduce(page);
    await expectSheetHeight(page, 170);
    await expectLifted(page);

    // × で閉じると元の位置へ戻る
    await page.getByRole('button', { name: '結果一覧を閉じる' }).click();
    await expect(results(page)).toHaveCount(0);
    await expectAtBase(page, base);
  });

  for (const size of [
    { width: 320, height: 740 },
    { width: 390, height: 600 },
  ]) {
    test(`${size.width}×${size.height}: lifted over peek, hidden over half and full`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      const base = await measureBase(page);
      await waitForMap(page);
      await dismissToast(page);
      await expectBubbleKept(page);

      // 一覧のボタンで開く half では、持ち上げる場所が無いので隠す
      await listButton(page).click();
      await expect(results(page)).toBeVisible();
      await expectCovered(page);
      await expectBubbleKept(page);
      await expectAccessible(page);

      await reduce(page);
      await expectSheetHeight(page, 170);
      await expectLifted(page);
      await expectClear(page);
      await expectBubbleKept(page);
      await expectAccessible(page);

      // × で閉じると元の位置へ戻る
      await page.getByRole('button', { name: '結果一覧を閉じる' }).click();
      await expect(results(page)).toHaveCount(0);
      await expectAtBase(page, base);

      // 開き直して full まで広げても隠したまま
      await listButton(page).click();
      await expect(results(page)).toBeVisible();
      await extend(page);
      await expectCovered(page);
      await expectBubbleKept(page);
      await expectAccessible(page);

      // 背の低い画面の full でも、シートの上端（つまみ・×）は検索欄・右上の列の下に入らないので、
      // × で閉じられる（2026-12-12、full-sheet-top.spec.ts）
      await page.getByRole('button', { name: '結果一覧を閉じる' }).click();
      await expect(results(page)).toHaveCount(0);
      await expectAtBase(page, base);
    });
  }

  test('the list button opens a half sheet that hides the button on a 390×664 screen', async ({
    page,
  }) => {
    const base = await measureBase(page);
    await listButton(page).click();
    await expect(results(page)).toBeVisible();
    await expectCovered(page);
    // 位置は動かしていない
    const box = await boxOf(page);
    expect(Math.abs(box.y - base.y)).toBeLessThanOrEqual(1);
  });

  test('keyboard: Tab reaches the lifted button over peek, and skips it over full', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await measureBase(page);
    await dismissToast(page);
    await openPeek(page);
    await expectLifted(page);
    // 出発点はシートのつまみ（シートで最初にフォーカスできる部品）。DOM で現在地ボタンのすぐ後にあるので、
    // Shift+Tab でボタンへ戻る（下のバーの「保存済みの場所」はシートに覆われて隠れるので出発点にしない。2026-12-12）
    await grip(page).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(locateButton(page)).toBeFocused();
    // フォーカスの枠（2px 外側の線）がシートに隠れない
    const button = await boxOf(page);
    const sheet = (await results(page).boundingBox())!;
    expect(
      intersects(
        {
          x: button.x - 5,
          y: button.y - 5,
          width: button.width + 10,
          height: button.height + 10,
        },
        sheet,
      ),
    ).toBe(false);

    await extend(page);
    await extend(page);
    await expectCovered(page);
    await grip(page).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(locateButton(page)).not.toBeFocused();
  });
});

test.describe('on phone widths with a current location far from Sakae', () => {
  test.use({
    geolocation: { latitude: 34.95, longitude: 137.17 },
    permissions: ['geolocation'],
  });
  test.skip(({ viewport }) => viewport?.width !== 390, 'スマホ幅だけの動き');

  test('pressing the lifted button over peek keeps the list open and sorts from the current location', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await measureBase(page);
    await expect(page.getByRole('img', { name: '現在地' })).toBeAttached();
    await openPeek(page);
    await expect(sortLine(page)).toHaveText('久屋大通から近い順 · 直線距離');
    await expectLifted(page);

    await locateButton(page).click();
    await expect(sortLine(page)).toHaveText('現在地から近い順 · 直線距離');
    await expect(results(page)).toBeVisible();
    expect(await sheetHeight(page)).toBe(170);
    await expectLifted(page);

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

  test('Enter on the lifted button starts locating', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await measureBase(page);
    await expect(page.getByRole('img', { name: '現在地' })).toBeAttached();
    await openPeek(page);
    await expectLifted(page);
    // シートのつまみから Shift+Tab でボタンへ（「保存済みの場所」はシートに覆われて隠れる）
    await grip(page).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(locateButton(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(sortLine(page)).toHaveText('現在地から近い順 · 直線距離');
    await expect(results(page)).toBeVisible();
  });
});

test('on PC widths the locate button stays where it was when the list opens', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'PC の幅だけの確認');
  await page.setViewportSize({ width: 1280, height: 800 });
  const base = await measureBase(page);
  await listButton(page).click();
  await expect(results(page)).toBeVisible();
  // 一覧でも持ち上げ・隠しの印は App から渡るが、CSS（799px 以下だけ）が使わないので動かない
  const moved = await page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const button = document.querySelector<HTMLElement>(
          '[data-locate-button]',
        )!;
        const first = button.getBoundingClientRect();
        let frames = 0;
        let changed = false;
        const step = (): void => {
          const rect = button.getBoundingClientRect();
          if (Math.abs(rect.x - first.x) > 1 || Math.abs(rect.y - first.y) > 1)
            changed = true;
          frames += 1;
          if (frames < 40) requestAnimationFrame(step);
          else resolve(changed);
        };
        requestAnimationFrame(step);
      }),
  );
  expect(moved).toBe(false);
  await expectAtBase(page, base);
  await locateButton(page).click({ trial: true, timeout: 2000 });
  await expectAccessible(page);
});
