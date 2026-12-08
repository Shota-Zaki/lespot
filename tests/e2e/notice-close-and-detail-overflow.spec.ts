import { readFileSync } from 'node:fs';
import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 知らせの「通知を閉じる」の押せる範囲（44×44px）と、スマホ幅の「詳細を見る」で
// 中身の最後（出典・確認日）まで届くこと（2026-12-08）。
// 中身の最後まで送るときは、詳細のスクロールの入れ物の scrollTop を最大にする。
// scrollIntoView や locator.click() の自動スクロールは、overflow: hidden のシート自体まで
// 動かして問題を隠すので、測る前には使わない。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};
/** 35字。「通知を閉じる」を押すまで残る */
const COPY_FAILED =
  'リンクをコピーできませんでした。アドレスバーのURLを共有してください';
/** 起動時の現在地の確認が断られたときの知らせ（8秒で自分で消える） */
const DENIED =
  '位置情報が許可されていません。ブラウザの設定で許可すると、現在地から探せます。';
/** 1行に収まる短い知らせ（8秒で自分で消えるので、時計を止めて出す） */
const COPIED = 'リンクをコピーしました';
const NOW = new Date('2026-12-05T03:00:00Z');

type Box = { x: number; y: number; width: number; height: number };
type Size = { width: number; height: number };

const bar = (page: Page) => page.locator('[data-notice-bar]');
const closeNotice = (page: Page) =>
  page.getByRole('button', { name: '通知を閉じる' });
const heading = (page: Page, name: string | RegExp) =>
  page.getByRole('heading', { name, level: 2 });
const placeSheet = (page: Page) =>
  page.locator('section[aria-labelledby="selected-place-title"]');
const sourceSummary = (page: Page) =>
  placeSheet(page).locator('summary', { hasText: '出典・確認日' });
const coordinates = (page: Page) =>
  placeSheet(page).locator('details p', { hasText: '座標：' });
const locateButton = (page: Page) => page.getByTitle('現在地に戻る');

const SPOTS = [
  { id: 'osm-bench-6344772940', name: /伏見・丸の内周辺のベンチ（07）/ },
  { id: 'noritake-garden', name: /ノリタケの森/ },
] as const;

/** スマホの5つ。320×740 は narrow、ほかは mobile のプロジェクトで動かす */
const PHONE_SIZES: Size[] = [
  { width: 390, height: 664 },
  { width: 320, height: 740 },
  { width: 320, height: 568 },
  { width: 375, height: 812 },
  { width: 412, height: 915 },
];
const projectFor = (size: Size) =>
  size.width === 320 && size.height === 740 ? 'narrow' : 'mobile';
const label = (size: Size) => `${size.width}×${size.height}`;

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
});

async function expectAccessible(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

/** 共有シートもクリップボードも無いブラウザにする（「共有」で、残る知らせが出る） */
async function withoutClipboard(page: Page) {
  await page.addInitScript(() => {
    for (const name of ['share', 'clipboard'])
      Object.defineProperty(navigator, name, {
        value: undefined,
        configurable: true,
      });
  });
}

/** 共有シートは無く、クリップボードへの書き込みは成功するブラウザにする（短い知らせが出る） */
async function withFakeClipboard(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      value: undefined,
      configurable: true,
    });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.resolve() },
      configurable: true,
    });
  });
}

/** スポットの詳細（小さい表示）を開き、「共有」で知らせを出す */
async function openPlaceWithNotice(
  page: Page,
  id: string,
  name: RegExp,
  text: string,
) {
  await page.goto(`/?spot=${id}`);
  await expect(heading(page, name)).toBeVisible();
  await page.getByRole('button', { name: '共有', exact: true }).click();
  await expect(bar(page)).toContainText(text);
}

/** 点 (x, y) で、いちばん上の要素が target（またはその子）か */
async function hits(target: Locator, x: number, y: number) {
  return target.evaluate(
    (element, [px, py]) => {
      const hit = document.elementFromPoint(px!, py!);
      return !!hit && (hit === element || element.contains(hit));
    },
    [x, y],
  );
}

const center = (box: Box) => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});

function expectBoxNear(actual: Box, expected: Box, what: string) {
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    expect(
      Math.abs(actual[key] - expected[key]),
      `${what} の ${key}：${JSON.stringify(actual)} が ${JSON.stringify(expected)} と ±1px`,
    ).toBeLessThanOrEqual(1);
  }
}

/**
 * 完了条件1〜3：× の押せる箱が 44×44 以上で、四隅から 2px 内側と中心で押せ、知らせの箱からはみ出さない。
 * 知らせは、現在地ボタンの持ち上げや地図の部品が後から出ると置き場所が変わる。
 * 測っている間に動いたときは、置き場所が落ち着くまで測り直す
 */
