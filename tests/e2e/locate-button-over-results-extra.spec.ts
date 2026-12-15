import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 一覧のシートの上の現在地ボタン（2026-12-12）の追加の確かめ：
// 画面の大きさの変更・回転への追従、peek・half・full を行き来したときの揺れ、詳細のシートへの切り替え。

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

test.skip(({ viewport }) => viewport?.width !== 390, 'スマホの設定で1回だけ');

const listButton = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/ });
const locateButton = (page: Page) => page.locator('[data-locate-button]');
const results = (page: Page) => page.locator('#results');
const grip = (page: Page) =>
  results(page).getByRole('button', { name: 'シートを拡大または縮小' });
const placeSheet = (page: Page) =>
  page.locator('section[aria-labelledby="selected-place-title"]');

async function boxOf(page: Page): Promise<Box> {
  return (await locateButton(page).boundingBox())!;
}

async function sheetHeight(page: Page) {
  return results(page).evaluate((el) => (el as HTMLElement).offsetHeight);
}

async function locateOnTop(page: Page) {
  const box = await boxOf(page);
  return page.evaluate(
    ([x, y]) =>
      !!document.elementFromPoint(x!, y!)?.closest('[data-locate-button]'),
    [box.x + box.width / 2, box.y + box.height / 2],
  );
}

async function expectLiftedOver(page: Page, sheet: () => Promise<Box>) {
  await expect
    .poll(async () => {
      const button = await boxOf(page);
      return (await sheet()).y - (button.y + button.height);
    })
    .toBeGreaterThanOrEqual(11);
  const button = await boxOf(page);
  expect((await sheet()).y - (button.y + button.height)).toBeLessThanOrEqual(
    13,
  );
  await expect(locateButton(page)).toBeVisible();
  expect(await locateOnTop(page)).toBe(true);
}

const expectLifted = (page: Page) =>
  expectLiftedOver(page, async () => (await results(page).boundingBox())!);

async function expectCovered(page: Page) {
  await expect(locateButton(page)).toBeHidden();
  expect(
    await locateButton(page).evaluate((el) => {
      (el as HTMLElement).focus();
      return document.activeElement === el;
    }),
  ).toBe(false);
}

async function expectAccessible(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

async function extend(page: Page) {
  const before = await sheetHeight(page);
  await grip(page).click();
  await expect.poll(() => sheetHeight(page)).toBeGreaterThan(before);
}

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

/**
 * 40フレームの間、現在地ボタンの位置と見え方が変わらないか。
 * 変わったフレームの記録を返す（空なら揺れていない）
 */
async function watchSteady(page: Page) {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve) => {
        const button = document.querySelector<HTMLElement>(
          '[data-locate-button]',
        )!;
        const snap = () => {
          const r = button.getBoundingClientRect();
          return `${Math.round(r.x)},${Math.round(r.y)},${getComputedStyle(button).visibility}`;
        };
        const first = snap();
        const changes: string[] = [];
        let frames = 0;
        const step = (): void => {
          const now = snap();
          if (now !== first) changes.push(`${frames}: ${first} -> ${now}`);
          frames += 1;
          if (frames < 40) requestAnimationFrame(step);
          else resolve(changes);
        };
        requestAnimationFrame(step);
      }),
  );
}

/**
 * 操作の間ずっと、フレームごとに「見えていて、シートに重なり、シートより手前に描かれている」瞬間が無いかを記録する。
 * （シートの大きさが変わった直後の1フレームは、ボタンが前の位置のままシートの後ろに入る。シートに隠れて見えないので数えない）
 */
