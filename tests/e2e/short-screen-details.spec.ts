import { readFileSync } from 'node:fs';
import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 背の低い画面（スマホ横向き・ズーム 200%・文字 200%・PC の作りの横向き）と利用者の投稿の詳細で、
// 見出し・閉じるボタンと詳細の最後（出典・確認日／投稿の最後の段落）に届くこと（2026-12-08）。
// 測る前に scrollIntoView や locator.click() の自動スクロールを使わない
// （はみ出しを切るシート自体が動いて、問題を隠すため。PR #34 の spec と同じ作法）。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};
const NOW = new Date('2026-12-05T03:00:00Z');
const SPOTS = ['noritake-garden', 'osm-bench-6344772940'] as const;

type Box = { x: number; y: number; width: number; height: number };
type Size = { width: number; height: number };

const bar = (page: Page) => page.locator('[data-notice-bar]');
const closeNotice = (page: Page) =>
  page.getByRole('button', { name: '通知を閉じる' });
const placeSheet = (page: Page) =>
  page.locator('section[aria-labelledby="selected-place-title"]');
const submissionSheet = (page: Page) =>
  page.locator('section[aria-labelledby="selected-submission-title"]');
const sourceSummary = (page: Page) =>
  placeSheet(page).locator('summary', { hasText: '出典・確認日' });
const label = (size: Size, font?: number) =>
  `${size.width}×${size.height}${font ? `・文字 ${font}px` : ''}`;

/** 架空の投稿（長いメモ）。本番データには入れない */
const LONG_POST = {
  id: '44444444-4444-4444-8444-444444444444',
  name: '架空テスト用の長いメモの投稿',
  category: 'rest',
  lat: 35.1702,
  lon: 136.9092,
  cost: 'unknown',
  note: [
    '検証専用の長いメモです。屋根があり、雨の日でも座れます。',
    '近くに自販機とトイレがあります。夜は照明が少ないので注意してください。',
    '週末は混み合います。ベンチは三つあり、そのうち一つは背もたれがありません。',
    '入口は北側の階段の横です。車いすで通れる道は東側にあります。',
    '冬は日当たりが良く、夏は木陰になります。ゴミ箱は無いので持ち帰ってください。',
  ].join('\n'),
  authorName: 'テスト花子',
  publishedBy: 'admin',
};
const POST_END = '内容が間違っているときは、ログインすると報告できます。';

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
  await page.route('**/api/auth/get-session', (r) => r.fulfill({ json: null }));
  // スポットの確認期限（validUntil）が実行日で変わらないよう、日付を固定する
  await page.clock.setFixedTime(NOW);
});

/** ブラウザの文字サイズ設定を変える（standard 32 は既定 16px の 200%） */
async function setFontSize(page: Page, size: number) {
  const client = await page.context().newCDPSession(page);
  await client.send('Page.setFontSizes', { fontSizes: { standard: size } });
}