async function expectCloseHitArea(page: Page, what: string) {
  await expect(() => checkCloseHitArea(page, what)).toPass({ timeout: 5000 });
}

async function checkCloseHitArea(page: Page, what: string) {
  const button = closeNotice(page);
  const box = (await button.boundingBox())!;
  const notice = (await bar(page).boundingBox())!;
  expect(box.width, `${what}：× の幅`).toBeGreaterThanOrEqual(44);
  expect(box.height, `${what}：× の高さ`).toBeGreaterThanOrEqual(44);
  const points = [
    { x: box.x + 2, y: box.y + 2 },
    { x: box.x + box.width - 2, y: box.y + 2 },
    { x: box.x + 2, y: box.y + box.height - 2 },
    { x: box.x + box.width - 2, y: box.y + box.height - 2 },
    center(box),
  ];
  for (const point of points) {
    expect(
      await hits(button, point.x, point.y),
      `${what}：${JSON.stringify(point)} で × が押せること（× ${JSON.stringify(box)}）`,
    ).toBe(true);
  }
  expect(box.x, `${what}：× の左端が知らせの中`).toBeGreaterThanOrEqual(
    notice.x - 0.5,
  );
  expect(
    box.x + box.width,
    `${what}：× の右端が知らせの中`,
  ).toBeLessThanOrEqual(notice.x + notice.width + 0.5);
  expect(
    notice.y - box.y,
    `${what}：× の上のはみ出しが 1px 以内`,
  ).toBeLessThanOrEqual(1.5);
  expect(
    box.y + box.height - (notice.y + notice.height),
    `${what}：× の下のはみ出しが 1px 以内`,
  ).toBeLessThanOrEqual(1.5);
}

/** 詳細のスクロールの入れ物（「出典・確認日」のいちばん近い、縦にスクロールできる祖先） */
async function scrollDetailsToEnd(page: Page) {
  return sourceSummary(page).evaluate((summary) => {
    let element = summary.parentElement;
    while (element) {
      const overflowY = getComputedStyle(element).overflowY;
      if (overflowY === 'auto' || overflowY === 'scroll') break;
      element = element.parentElement;
    }
    if (!element) return false;
    element.scrollTop = element.scrollHeight;
    return element.scrollTop + element.clientHeight >= element.scrollHeight - 1;
  });
}

async function detailsBox(page: Page): Promise<Box> {
  return sourceSummary(page).evaluate((summary) => {
    let element = summary.parentElement;
    while (element) {
      const overflowY = getComputedStyle(element).overflowY;
      if (overflowY === 'auto' || overflowY === 'scroll') break;
      element = element.parentElement;
    }
    const rect = element!.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  });
}

/**
 * 起動時に出る現在地の知らせを閉じる。背の低い画面では既定の位置の知らせが
 * 「詳細を閉じる」に重なる（design.md の Notices の既知の制限）ので、シートだけを確かめるために先に閉じる
 */
async function dismissLocationNotice(page: Page) {
  await expect(bar(page)).toContainText(DENIED);
  // 知らせは置き場所が後から変わることがあるので、座標で押さずにキーで閉じる
  await closeNotice(page).press('Enter');
  await expect(bar(page)).toHaveCount(0);
}

async function openExpanded(page: Page) {
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click();
  await expect(sourceSummary(page)).toBeAttached();
}

/** 詳細の中身をいちばん下まで送る（入れ物の中だけ。シートは動かさない） */
async function toEnd(page: Page) {
  await expect.poll(() => scrollDetailsToEnd(page)).toBe(true);
}

/** 完了条件6・8・9：いちばん下まで送った後、「出典・確認日」が画面とシートの中で押せる */
async function expectSourceReachable(page: Page, what: string) {
  const viewport = page.viewportSize()!;
  await toEnd(page);
  const sheet = (await placeSheet(page).boundingBox())!;
  const sheetBottom = sheet.y + sheet.height;
  const summary = (await sourceSummary(page).boundingBox())!;
  const summaryBottom = summary.y + summary.height;
  expect(
    summaryBottom,
    `${what}：「出典・確認日」${JSON.stringify(summary)} の下端が画面の中`,
  ).toBeLessThanOrEqual(viewport.height + 0.5);
  expect(
    summaryBottom,
    `${what}：「出典・確認日」の下端がシート ${JSON.stringify(sheet)} の中`,
  ).toBeLessThanOrEqual(sheetBottom + 0.5);
  const middle = center(summary);
  expect(
    await hits(sourceSummary(page), middle.x, middle.y),
    `${what}：「出典・確認日」の中心で押せること`,
  ).toBe(true);
  expect(
    await placeSheet(page).evaluate((element) => element.scrollTop),
    `${what}：シート自体はスクロールしない`,
  ).toBe(0);
  const details = await detailsBox(page);
  expect(
    details.y + details.height,
    `${what}：詳細の入れ物 ${JSON.stringify(details)} の下端がシートの中`,
  ).toBeLessThanOrEqual(sheetBottom + 0.5);
  for (const name of ['詳細を閉じる', 'スポット詳細を閉じる']) {
    const button = placeSheet(page).getByRole('button', {
      name,
      exact: true,
    });
    const box = (await button.boundingBox())!;
    const point = center(box);
    expect(
      await hits(button, point.x, point.y),
      `${what}：「${name}」が押せること`,
    ).toBe(true);
  }
  return summary;
}

