import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

// 知らせの × の押せる範囲と、スマホ幅の「詳細を見る」で最後まで届くことを、
// 利用者の操作（ホイール・指のスワイプ・Tab・指でのタップ・Space）で確かめる（2026-12-08、テスト役）。
// 測る前に locator.click() の自動スクロールを使わない（はみ出しを切るシート自体が動いて、問題を隠すため）。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};
const NOW = new Date('2026-12-05T03:00:00Z');

const bar = (page: Page) => page.locator('[data-notice-bar]');
const closeNotice = (page: Page) =>
  page.getByRole('button', { name: '通知を閉じる' });
const placeSheet = (page: Page) =>
  page.locator('section[aria-labelledby="selected-place-title"]');
const sourceSummary = (page: Page) =>
  placeSheet(page).locator('summary', { hasText: '出典・確認日' });

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
  await page.clock.setFixedTime(NOW);
});

interface State {
  viewportHeight: number;
  sheetScrollTop: number;
  sheetBottom: number;
  details: { top: number; bottom: number; height: number };
  atEnd: boolean;
  summary: { top: number; bottom: number; x: number; y: number };
  summaryHit: boolean;
}

/** 詳細の入れ物と「出典・確認日」の今の位置（スクロールはさせない） */
async function state(page: Page): Promise<State> {
  return sourceSummary(page).evaluate((summary) => {
    const sheet = summary.closest('section')!;
    let details = summary.parentElement!;
    while (
      details !== sheet &&
      !['auto', 'scroll'].includes(getComputedStyle(details).overflowY)
    )
      details = details.parentElement!;
    const d = details.getBoundingClientRect();
    const s = summary.getBoundingClientRect();
    const x = s.x + s.width / 2;
    const y = s.y + s.height / 2;
    const hit = document.elementFromPoint(x, y);
    return {
      viewportHeight: innerHeight,
      sheetScrollTop: sheet.scrollTop,
      sheetBottom: sheet.getBoundingClientRect().bottom,
      details: { top: d.top, bottom: d.bottom, height: d.height },
      atEnd:
        details.scrollTop + details.clientHeight >= details.scrollHeight - 1,
      summary: { top: s.top, bottom: s.bottom, x, y },
      summaryHit: !!hit && (hit === summary || summary.contains(hit)),
    };
  });
}

function expectReachable(s: State, what: string) {
  expect(s.atEnd, `${what}：いちばん下まで送れた`).toBe(true);
  expect(s.sheetScrollTop, `${what}：シート自体は動かない`).toBe(0);
  expect(
    s.summary.bottom,
    `${what}：「出典・確認日」の下端 ${s.summary.bottom} が画面の中`,
  ).toBeLessThanOrEqual(s.viewportHeight + 0.5);
  expect(s.details.bottom, `${what}：入れ物がシートの中`).toBeLessThanOrEqual(
    s.sheetBottom + 0.5,
  );
  expect(s.summaryHit, `${what}：「出典・確認日」の中心で押せる`).toBe(true);
}

/** 起動時の現在地の知らせを閉じ、「詳細を見る」をキーで開く（クリックの自動スクロールを避ける） */
async function openExpanded(page: Page, id: string) {
  await page.goto(`/?spot=${id}`);
  await expect(page.locator('#selected-place-title')).toBeVisible();
  await expect(bar(page)).toHaveCount(1);
  await closeNotice(page).press('Enter');
  await expect(bar(page)).toHaveCount(0);
  await page.getByRole('button', { name: '詳細を見る', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(sourceSummary(page)).toBeAttached();
}

/** 入れ物の見えている部分の中央にポインタを置き、ホイールでいちばん下まで回す */
async function wheelToEnd(page: Page) {
  const s = await state(page);
  const box = (await placeSheet(page).boundingBox())!;
  const bottom = Math.min(s.details.bottom, s.viewportHeight);
  await page.mouse.move(box.x + box.width / 2, (s.details.top + bottom) / 2);
  await expect(async () => {
    await page.mouse.wheel(0, 600);
    expect((await state(page)).atEnd).toBe(true);
  }).toPass({ timeout: 10000 });
}

/** 指で入れ物を下から上へスワイプする（CDP のタッチ入力） */
async function swipeToEnd(page: Page) {
  const client = await page.context().newCDPSession(page);
  const s = await state(page);
  const box = (await placeSheet(page).boundingBox())!;
  const x = box.x + box.width / 2;
  const from = Math.min(s.details.bottom, s.viewportHeight) - 4;
  const to = s.details.top + 4;
  await expect(async () => {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y: from }],
    });
    for (let i = 1; i <= 8; i++)
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y: from + ((to - from) * i) / 8 }],
      });
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    expect((await state(page)).atEnd).toBe(true);
  }).toPass({ timeout: 10000 });
}

const PHONES = [
  { width: 390, height: 664 },
  { width: 320, height: 568 },
  { width: 664, height: 390 },
];

