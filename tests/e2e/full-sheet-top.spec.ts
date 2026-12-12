import { readFileSync } from 'node:fs';
import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// スマホ幅の一覧のシート（full）の上端（2026-12-12）。
// full の上端は検索欄・ワンタップの列の下（122px、安全域込み）で、右上のボタン列より手前に重ねる。
// full の間は、シートに覆われる一覧ボタンと「このエリアを検索」を隠す。PC の幅は変えない。
// API は Cloudflare Worker にしか無いので、ここでは応答を差し替える。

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

const SIZES = [
  { width: 390, height: 844 },
  { width: 390, height: 664 },
  { width: 320, height: 740 },
  { width: 390, height: 600 },
];

const listButton = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/ });
const accountButton = (page: Page) =>
  page.getByRole('button', { name: 'アカウント', exact: true });
const infoButton = (page: Page) =>
  page.getByRole('button', { name: '使い方・情報', exact: true });
const results = (page: Page) => page.locator('#results');
const grip = (page: Page) =>
  results(page).getByRole('button', { name: 'シートを拡大または縮小' });
const closeResults = (page: Page) =>
  page.getByRole('button', { name: '結果一覧を閉じる' });
const title = (page: Page) => page.locator('#results-title');
const searchHere = (page: Page) =>
  page.getByRole('button', { name: 'このエリアを検索' });
const locateButton = (page: Page) => page.locator('[data-locate-button]');