/** 完了条件7：「出典・確認日」を開き、もう一度いちばん下まで送ると、座標の行が画面の中 */
async function expectSourceBodyReachable(
  page: Page,
  summary: Box,
  what: string,
) {
  const viewport = page.viewportSize()!;
  const middle = center(summary);
  // 自動スクロールを避けるため、確かめた座標を押す
  await page.mouse.click(middle.x, middle.y);
  await expect(coordinates(page)).toBeVisible();
  await toEnd(page);
  const line = (await coordinates(page).boundingBox())!;
  expect(
    line.y + line.height,
    `${what}：座標の行 ${JSON.stringify(line)} が画面の中`,
  ).toBeLessThanOrEqual(viewport.height + 0.5);
  expect(
    await placeSheet(page).evaluate((element) => element.scrollTop),
    `${what}：シート自体はスクロールしない`,
  ).toBe(0);
}

test.describe('the close button of a notice', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(NOW);
  });

  test('has a 44px square hit area and keeps the notice where it was', async ({
    page,
  }, testInfo) => {
    await withoutClipboard(page);
    await openPlaceWithNotice(
      page,
      'noritake-garden',
      /ノリタケの森/,
      COPY_FAILED,
    );
    const project = testInfo.project.name;
    // 完了条件4：知らせの箱は直す前と同じ
    const expected: Record<string, { peek: Box; none: Box | null }> = {
      desktop: { peek: { x: 496, y: 567, width: 288, height: 55 }, none: null },
      mobile: {
        peek: { x: 12, y: 235, width: 322, height: 55 },
        none: { x: 12, y: 463, width: 322, height: 55 },
      },
      narrow: {
        peek: { x: 12, y: 265, width: 252, height: 73 },
        none: { x: 12, y: 521, width: 252, height: 73 },
      },
    };
    const want = expected[project]!;
    await expect
      .poll(async () => {
        const box = (await bar(page).boundingBox())!;
        return Math.abs(box.y - want.peek.y);
      })
      .toBeLessThanOrEqual(1);
    expectBoxNear(
      (await bar(page).boundingBox())!,
      want.peek,
      '詳細の小さい表示の知らせ',
    );
    await expectCloseHitArea(page, `${project}・詳細の小さい表示`);
    // 完了条件13：知らせを出した状態で axe の違反が 0 件
    await expectAccessible(page);

    if (want.none) {
      await page.getByRole('button', { name: 'スポット詳細を閉じる' }).click();
      await expect(placeSheet(page)).toHaveCount(0);
      const none = want.none;
      await expect
        .poll(async () => {
          const box = (await bar(page).boundingBox())!;
          return Math.abs(box.y - none.y);
        })
        .toBeLessThanOrEqual(1);
      expectBoxNear(
        (await bar(page).boundingBox())!,
        none,
        'シートなしの知らせ',
      );
      await expectCloseHitArea(page, `${project}・シートなし`);
    }

    // 仕様 S1：円の外側だが 44×44 の箱の中（左上から 2px 内側）を押すと、知らせが消える
    const box = (await closeNotice(page).boundingBox())!;
    await page.mouse.click(box.x + 2, box.y + 2);
    await expect(bar(page)).toHaveCount(0);
  });

  test('has a 44px square hit area on a one-line notice', async ({
    page,
  }, testInfo) => {
    // 8秒で消える知らせなので、時計を止める
    await page.clock.install({ time: NOW });
    await withFakeClipboard(page);
    await openPlaceWithNotice(page, 'noritake-garden', /ノリタケの森/, COPIED);
    const notice = (await bar(page).boundingBox())!;
    // 1行（上下の余白 10px＋1行）
    expect(notice.height).toBeLessThan(50);
    await expectCloseHitArea(page, `${testInfo.project.name}・1行の知らせ`);
  });

  for (const size of [
    { width: 320, height: 568 },
    { width: 375, height: 812 },
    { width: 412, height: 915 },
  ]) {
    test.describe(label(size), () => {
      test.use({ viewport: size });

      test('has a 44px square hit area', async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
        await withoutClipboard(page);
        await openPlaceWithNotice(
          page,
          'noritake-garden',
          /ノリタケの森/,
          COPY_FAILED,
        );
        await expectCloseHitArea(page, `${label(size)}・詳細の小さい表示`);
        await page
          .getByRole('button', { name: 'スポット詳細を閉じる' })
          .click();
        await expect(placeSheet(page)).toHaveCount(0);
        await expectCloseHitArea(page, `${label(size)}・シートなし`);
      });
    });
  }
});