test.describe('every published spot on phone widths', () => {
  for (const size of PHONES)
    test.describe(`${size.width}×${size.height}`, () => {
      test.use({ viewport: size });

      test('the wheel reaches 出典・確認日 in every spot', async ({
        page,
      }, testInfo) => {
        test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
        test.setTimeout(180_000);
        for (const spot of data.spots) {
          await openExpanded(page, spot.id);
          await wheelToEnd(page);
          expectReachable(
            await state(page),
            `${size.width}×${size.height}・${spot.id}`,
          );
        }
      });
    });
});

for (const size of [
  { width: 390, height: 664 },
  { width: 320, height: 568 },
])
  test.describe(`${size.width}×${size.height} by finger and keyboard`, () => {
    test.use({ viewport: size });

    test('a finger swipe inside the details reaches the end', async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
      await openExpanded(page, 'noritake-garden');
      await swipeToEnd(page);
      expectReachable(await state(page), 'スワイプ');
    });

    test('Tab moves into 出典・確認日 without scrolling the sheet itself', async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
      await openExpanded(page, 'noritake-garden');
      // 「詳細を見る」は押した後「詳細を閉じる」になり、フォーカスが残る
      await expect(
        page.getByRole('button', { name: '詳細を閉じる', exact: true }),
      ).toBeFocused();
      await expect(async () => {
        await page.keyboard.press('Tab');
        await expect(sourceSummary(page)).toBeFocused({ timeout: 100 });
      }).toPass({ timeout: 15000 });
      const s = await state(page);
      expect(s.sheetScrollTop).toBe(0);
      expect(s.summary.bottom).toBeLessThanOrEqual(s.viewportHeight + 0.5);
      expect(s.summary.top).toBeGreaterThanOrEqual(s.details.top - 0.5);
      expect(s.summaryHit).toBe(true);
    });

    test('closing and opening the details again starts from the top', async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
      await openExpanded(page, 'noritake-garden');
      await wheelToEnd(page);
      const toggle = page.getByRole('button', {
        name: '詳細を閉じる',
        exact: true,
      });
      await toggle.focus();
      await page.keyboard.press('Enter');
      await expect(sourceSummary(page)).toHaveCount(0);
      expect(await placeSheet(page).evaluate((e) => e.scrollTop)).toBe(0);
      await page.keyboard.press('Enter');
      await expect(sourceSummary(page)).toBeAttached();
      const scrollTop = await sourceSummary(page).evaluate((summary) => {
        let e = summary.parentElement!;
        while (!['auto', 'scroll'].includes(getComputedStyle(e).overflowY))
          e = e.parentElement!;
        return e.scrollTop;
      });
      expect(scrollTop).toBe(0);
      expect(await placeSheet(page).evaluate((e) => e.scrollTop)).toBe(0);
      // 見出しが見えている
      const title = (await page
        .locator('#selected-place-title')
        .boundingBox())!;
      expect(title.y).toBeGreaterThanOrEqual(0);
    });
  });

test.describe('the close button of a notice by finger and keyboard', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      for (const name of ['share', 'clipboard'])
        Object.defineProperty(navigator, name, {
          value: undefined,
          configurable: true,
        });
    });
  });

  async function showStayingNotice(page: Page) {
    await page.goto('/?spot=noritake-garden');
    await expect(page.locator('#selected-place-title')).toBeVisible();
    await expect(bar(page)).toHaveCount(1);
    await closeNotice(page).press('Enter');
    await expect(bar(page)).toHaveCount(0);
    await page.getByRole('button', { name: '共有', exact: true }).click();
    await expect(bar(page)).toContainText('リンクをコピーできませんでした');
  }

  test('a tap on the corner of the 44px square closes the notice', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name === 'desktop', '指で押すのはスマホ幅');
    await showStayingNotice(page);
    // 置き場所が落ち着くまで待ってから、右下の隅（円の外）を指で押す
    await expect(async () => {
      const a = (await closeNotice(page).boundingBox())!;
      const b = (await closeNotice(page).boundingBox())!;
      expect(a).toEqual(b);
    }).toPass();
    const box = (await closeNotice(page).boundingBox())!;
    await page.touchscreen.tap(box.x + box.width - 2, box.y + box.height - 2);
    await expect(bar(page)).toHaveCount(0);
  });

  test('Space on the focused close button closes the notice', async ({
    page,
  }) => {
    await showStayingNotice(page);
    await closeNotice(page).focus();
    await page.keyboard.press(' ');
    await expect(bar(page)).toHaveCount(0);
    await expect(page.locator('body')).not.toBeFocused();
  });

  test('hover darkens the circle and keeps it 22px', async ({ page }) => {
    await showStayingNotice(page);
    const close = closeNotice(page);
    const before = await close.evaluate(
      (e) => getComputedStyle(e).backgroundImage,
    );
    expect(before).toContain('rgba(255, 255, 255, 0.16) 11px');
    const box = (await close.boundingBox())!;
    await page.mouse.move(box.x + 2, box.y + 2);
    await expect
      .poll(() => close.evaluate((e) => getComputedStyle(e).backgroundImage))
      .toContain('rgba(255, 255, 255, 0.28) 11px');
    await expect(close).toHaveText('×');
  });
});