async function expectAccessible(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

/** 起動時に出る現在地の知らせをキーで閉じる（置き場所が後から変わるので座標で押さない） */
async function dismissLocationNotice(page: Page) {
  await expect(bar(page)).toHaveCount(1);
  await closeNotice(page).press('Enter');
  await expect(bar(page)).toHaveCount(0);
}

/** スポットを小さい表示で開き、起動時の知らせを閉じる */
async function openPeek(page: Page, id: string) {
  await page.goto(`/?spot=${id}`);
  await expect(page.locator('#selected-place-title')).toBeAttached();
  await dismissLocationNotice(page);
}

/** 「詳細を見る」をキーで開く */
async function expandDetails(page: Page) {
  await page.getByRole('button', { name: '詳細を見る', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(sourceSummary(page)).toBeAttached();
}

/** スポットを開き、「詳細を見る」をキーで開く */
async function openExpanded(page: Page, id: string) {
  await openPeek(page, id);
  await expandDetails(page);
}

interface Placement {
  box: Box;
  viewportHeight: number;
  sheet: Box;
  hit: boolean;
}

/** 要素・画面・シートの今の位置（スクロールはさせない） */
async function placement(target: Locator): Promise<Placement> {
  return target.evaluate((element) => {
    const sheet = element.closest('section')!;
    const r = element.getBoundingClientRect();
    const s = sheet.getBoundingClientRect();
    const hit = document.elementFromPoint(
      r.x + r.width / 2,
      r.y + r.height / 2,
    );
    return {
      box: { x: r.x, y: r.y, width: r.width, height: r.height },
      viewportHeight: innerHeight,
      sheet: { x: s.x, y: s.y, width: s.width, height: s.height },
      hit: !!hit && (hit === element || element.contains(hit)),
    };
  });
}

/** 箱が画面の中にある（上端 ≥ 0、下端 ≤ 画面の高さ） */
function expectOnScreen(p: Placement, what: string) {
  expect(
    p.box.y,
    `${what} の上端 ${JSON.stringify(p.box)}`,
  ).toBeGreaterThanOrEqual(-0.5);
  expect(
    p.box.y + p.box.height,
    `${what} の下端 ${JSON.stringify(p.box)} が画面（高さ ${p.viewportHeight}）の中`,
  ).toBeLessThanOrEqual(p.viewportHeight + 0.5);
}

/** 画面の中にあり、中心で押せる */
async function expectPressable(target: Locator, what: string) {
  const p = await placement(target);
  expectOnScreen(p, what);
  expect(p.hit, `${what} の中心で押せる`).toBe(true);
}

/**
 * 「届く」：target からシートまでの、実際にスクロールできる入れ物（内側から順に）を
 * いちばん下まで送った後、target が画面とシートの中にあり、中心で押せる
 */
async function expectReachable(target: Locator, what: string) {
  await expect
    .poll(() =>
      target.evaluate((element) => {
        const sheet = element.closest('section')!;
        let atEnd = true;
        for (
          let e: HTMLElement | null = element.parentElement;
          e;
          e = e === sheet ? null : e.parentElement
        ) {
          if (!['auto', 'scroll'].includes(getComputedStyle(e).overflowY))
            continue;
          e.scrollTop = e.scrollHeight;
          atEnd &&= e.scrollTop + e.clientHeight >= e.scrollHeight - 1;
        }
        return atEnd;
      }),
    )
    .toBe(true);
  const p = await placement(target);
  expectOnScreen(p, what);
  expect(p.box.y, `${what} の上端がシートの中`).toBeGreaterThanOrEqual(
    p.sheet.y - 0.5,
  );
  expect(
    p.box.y + p.box.height,
    `${what} の下端がシート ${JSON.stringify(p.sheet)} の中`,
  ).toBeLessThanOrEqual(p.sheet.y + p.sheet.height + 0.5);
  expect(p.hit, `${what} の中心で押せる`).toBe(true);
}

const titleOf = (page: Page) => page.locator('#selected-place-title');
const closeSheet = (page: Page) =>
  placeSheet(page).getByRole('button', {
    name: 'スポット詳細を閉じる',
    exact: true,
  });
const toggle = (page: Page) =>
  placeSheet(page).getByRole('button', { name: '詳細を閉じる', exact: true });

/** 開いた直後に、見出し・「スポット詳細を閉じる」・「詳細を閉じる」が画面の中で押せる */
async function expectHeaderPressable(page: Page, what: string) {
  await expectPressable(titleOf(page), `${what}：見出し`);
  await expectPressable(closeSheet(page), `${what}：スポット詳細を閉じる`);
  await expectPressable(toggle(page), `${what}：詳細を閉じる`);
}

const sheetScrollTop = (page: Page) =>
  placeSheet(page).evaluate((e) => e.scrollTop);

// ---- 完了条件1：利用者の投稿の詳細 ----

async function hasWebGl(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
}

/** 名前が1行に収まる短い架空の投稿（見出しの1行目が検索欄に隠れないかを確かめる） */
const SHORT_POST = {
  ...LONG_POST,
  id: '55555555-5555-4555-8555-555555555555',
  name: '架空ベンチ',
  note: '検証専用の短いメモ。',
};

async function openLongPost(page: Page, post: typeof LONG_POST = LONG_POST) {
  await page.unroute('**/api/submissions');
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [post] } }),
  );
  await page.goto('/');
  test.skip(
    !(await hasWebGl(page)),
    'この Chromium では WebGL が使えず、投稿のピンが出ないため',
  );
  await dismissLocationNotice(page);
  const pin = page.getByRole('button', {
    name: `${post.name}（利用者の投稿）を選択`,
  });
  await expect(pin).toBeAttached();
  // ほかのピンの名前が重なっていても開けるよう、キーボードで選ぶ
  await pin.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#selected-submission-title')).toHaveText(
    post.name,
  );
  await expect(submissionSheet(page).getByText(POST_END)).toBeAttached();
}