test.describe('place details on phone widths', () => {
  test.beforeEach(async ({ page }) => {
    // スポットの確認期限（validUntil）が実行日で変わらないよう、日付を固定する
    await page.clock.setFixedTime(NOW);
  });

  for (const size of PHONE_SIZES) {
    test.describe(label(size), () => {
      test.use({ viewport: size });

      for (const spot of SPOTS) {
        test(`${spot.id}: the end of the details (出典・確認日) can be reached by scrolling inside the sheet`, async ({
          page,
        }, testInfo) => {
          test.skip(
            testInfo.project.name !== projectFor(size),
            `${projectFor(size)} だけで確かめる`,
          );
          const what = `${label(size)}・${spot.id}`;
          await page.goto(`/?spot=${spot.id}`);
          await expect(heading(page, spot.name)).toBeVisible();
          await dismissLocationNotice(page);
          await openExpanded(page);
          const summary = await expectSourceReachable(page, what);
          // 完了条件13：いちばん下まで送った状態で axe の違反が 0 件（ネイティブの大きさだけ）
          if (size.width === 390 || (size.width === 320 && size.height === 740))
            await expectAccessible(page);
          await expectSourceBodyReachable(page, summary, what);
        });
      }
    });
  }

  for (const size of [
    { width: 390, height: 664 },
    { width: 320, height: 740 },
  ]) {
    test.describe(`${label(size)} with a notice`, () => {
      test.use({ viewport: size });

      test('the end of the details is not under the notice', async ({
        page,
      }, testInfo) => {
        test.skip(
          testInfo.project.name !== projectFor(size),
          `${projectFor(size)} だけで確かめる`,
        );
        await withoutClipboard(page);
        await openPlaceWithNotice(
          page,
          'noritake-garden',
          /ノリタケの森/,
          COPY_FAILED,
        );
        await openExpanded(page);
        const summary = await expectSourceReachable(page, label(size));
        const notice = (await bar(page).boundingBox())!;
        const middle = center(summary);
        const under =
          middle.x >= notice.x &&
          middle.x <= notice.x + notice.width &&
          middle.y >= notice.y &&
          middle.y <= notice.y + notice.height;
        expect(
          under,
          `「出典・確認日」の中心 ${JSON.stringify(middle)} が知らせ ${JSON.stringify(notice)} の下にない`,
        ).toBe(false);
      });
    });
  }

  test('the peek sheet and the lifted locate button stay where they were', async ({
    page,
  }, testInfo) => {
    const project = testInfo.project.name;
    test.skip(project === 'desktop', 'スマホ幅だけの確認');
    const expected =
      project === 'mobile'
        ? { sheet: 378, locate: 298 }
        : { sheet: 426, locate: 346 };
    await page.goto('/?spot=noritake-garden');
    await expect(heading(page, /ノリタケの森/)).toBeVisible();
    await expect
      .poll(async () =>
        Math.abs((await locateButton(page).boundingBox())!.y - expected.locate),
      )
      .toBeLessThanOrEqual(1);
    const sheet = (await placeSheet(page).boundingBox())!;
    expect(Math.abs(sheet.y - expected.sheet)).toBeLessThanOrEqual(1);
    const locate = (await locateButton(page).boundingBox())!;
    expect(Math.abs(locate.y - expected.locate)).toBeLessThanOrEqual(1);
  });
});

test('on PC widths the expanded place sheet keeps its size', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'PC の幅だけの確認');
  await page.clock.setFixedTime(NOW);
  await page.goto('/?spot=osm-bench-6344772940');
  await expect(heading(page, SPOTS[0].name)).toBeVisible();
  await openExpanded(page);
  await expect
    .poll(async () => Math.abs((await placeSheet(page).boundingBox())!.y - 95))
    .toBeLessThanOrEqual(1);
  expectBoxNear(
    (await placeSheet(page).boundingBox())!,
    { x: 16, y: 95, width: 412, height: 602 },
    'シート',
  );
  expectBoxNear(
    await detailsBox(page),
    { x: 16, y: 350, width: 412, height: 346 },
    '詳細の入れ物',
  );
});