async function startOverlapWatch(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as {
      __overlap: string[];
      __stop: boolean;
      __label: string;
    };
    w.__overlap = [];
    w.__stop = false;
    w.__label = '';
    const check = (when: string): void => {
      const button = document.querySelector<HTMLElement>(
        '[data-locate-button]',
      );
      const sheet = document.querySelector<HTMLElement>('#results');
      if (button && sheet) {
        const b = button.getBoundingClientRect();
        const s = sheet.getBoundingClientRect();
        const visible = getComputedStyle(button).visibility !== 'hidden';
        const overlaps =
          b.x < s.right && s.x < b.right && b.y < s.bottom && s.y < b.bottom;
        const onTop = !!document
          .elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
          ?.closest('[data-locate-button]');
        if (visible && overlaps && onTop)
          w.__overlap.push(
            `[${w.__label}] ${when}: button y=${Math.round(b.y)}..${Math.round(b.bottom)} sheet top=${Math.round(s.y)}`,
          );
      }
    };
    const step = (): void => {
      check('rAF');
      if (!w.__stop) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    // アプリの ResizeObserver より後に作るので、同じフレームでアプリの測りの後（描く直前）に呼ばれる
    const sheet = document.querySelector('#results');
    if (sheet) new ResizeObserver(() => check('before paint')).observe(sheet);
  });
}

async function stopOverlapWatch(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as { __overlap: string[]; __stop: boolean };
    w.__stop = true;
    return w.__overlap;
  });
}

test('the lift and the hiding follow screen resizes and rotation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);

  // 390×844 の half は持ち上げる
  await listButton(page).click();
  await expect(results(page)).toBeVisible();
  await expectLifted(page);

  // 背の低い画面（390×664）にすると、half では場所が無いので隠す
  await page.setViewportSize({ width: 390, height: 664 });
  await expectCovered(page);
  await expectAccessible(page);

  // 元の大きさに戻すと、また持ち上げる
  await page.setViewportSize({ width: 390, height: 844 });
  await expectLifted(page);

  // 横向き（844×390、PC の幅）では持ち上げも隠しもしない
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(locateButton(page)).toBeVisible();
  expect(
    await locateButton(page).evaluate((el) => getComputedStyle(el).visibility),
  ).toBe('visible');
  expect(await locateOnTop(page)).toBe(true);
  await expectAccessible(page);

  // 縦向きに戻すと、また持ち上げる
  await page.setViewportSize({ width: 390, height: 844 });
  await expectLifted(page);

  // 横向きのスマホ幅（664×390 は 799px 以下）では、half に場所が無いので隠す
  await page.setViewportSize({ width: 664, height: 390 });
  await expectCovered(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectLifted(page);
});

test('moving between peek, half and full does not make the button jitter', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  await listButton(page).click();
  await expect(results(page)).toBeVisible();
  await expectLifted(page);

  await startOverlapWatch(page);
  // half → peek → half → full → half → peek → half → full
  const steps: ['reduce' | 'extend', 'lifted' | 'covered'][] = [
    ['reduce', 'lifted'],
    ['extend', 'lifted'],
    ['extend', 'covered'],
    ['reduce', 'lifted'],
    ['reduce', 'lifted'],
    ['extend', 'lifted'],
    ['extend', 'covered'],
  ];
  for (const [move, state] of steps) {
    await page.evaluate((label) => {
      (window as unknown as { __label: string }).__label = label;
    }, `${move} -> ${state}`);
    if (move === 'reduce') await reduce(page);
    else await extend(page);
    if (state === 'lifted') await expectLifted(page);
    else await expectCovered(page);
    expect(await watchSteady(page), `${move} -> ${state}`).toEqual([]);
  }
  // 操作の途中のフレームでも、見えたままシートに重なった瞬間が無い
  expect(await stopOverlapWatch(page)).toEqual([]);
});

test('switching from the hidden state over the list to a place sheet shows the button again', async ({
  page,
}) => {
  // mobile（390×664）の half は隠す
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  await listButton(page).click();
  await expect(results(page)).toBeVisible();
  await expectCovered(page);

  // 一覧の1件目を開くと詳細のシート（小さい表示）になり、今までどおり持ち上げる
  const card = results(page).getByRole('article').first();
  await card.getByRole('button').first().click();
  await expect(placeSheet(page)).toBeVisible();
  await expectLiftedOver(
    page,
    async () => (await placeSheet(page).boundingBox())!,
  );
  await expectAccessible(page);
});