/**
 * 投稿の × の円の内側の9点（四隅から 6px 内側・各辺の中央から 4px 内側・中心）で、× 自身が当たる。
 * × は直径 36px の円なので、箱の四隅から 4px 内側は円の外（シートの見出しに当たる）。6px 内側は円の中
 */
async function expectWholeClosePressable(page: Page, what: string) {
  const close = submissionSheet(page).getByRole('button', {
    name: '投稿の詳細を閉じる',
  });
  const result = await close.evaluate((button) => {
    const r = button.getBoundingClientRect();
    const xs = [r.left + 6, r.left + r.width / 2, r.right - 6];
    const ys = [r.top + 6, r.top + r.height / 2, r.bottom - 6];
    const points: [number, number][] = [];
    for (const x of xs) for (const y of ys) points.push([x, y]);
    points.push(
      [r.left + 4, r.top + r.height / 2],
      [r.right - 4, r.top + r.height / 2],
      [r.left + r.width / 2, r.top + 4],
      [r.left + r.width / 2, r.bottom - 4],
    );
    const misses = points.flatMap(([x, y]) => {
      const hit = document.elementFromPoint(x, y);
      if (hit && (hit === button || button.contains(hit))) return [];
      const named = hit?.closest('[aria-label]');
      return [
        `(${x}, ${y}) → ${hit?.tagName ?? 'null'} ${named?.getAttribute('aria-label') ?? ''}`,
      ];
    });
    return {
      box: { x: r.x, y: r.y, width: r.width, height: r.height },
      misses,
    };
  });
  expect(
    result.misses,
    `${what}：投稿の × ${JSON.stringify(result.box)} の円の内側がほかの要素に隠れていない`,
  ).toEqual([]);
}

for (const [size, project] of [
  [{ width: 320, height: 568 }, 'mobile'],
  [{ width: 390, height: 664 }, 'mobile'],
  [{ width: 320, height: 740 }, 'narrow'],
] as const) {
  test.describe(`user post details at ${label(size)}`, () => {
    test.use({ viewport: size });

    test('the heading, the close button and the last paragraph can be reached', async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== project, `${project} だけで確かめる`);
      await openLongPost(page);
      const what = label(size);
      await expectPressable(
        page.locator('#selected-submission-title'),
        `${what}：投稿の見出し`,
      );
      await expectWholeClosePressable(page, what);
      await expectPressable(
        submissionSheet(page).getByRole('button', {
          name: '投稿の詳細を閉じる',
        }),
        `${what}：投稿の詳細を閉じる`,
      );
      await expectReachable(
        submissionSheet(page).getByText(POST_END),
        `${what}：投稿の最後の段落`,
      );
      // シート全体がスクロールし、見出しと × は上に留まる（中身だけをスクロールにすると、
      // ログインしていないときはキーボードで送れないため。計画からの変更点）
      await expectPressable(
        page.locator('#selected-submission-title'),
        `${what}：最後まで送った後の投稿の見出し`,
      );
      await expectPressable(
        submissionSheet(page).getByRole('button', {
          name: '投稿の詳細を閉じる',
        }),
        `${what}：最後まで送った後の投稿の詳細を閉じる`,
      );
      await expectAccessible(page);
    });
  });
}