/** 2つの箱が重なるか（接するだけは重ならない） */
function intersects(a: Box, b: Box) {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

async function boxOf(target: Locator): Promise<Box> {
  return (await target.boundingBox())!;
}

/** 要素の中心でいちばん上にあるのが、その要素自身かその子孫か。違えば、いちばん上の要素を返す */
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

async function expectAccessible(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

async function sheetHeight(page: Page) {
  return results(page).evaluate((el) => (el as HTMLElement).offsetHeight);
}

/** 一覧ボタンで half を開き、その高さを返す */
async function openHalf(page: Page) {
  await listButton(page).click();
  await expect(results(page)).toBeVisible();
  await expect(listButton(page)).toHaveAttribute('aria-pressed', 'true');
  // 開いた後の高さが落ち着くまで待つ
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

/** つまみを押して full にし、その高さを返す */
async function extendToFull(page: Page) {
  const before = await sheetHeight(page);
  await grip(page).click();
  await expect.poll(() => sheetHeight(page)).toBeGreaterThan(before);
  await expect(listButton(page)).toBeHidden();
  return sheetHeight(page);
}

/** つまみを下へ引いて一段小さくする */
async function reduce(page: Page) {
  const before = await sheetHeight(page);
  const box = await boxOf(grip(page));
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 80, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => sheetHeight(page)).toBeLessThan(before);
}

/** 起動して、一覧ボタンの件数が出るまで待つ */
async function start(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
}

/** 現在地ボタンが隠れている：描かない・フォーカスできない（locate-button-over-results.spec.ts と同じ判定） */
async function expectLocateCovered(page: Page) {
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

/** いまフォーカスがあるのが一覧ボタンか（body に落ちていないか） */
async function focusIsOnListButton(page: Page) {
  return page.evaluate(() => {
    const active = document.activeElement;
    return (
      active instanceof HTMLElement &&
      (active.getAttribute('aria-label') ?? '').startsWith('スポット一覧を開く')
    );
  });
}

test.describe('on phone widths', () => {
  // 画面の大きさは各テストで変えるので、スマホの設定の mobile（幅 390）で1回だけ確かめる
  test.skip(({ viewport }) => viewport?.width !== 390, 'スマホ幅だけの動き');

  for (const size of SIZES) {
    const name = `${size.width}×${size.height}`;

    test(`${name}: the full sheet starts below the search box and its grip, title and close button are pressable`, async ({
      page,
    }) => {
      await start(page, size);
      const halfHeight = await openHalf(page);
      const fullHeight = await extendToFull(page);

      // 完了条件1：上端が検索の入れ物と「使い方・情報」の下端より下
      const sheet = await boxOf(results(page));
      const search = await boxOf(
        page.locator('section[aria-label="スポット検索"]'),
      );
      const info = await boxOf(infoButton(page));
      expect(sheet.y).toBeGreaterThanOrEqual(search.y + search.height);
      expect(sheet.y).toBeGreaterThanOrEqual(info.y + info.height);
      // 完了条件2：full は half より高い
      expect(fullHeight).toBeGreaterThan(halfHeight);

      // 完了条件3：つまみ・×・見出しが押せる
      await expectOnTop(grip(page), 'つまみ');
      await expectOnTop(closeResults(page), '×');
      await expectOnTop(title(page), '見出し');

      // 完了条件6：一覧ボタンは隠れ、Tab でも移らない。アカウントと「使い方・情報」は見えて押せ、シートと重ならない
      await expect(listButton(page)).toBeHidden();
      await infoButton(page).focus();
      await page.keyboard.press('Tab');
      expect(await focusIsOnListButton(page)).toBe(false);
      for (const [button, what] of [
        [accountButton(page), 'アカウント'],
        [infoButton(page), '使い方・情報'],
      ] as const) {
        await expect(button).toBeVisible();
        await expectOnTop(button, what);
        expect(intersects(await boxOf(button), sheet)).toBe(false);
      }

      // 完了条件9：axe・横のはみ出し・現在地ボタンは隠れたまま
      await expectAccessible(page);
      await expectLocateCovered(page);

      // 完了条件7：つまみを下へ引いて half に戻すと、一覧ボタンが見えて押された状態
      await reduce(page);
      await expect(listButton(page)).toBeVisible();
      await expect(listButton(page)).toHaveAttribute('aria-pressed', 'true');
    });

    test(`${name}: closing the full sheet with × or Escape moves the focus back to the list button`, async ({
      page,
    }) => {
      await start(page, size);

      // 完了条件4：× で閉じる
      await openHalf(page);
      await extendToFull(page);
      await closeResults(page).click();
      await expect(results(page)).toHaveCount(0);
      await expect(listButton(page)).toBeVisible();
      await expect(listButton(page)).toBeFocused();

      // 完了条件5：見出しにフォーカスして Escape で閉じる
      await openHalf(page);
      await extendToFull(page);
      await title(page).focus();
      await page.keyboard.press('Escape');
      await expect(results(page)).toHaveCount(0);
      await expect(listButton(page)).toBeVisible();
      await expect(listButton(page)).toBeFocused();
    });

    test(`${name}: the close button of the expanded spot details is pressable`, async ({
      page,
    }) => {
      // 完了条件11：詳細の「詳細を見る」（コードは変えていない。確かめだけ）
      await page.setViewportSize(size);
      await page.goto(`/?spot=${data.spots[0]!.id}`);
      const place = page.locator(
        'section[aria-labelledby="selected-place-title"]',
      );
      await expect(place).toBeVisible();
      const notice = page.getByRole('button', { name: '通知を閉じる' });
      // 起動時の知らせは自分で消えることがある。押す前に消えたら、そのまま進む
      await notice.click({ timeout: 1000 }).catch(() => undefined);
      await page
        .getByRole('button', { name: '詳細を見る', exact: true })
        .click();
      await expect(
        place.getByRole('button', { name: '詳細を閉じる', exact: true }),
      ).toBeVisible();
      await expectOnTop(
        place.getByRole('button', { name: 'シートを拡大または縮小' }),
        '詳細のつまみ',
      );
      await expectOnTop(
        place.getByRole('button', { name: 'スポット詳細を閉じる' }),
        'スポット詳細を閉じる',
      );
    });
  }

  test('390×844: “search this area” is hidden while the list is full and shown again at half', async ({
    page,
  }) => {
    // 完了条件8
    await start(page, { width: 390, height: 844 });
    const withMap = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
    });
    test.skip(!withMap, 'WebGL が使えない');
    await expect(page.locator('[data-map-state="loaded"]')).toBeAttached();
    // 地図を動かして「このエリアを検索」を出す（シートの無い真ん中あたりを引く）
    const x = 195;
    const y = 400;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 80, y + 60, { steps: 8 });
    await page.mouse.up();
    await expect(searchHere(page)).toBeVisible();

    await openHalf(page);
    await expect(searchHere(page)).toBeVisible();
    await extendToFull(page);
    await expect(searchHere(page)).toBeHidden();
    // 描かないだけで、ボタンは残っている（アクセシビリティツリーには出ない）
    const kept = page.getByRole('button', {
      name: 'このエリアを検索',
      includeHidden: true,
    });
    await expect(kept).toHaveCount(1);
    expect(
      await kept.evaluate((el) => {
        (el as HTMLElement).focus();
        return document.activeElement === el;
      }),
    ).toBe(false);

    await reduce(page);
    await expect(searchHere(page)).toBeVisible();
  });

  test('390×600: the close button of the saved places sheet is pressable', async ({
    page,
  }) => {
    // 完了条件11：保存済みの場所のシート（コードは変えていない。確かめだけ）
    await start(page, { width: 390, height: 600 });
    await page.getByRole('button', { name: /^保存済みの場所/ }).click();
    const dialog = page.getByRole('dialog', { name: '保存済みの場所' });
    await expect(dialog).toBeVisible();
    await expectOnTop(
      dialog.getByRole('button', { name: '保存済みの場所を閉じる' }),
      '保存済みの場所を閉じる',
    );
  });
});

test('on PC widths the list panel and the list button stay as before', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'PC の幅だけの確認');
  // 完了条件10
  await start(page, { width: 1280, height: 800 });
  await listButton(page).click();
  await expect(results(page)).toBeVisible();
  expect((await boxOf(results(page))).y).toBe(84);
  await expect(listButton(page)).toBeVisible();
  await expect(listButton(page)).toHaveAttribute('aria-pressed', 'true');
  await expectOnTop(closeResults(page), '×');
  await expect(grip(page)).toBeHidden();
});