for (const size of [
  { width: 740, height: 360 },
  { width: 195, height: 332 },
]) {
  test.describe(`user post details at ${label(size)}`, () => {
    test.use({ viewport: size });

    test('the close button is not under the top-right buttons and the whole sheet scrolls to the last paragraph', async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
      await openLongPost(page);
      await expectWholeClosePressable(page, label(size));
      await expectReachable(
        submissionSheet(page).getByText(POST_END),
        `${label(size)}：投稿の最後の段落`,
      );
      await expectAccessible(page);
    });

    test('a one-line heading is inside the sheet, not under the search bar', async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
      await openLongPost(page, SHORT_POST);
      const what = `${label(size)}・短い名前`;
      const title = page.locator('#selected-submission-title');
      const result = await title.evaluate((heading) => {
        const sheet = heading.closest('section')!;
        const r = heading.getBoundingClientRect();
        // 見出しの文字の部分（1行）の左・中央・右
        const range = document.createRange();
        range.selectNodeContents(heading);
        const text = range.getBoundingClientRect();
        const y = text.top + text.height / 2;
        const misses = [
          text.left + 4,
          text.left + text.width / 2,
          text.right - 4,
        ]
          .map((x) => [x, document.elementFromPoint(x, y)] as const)
          .filter(([, hit]) => !hit || !sheet.contains(hit))
          .map(
            ([x, hit]) =>
              `(${x}, ${y}) → ${hit?.tagName ?? 'null'} ${hit?.className ?? ''}`,
          );
        return {
          box: { x: r.x, y: r.y, width: r.width, height: r.height },
          lineHeight: parseFloat(getComputedStyle(heading).lineHeight),
          misses,
        };
      });
      expect(
        result.box.height,
        `${what}：見出しが1行 ${JSON.stringify(result.box)}`,
      ).toBeLessThan(result.lineHeight * 1.5);
      expect(
        result.misses,
        `${what}：見出し ${JSON.stringify(result.box)} の左・中央・右が投稿のシートに当たる`,
      ).toEqual([]);
      await expectWholeClosePressable(page, what);
    });
  });
}

// ---- 完了条件2：740×360 ----

test.describe('place details at 740×360', () => {
  test.use({ viewport: { width: 740, height: 360 } });

  for (const id of SPOTS) {
    test(`${id}: the heading stays on screen and 出典・確認日 can be reached`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
      await openExpanded(page, id);
      const sheet = (await placeSheet(page).boundingBox())!;
      expect(sheet.y, 'シートの上端').toBeGreaterThanOrEqual(0);
      await expectHeaderPressable(page, `740×360・${id}`);
      await expectReachable(
        sourceSummary(page),
        `740×360・${id}：出典・確認日`,
      );
      await expectAccessible(page);
    });

    test(`${id}: the wheel over the details reaches 出典・確認日`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
      await openExpanded(page, id);
      const sheet = (await placeSheet(page).boundingBox())!;
      const actions = (await toggle(page).boundingBox())!;
      // 詳細（ボタン列の下）の上にポインタを置く
      await page.mouse.move(
        sheet.x + sheet.width / 2,
        (actions.y + actions.height + sheet.y + sheet.height) / 2,
      );
      await expect(async () => {
        await page.mouse.wheel(0, 600);
        const p = await placement(sourceSummary(page));
        expect(p.box.y + p.box.height).toBeLessThanOrEqual(
          p.viewportHeight + 0.5,
        );
        expect(p.hit).toBe(true);
      }).toPass({ timeout: 10000 });
    });
  }

  test('every published spot reaches 出典・確認日', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
    test.setTimeout(180_000);
    for (const spot of data.spots) {
      await openExpanded(page, spot.id);
      await expectReachable(
        sourceSummary(page),
        `740×360・${spot.id}：出典・確認日`,
      );
    }
  });
});

// ---- 完了条件3：文字 200%・ズーム 200% 相当 ----

for (const { size, font } of [
  { size: { width: 390, height: 664 }, font: 32 },
  { size: { width: 320, height: 568 }, font: 32 },
  { size: { width: 195, height: 332 }, font: 0 },
]) {
  test.describe(`place details at ${label(size, font)}`, () => {
    test.use({ viewport: size });

    for (const id of SPOTS) {
      test(`${id}: the heading and 出典・確認日 can be reached`, async ({
        page,
      }, testInfo) => {
        test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
        if (font) await setFontSize(page, font);
        await openExpanded(page, id);
        const what = `${label(size, font)}・${id}`;
        if (size.width === 390) {
          await expectHeaderPressable(page, what);
        } else {
          // 見出し・ボタン列だけで画面より高いので、フォーカスした「詳細を閉じる」が見える位置まで
          // シートが送られる。手でシートを先頭へ戻すと、見出しと × に届く
          expectOnScreen(
            await placement(toggle(page)),
            `${what}：詳細を閉じる`,
          );
          await placeSheet(page).evaluate((e) => {
            e.scrollTop = 0;
          });
          expect(await sheetScrollTop(page)).toBe(0);
          await expectPressable(titleOf(page), `${what}：見出し`);
          await expectPressable(
            closeSheet(page),
            `${what}：スポット詳細を閉じる`,
          );
          const sheet = (await placeSheet(page).boundingBox())!;
          expect(sheet.y, 'シートの上端').toBeGreaterThanOrEqual(0);
        }
        await expectReachable(sourceSummary(page), `${what}：出典・確認日`);
        await expectAccessible(page);
      });
    }
  });
}

// ---- 完了条件4・5：PC の作り ----

test.describe('place details at 844×390 on the PC layout', () => {
  test.use({ viewport: { width: 844, height: 390 } });

  for (const id of SPOTS) {
    test(`${id}: the sheet stays below the search bar and 出典・確認日 can be reached`, async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'desktop だけで確かめる');
      await openExpanded(page, id);
      const sheet = (await placeSheet(page).boundingBox())!;
      expect(
        sheet.y,
        'シートの上端が検索欄の範囲より下',
      ).toBeGreaterThanOrEqual(84 - 0.5);
      expect(
        sheet.y + sheet.height,
        'シートの下端が画面の中',
      ).toBeLessThanOrEqual(390 + 0.5);
      await expectHeaderPressable(page, `844×390・${id}`);
      await expectReachable(
        sourceSummary(page),
        `844×390・${id}：出典・確認日`,
      );
      await expectAccessible(page);
    });
  }
});

test.describe('place details at 1280×600', () => {
  test.use({ viewport: { width: 1280, height: 600 } });

  test('the sheet stays below the search bar and 出典・確認日 can be reached', async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'desktop だけで確かめる');
    await openExpanded(page, 'noritake-garden');
    const sheet = (await placeSheet(page).boundingBox())!;
    expect(sheet.y, 'シートの上端が検索欄の範囲より下').toBeGreaterThanOrEqual(
      84 - 0.5,
    );
    expect(
      sheet.y + sheet.height,
      'シートの下端が画面の中',
    ).toBeLessThanOrEqual(600 + 0.5);
    await expectReachable(sourceSummary(page), '1280×600：出典・確認日');
    await expectAccessible(page);
  });
});

// ---- 完了条件6：今までの見た目を変えない（直す前のコードで測った値） ----

function expectBoxNear(actual: Box, expected: Box, what: string) {
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    expect(
      Math.abs(actual[key] - expected[key]),
      `${what} の ${key}：${JSON.stringify(actual)} が ${JSON.stringify(expected)} と ±1px`,
    ).toBeLessThanOrEqual(1);
  }
}

const UNCHANGED: {
  size: Size;
  project: string;
  sheet: Box;
  details: Box;
  /** 「詳細を見る」を開く前の小さい表示のシートの上端（確かめる大きさだけ） */
  peekY?: number;
}[] = [
  {
    size: { width: 390, height: 664 },
    project: 'mobile',
    sheet: { x: 0, y: 172.6, width: 390, height: 491.4 },
    details: { x: 0, y: 458.5, width: 390, height: 205.5 },
    peekY: 378,
  },
  {
    size: { width: 320, height: 740 },
    project: 'narrow',
    peekY: 426,
    sheet: { x: 0, y: 192.4, width: 320, height: 547.6 },
    details: { x: 0, y: 506.3, width: 320, height: 233.7 },
  },
  {
    size: { width: 375, height: 812 },
    project: 'mobile',
    sheet: { x: 0, y: 211.1, width: 375, height: 600.9 },
    details: { x: 0, y: 497, width: 375, height: 315 },
  },
  {
    size: { width: 412, height: 915 },
    project: 'mobile',
    sheet: { x: 0, y: 237.9, width: 412, height: 677.1 },
    details: { x: 0, y: 523.8, width: 412, height: 391.2 },
  },
  {
    size: { width: 320, height: 568 },
    project: 'mobile',
    sheet: { x: 0, y: 147.7, width: 320, height: 420.3 },
    details: { x: 0, y: 461.6, width: 320, height: 106.4 },
  },
  {
    size: { width: 664, height: 390 },
    project: 'mobile',
    sheet: { x: 0, y: 101.4, width: 664, height: 288.6 },
    details: { x: 0, y: 340.3, width: 664, height: 49.7 },
  },
  {
    size: { width: 1280, height: 720 },
    project: 'desktop',
    sheet: { x: 16, y: 95, width: 412, height: 602 },
    details: { x: 16, y: 350, width: 412, height: 346 },
  },
  {
    size: { width: 1280, height: 800 },
    project: 'desktop',
    sheet: { x: 16, y: 136.1, width: 412, height: 639.9 },
    details: { x: 16, y: 392, width: 412, height: 384 },
  },
];

for (const item of UNCHANGED) {
  test.describe(`unchanged at ${label(item.size)}`, () => {
    test.use({ viewport: item.size });

    test('the expanded sheet and the details keep their boxes', async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== item.project,
        `${item.project} だけで確かめる`,
      );
      const what = label(item.size);
      await openPeek(page, 'noritake-garden');
      if (item.peekY !== undefined) {
        // 「詳細を見る」を開く前の小さい表示のシートの上端も変わらない
        const peekY = item.peekY;
        await expect
          .poll(async () =>
            Math.abs((await placeSheet(page).boundingBox())!.y - peekY),
          )
          .toBeLessThanOrEqual(1);
      }
      await expandDetails(page);
      await expect
        .poll(async () =>
          Math.abs((await placeSheet(page).boundingBox())!.y - item.sheet.y),
        )
        .toBeLessThanOrEqual(1);
      expectBoxNear(
        (await placeSheet(page).boundingBox())!,
        item.sheet,
        `${what}：シート`,
      );
      // 詳細を見るの直下の入れ物（シートの最後の子）
      const details = await placeSheet(page).evaluate((sheet) => {
        const r = sheet.lastElementChild!.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
      expectBoxNear(details, item.details, `${what}：詳細の入れ物`);
      expect(await sheetScrollTop(page), `${what}：シート自体は動かない`).toBe(
        0,
      );
    });
  });
}
