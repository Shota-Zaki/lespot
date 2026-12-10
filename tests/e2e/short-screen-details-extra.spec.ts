import { readFileSync } from 'node:fs';
import {
  test,
  expect,
  type Locator,
  type Page,
  type Route,
} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 背の低い画面の「詳細を見る」と利用者の投稿の詳細を、利用者の操作（指のスワイプ・ホイール・Tab・Escape）と
// ログインあり・なしで確かめる（2026-12-08、テスト役）。
// 測る前に scrollIntoView や locator.click() の自動スクロールを使わない（はみ出しを切るシート自体が動いて、
// 問題を隠すため）。固定の待ち時間は使わない。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};
const NOW = new Date('2026-12-05T03:00:00Z');

type Size = { width: number; height: number };

/** 架空の投稿（長いメモ）。本番データには入れない */
const LONG_POST = {
  id: '66666666-6666-4666-8666-666666666666',
  name: '架空テスト用の長いメモの投稿その二',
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
const POST_END_SIGNED_OUT =
  '内容が間違っているときは、ログインすると報告できます。';

const USER = {
  id: 'test-user-1',
  name: 'テスト太郎',
  email: 'test@example.invalid',
  emailVerified: true,
  image: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const bar = (page: Page) => page.locator('[data-notice-bar]');
const placeSheet = (page: Page) =>
  page.locator('section[aria-labelledby="selected-place-title"]');
const submissionSheet = (page: Page) =>
  page.locator('section[aria-labelledby="selected-submission-title"]');
const sourceSummary = (page: Page) =>
  placeSheet(page).locator('summary', { hasText: '出典・確認日' });
const closePlace = (page: Page) =>
  placeSheet(page).getByRole('button', {
    name: 'スポット詳細を閉じる',
    exact: true,
  });
const toggle = (page: Page) =>
  placeSheet(page).getByRole('button', { name: '詳細を閉じる', exact: true });
const closePost = (page: Page) =>
  submissionSheet(page).getByRole('button', { name: '投稿の詳細を閉じる' });

/** /api/* をまとめて差し替える（ログインの有無と、公開済みの投稿） */
async function mockApi(
  page: Page,
  opts: { signedIn: boolean; submissions: unknown[] },
) {
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route: Route) => {
      const { pathname } = new URL(route.request().url());
      const json = (value: unknown, status = 200) =>
        route.fulfill({ status, json: value });
      if (pathname === '/api/spots') return json(data);
      if (pathname === '/api/auth-providers')
        return json({ google: true, line: true });
      if (pathname === '/api/auth/get-session')
        return json(
          opts.signedIn
            ? {
                session: {
                  id: 'session-1',
                  token: 'token-1',
                  userId: USER.id,
                  expiresAt: '2027-01-05T00:00:00.000Z',
                  createdAt: '2026-12-05T00:00:00.000Z',
                  updatedAt: '2026-12-05T00:00:00.000Z',
                  ipAddress: null,
                  userAgent: null,
                },
                user: USER,
              }
            : null,
        );
      if (pathname === '/api/submissions')
        return json({ submissions: opts.submissions });
      if (!opts.signedIn) return json({ error: 'ログインが必要です' }, 401);
      if (pathname === '/api/favorites') return json({ spotIds: [] });
      if (pathname === '/api/reviews/mine') return json({ reviews: [] });
      if (pathname === '/api/reviews') return json({ reviews: [] });
      if (pathname === '/api/submissions/pending')
        return json({ submissions: [] });
      return json({ error: '見つかりません' }, 404);
    },
  );
}

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.clock.setFixedTime(NOW);
});

async function setFontSize(page: Page, size: number) {
  const client = await page.context().newCDPSession(page);
  await client.send('Page.setFontSizes', { fontSizes: { standard: size } });
}

async function dismissLocationNotice(page: Page) {
  await expect(bar(page)).toHaveCount(1);
  await page.getByRole('button', { name: '通知を閉じる' }).press('Enter');
  await expect(bar(page)).toHaveCount(0);
}

async function openExpanded(page: Page, id: string, font = 0) {
  await mockApi(page, { signedIn: false, submissions: [] });
  if (font) await setFontSize(page, font);
  await page.goto(`/?spot=${id}`);
  await expect(page.locator('#selected-place-title')).toBeAttached();
  await dismissLocationNotice(page);
  await page.getByRole('button', { name: '詳細を見る', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(sourceSummary(page)).toBeAttached();
  await expect(toggle(page)).toBeFocused();
}

interface Placement {
  top: number;
  bottom: number;
  viewportHeight: number;
  sheetTop: number;
  sheetBottom: number;
  hit: boolean;
}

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
      top: r.top,
      bottom: r.bottom,
      viewportHeight: innerHeight,
      sheetTop: s.top,
      sheetBottom: s.bottom,
      hit: !!hit && (hit === element || element.contains(hit)),
    };
  });
}

/** 画面とシートの中にあり、中心で押せる */
function isReachable(p: Placement) {
  return (
    p.top >= -0.5 &&
    p.bottom <= p.viewportHeight + 0.5 &&
    p.top >= p.sheetTop - 0.5 &&
    p.bottom <= p.sheetBottom + 0.5 &&
    p.hit
  );
}

async function expectReachableNow(target: Locator, what: string) {
  const p = await placement(target);
  expect(isReachable(p), `${what}：${JSON.stringify(p)}`).toBe(true);
}

/** シートの見えている範囲（画面と重なる部分） */
async function visibleSheet(sheet: Locator) {
  return sheet.evaluate((e) => {
    const r = e.getBoundingClientRect();
    return {
      x: r.x + r.width / 2,
      top: Math.max(r.top, 0),
      bottom: Math.min(r.bottom, innerHeight),
    };
  });
}

/** 指でシートの見えている範囲を下から上へスワイプし、target に届くまで繰り返す（CDP のタッチ入力） */
async function swipeUntilReachable(
  page: Page,
  sheet: Locator,
  target: Locator,
) {
  const client = await page.context().newCDPSession(page);
  const v = await visibleSheet(sheet);
  const from = v.bottom - 6;
  const to = v.top + 6;
  await expect(async () => {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: v.x, y: from }],
    });
    for (let i = 1; i <= 8; i++)
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: v.x, y: from + ((to - from) * i) / 8 }],
      });
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    const p = await placement(target);
    expect(isReachable(p), JSON.stringify(p)).toBe(true);
  }).toPass({ timeout: 15000 });
}

/** シートの見えている範囲の中央でホイールを回し、target に届くまで繰り返す */
async function wheelUntilReachable(
  page: Page,
  sheet: Locator,
  target: Locator,
) {
  const v = await visibleSheet(sheet);
  await page.mouse.move(v.x, (v.top + v.bottom) / 2);
  await expect(async () => {
    await page.mouse.wheel(0, 300);
    const p = await placement(target);
    expect(isReachable(p), JSON.stringify(p)).toBe(true);
  }).toPass({ timeout: 15000 });
}

/** Tab を押して target にフォーカスが移るまで進める（最大 40 回） */
async function tabTo(page: Page, target: Locator) {
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    if (await target.evaluate((e) => e === document.activeElement)) return;
  }
  throw new Error('Tab でフォーカスが届かなかった');
}

// 背の低い画面。844×390 は PC の作り（幅 800 以上）
const LOW: { size: Size; font: number; desktop: boolean }[] = [
  { size: { width: 740, height: 360 }, font: 0, desktop: false },
  { size: { width: 844, height: 390 }, font: 0, desktop: true },
  { size: { width: 195, height: 332 }, font: 0, desktop: false },
  { size: { width: 390, height: 664 }, font: 32, desktop: false },
];
const SPOTS = ['noritake-garden', 'osm-bench-6344772940'];

for (const { size, font, desktop } of LOW) {
  const name = `${size.width}×${size.height}${font ? `・文字 ${font}px` : ''}`;
  test.describe(`place details at ${name} by finger, wheel and keyboard`, () => {
    test.use({ viewport: size });

    for (const id of SPOTS) {
      test(`${id}: a finger swipe reaches 出典・確認日`, async ({
        page,
      }, testInfo) => {
        // 指は hasTouch のある mobile で確かめる（844×390 も幅で PC の作りになる）
        test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
        await openExpanded(page, id, font);
        await swipeUntilReachable(page, placeSheet(page), sourceSummary(page));
        await expectReachableNow(sourceSummary(page), `${name}：スワイプ後`);
      });

      test(`${id}: the wheel reaches 出典・確認日`, async ({
        page,
      }, testInfo) => {
        test.skip(
          testInfo.project.name !== (desktop ? 'desktop' : 'mobile'),
          '1つの project だけで確かめる',
        );
        await openExpanded(page, id, font);
        await wheelUntilReachable(page, placeSheet(page), sourceSummary(page));
        await expectReachableNow(sourceSummary(page), `${name}：ホイール後`);
      });
    }

    test('Tab moves to 出典・確認日 on screen, and Escape closes the sheet', async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== (desktop ? 'desktop' : 'mobile'),
        '1つの project だけで確かめる',
      );
      await openExpanded(page, 'noritake-garden', font);
      await tabTo(page, sourceSummary(page));
      await expect
        .poll(async () => isReachable(await placement(sourceSummary(page))))
        .toBe(true);
      // 先頭へ戻すと見出しと × に届く
      await placeSheet(page).evaluate((e) => {
        e.scrollTop = 0;
      });
      await expectReachableNow(closePlace(page), `${name}：先頭へ戻した ×`);
      await expectReachableNow(
        page.locator('#selected-place-title'),
        `${name}：先頭へ戻した見出し`,
      );
      await sourceSummary(page).focus();
      await page.keyboard.press('Escape');
      await expect(placeSheet(page)).toHaveCount(0);
    });

    test('Shift+Tab from 出典・確認日 back to the close button keeps it on screen', async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== (desktop ? 'desktop' : 'mobile'),
        '1つの project だけで確かめる',
      );
      await openExpanded(page, 'noritake-garden', font);
      await tabTo(page, sourceSummary(page));
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press('Shift+Tab');
        if (
          await closePlace(page).evaluate((e) => e === document.activeElement)
        )
          break;
      }
      await expect(closePlace(page)).toBeFocused();
      await expect
        .poll(async () => isReachable(await placement(closePlace(page))))
        .toBe(true);
    });
  });
}

// ---- 利用者の投稿の詳細（ログインあり・なし） ----

async function hasWebGl(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
}

async function openLongPost(
  page: Page,
  signedIn: boolean,
  font = 0,
  post: typeof LONG_POST = LONG_POST,
) {
  await mockApi(page, { signedIn, submissions: [post] });
  // ログインから戻ってきた端末と同じく、起動時にログイン状態を確かめる目印を置く（signed-in.spec と同じ）
  if (signedIn)
    await page.addInitScript(() =>
      localStorage.setItem('lespot.signedInHint', '1'),
    );
  if (font) await setFontSize(page, font);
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
  await pin.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#selected-submission-title')).toHaveText(
    post.name,
  );
}

const postEnd = (page: Page, signedIn: boolean) =>
  signedIn
    ? submissionSheet(page).getByRole('button', { name: '間違っている' })
    : submissionSheet(page).getByText(POST_END_SIGNED_OUT);

const POST_SIZES: { size: Size; font: number; low: boolean }[] = [
  { size: { width: 320, height: 568 }, font: 0, low: false },
  { size: { width: 390, height: 664 }, font: 0, low: false },
  { size: { width: 740, height: 360 }, font: 0, low: true },
  { size: { width: 195, height: 332 }, font: 0, low: true },
  { size: { width: 390, height: 664 }, font: 32, low: true },
];

for (const signedIn of [false, true])
  for (const { size, font, low } of POST_SIZES) {
    const name = `${size.width}×${size.height}${font ? `・文字 ${font}px` : ''}・${signedIn ? 'ログインあり' : 'ログインなし'}`;
    test.describe(`user post details at ${name}`, () => {
      test.use({ viewport: size });

      test('a finger swipe reaches the end, the heading and × stay pressable, axe is clean', async ({
        page,
      }, testInfo) => {
        test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
        await openLongPost(page, signedIn, font);
        await expect(postEnd(page, signedIn)).toBeAttached();
        await swipeUntilReachable(
          page,
          submissionSheet(page),
          postEnd(page, signedIn),
        );
        if (low)
          await submissionSheet(page).evaluate((e) => {
            e.scrollTop = 0;
          });
        await expectReachableNow(
          page.locator('#selected-submission-title'),
          `${name}：見出し`,
        );
        await expectReachableNow(
          closePost(page),
          `${name}：投稿の詳細を閉じる`,
        );
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual(
          [],
        );
      });

      test('the keyboard reaches the end and Escape closes the sheet', async ({
        page,
      }, testInfo) => {
        test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
        await openLongPost(page, signedIn, font);
        if (signedIn) {
          // × から Tab で「間違っている」へ移ると、見出しに隠れずに押せる
          // （ピンから Tab すると検索欄を通り、検索の画面が開いてシートを覆うため、× から始める）
          await closePost(page).focus();
          await tabTo(page, postEnd(page, true));
          await expect
            .poll(async () => isReachable(await placement(postEnd(page, true))))
            .toBe(true);
        } else {
          // フォーカスできる要素が × しか無いので、シートにフォーカスを置いて矢印・End キーで送る
          await closePost(page).focus();
          await expect(async () => {
            await page.keyboard.press('End');
            await page.keyboard.press('ArrowDown');
            expect(isReachable(await placement(postEnd(page, false)))).toBe(
              true,
            );
          }).toPass({ timeout: 15000 });
        }
        await closePost(page).focus();
        await page.keyboard.press('Escape');
        await expect(submissionSheet(page)).toHaveCount(0);
      });
    });
  }

// ---- PC の作り：見出し・× が押せ、小さい表示でも検索欄の範囲に重ならない ----

for (const size of [
  { width: 1280, height: 600 },
  { width: 844, height: 390 },
])
  test.describe(`PC layout at ${size.width}×${size.height}`, () => {
    test.use({ viewport: size });

    test('the peek and the expanded sheet stay below the search bar with the heading pressable', async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'desktop だけで確かめる');
      await mockApi(page, { signedIn: false, submissions: [] });
      await page.goto('/?spot=noritake-garden');
      await expect(page.locator('#selected-place-title')).toBeAttached();
      await dismissLocationNotice(page);
      const peek = (await placeSheet(page).boundingBox())!;
      expect(
        peek.y,
        `小さい表示のシート ${JSON.stringify(peek)}`,
      ).toBeGreaterThanOrEqual(83.5);
      expect(peek.y + peek.height).toBeLessThanOrEqual(size.height + 0.5);
      await page
        .getByRole('button', { name: '詳細を見る', exact: true })
        .focus();
      await page.keyboard.press('Enter');
      await expect(sourceSummary(page)).toBeAttached();
      await expectReachableNow(
        page.locator('#selected-place-title'),
        `${size.width}×${size.height}：見出し`,
      );
      await expectReachableNow(
        closePlace(page),
        `${size.width}×${size.height}：×`,
      );
      await expectReachableNow(
        toggle(page),
        `${size.width}×${size.height}：詳細を閉じる`,
      );
    });
  });

// ---- 投稿の × の箱全体が右上のボタン列に隠れない・フォーカスが見出しの下に隠れない（レビュー後の再検証） ----

/** × の箱の四隅から 2px 内側・各辺の中央・中心で当たる要素が、投稿のシートの中（ボタン列ではない） */
async function closeBoxOutsideDock(page: Page) {
  return closePost(page).evaluate((button) => {
    const sheet = button.closest('section')!;
    const r = button.getBoundingClientRect();
    const xs = [r.left + 2, r.left + r.width / 2, r.right - 2];
    const ys = [r.top + 2, r.top + r.height / 2, r.bottom - 2];
    const misses: string[] = [];
    for (const x of xs)
      for (const y of ys) {
        const hit = document.elementFromPoint(x, y);
        if (!hit || !sheet.contains(hit))
          misses.push(
            `(${x.toFixed(1)}, ${y.toFixed(1)}) → ${hit?.tagName}.${String(hit?.className).slice(0, 30)} ${hit?.closest('[aria-label]')?.getAttribute('aria-label') ?? ''}`,
          );
      }
    const center = document.elementFromPoint(
      r.left + r.width / 2,
      r.top + r.height / 2,
    );
    return {
      box: [r.x, r.y, r.width, r.height].map((v) => +v.toFixed(1)),
      misses,
      centerHit: !!center && (center === button || button.contains(center)),
    };
  });
}

for (const signedIn of [false, true])
  for (const size of [
    { width: 740, height: 360 },
    { width: 195, height: 332 },
    { width: 320, height: 568 },
    { width: 390, height: 664 },
  ]) {
    const name = `${size.width}×${size.height}・${signedIn ? 'ログインあり' : 'ログインなし'}`;
    test.describe(`user post close button at ${name}`, () => {
      test.use({ viewport: size });

      test('the whole × box is not covered by the top-right button column', async ({
        page,
      }, testInfo) => {
        test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
        await openLongPost(page, signedIn);
        const opened = await closeBoxOutsideDock(page);
        expect(opened.misses, `${name}：開いた直後 ${opened.box}`).toEqual([]);
        expect(opened.centerHit).toBe(true);
        // いちばん下まで送った後（見出しを留めない背の低い画面は、先頭へ戻した後）
        await swipeUntilReachable(
          page,
          submissionSheet(page),
          postEnd(page, signedIn),
        );
        await submissionSheet(page).evaluate((e) => {
          if (getComputedStyle(e.firstElementChild!).position !== 'sticky')
            e.scrollTop = 0;
        });
        const after = await closeBoxOutsideDock(page);
        testInfo.annotations.push({
          type: 'close-box',
          description: `opened ${opened.box} / after ${after.box}`,
        });
        expect(after.misses, `${name}：送った後 ${after.box}`).toEqual([]);
        expect(after.centerHit).toBe(true);
      });

      if (signedIn)
        test('Tab and Shift+Tab never leave the focused control under the sticky heading', async ({
          page,
        }, testInfo) => {
          test.skip(
            testInfo.project.name !== 'mobile',
            'mobile だけで確かめる',
          );
          await openLongPost(page, true);
          await closePost(page).focus();
          // × → 間違っている → × → 間違っている と行き来し、毎回移った先が画面の中で中心が押せる
          for (const [key, target] of [
            ['Tab', postEnd(page, true)],
            ['Shift+Tab', closePost(page)],
            ['Tab', postEnd(page, true)],
          ] as const) {
            await page.keyboard.press(key);
            await expect(target).toBeFocused();
            await expect
              .poll(async () => isReachable(await placement(target)))
              .toBe(true);
          }
          // 中ほどまで送って「間違っている」を見出しの下へ動かせる位置にしてから、× から Tab で戻る
          await submissionSheet(page).evaluate((e) => {
            e.scrollTop = 0;
          });
          await closePost(page).focus();
          await page.keyboard.press('Tab');
          await expect(postEnd(page, true)).toBeFocused();
          await expect
            .poll(async () => isReachable(await placement(postEnd(page, true))))
            .toBe(true);
        });
    });
  }

// 右上のボタン列：投稿のシートを開いている間に隠れるボタンを記録する（見た目の変化の確認用。期待は付けない）
for (const size of [
  { width: 390, height: 664 },
  { width: 320, height: 740 },
  { width: 320, height: 568 },
  { width: 740, height: 360 },
])
  test.describe(`top-right buttons with a user post at ${size.width}×${size.height}`, () => {
    test.use({ viewport: size });

    test('records which top-right buttons the post sheet covers', async ({
      page,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
      await openLongPost(page, false);
      const covered = await page.evaluate(() =>
        [...document.querySelectorAll('[class*="utilityDock"] button')].map(
          (b) => {
            const r = b.getBoundingClientRect();
            const hit = document.elementFromPoint(
              r.x + r.width / 2,
              r.y + r.height / 2,
            );
            return `${b.getAttribute('aria-label') ?? b.textContent}:${r.width ? (hit && (hit === b || b.contains(hit)) ? 'ok' : 'covered') : 'hidden'}`;
          },
        ),
      );
      testInfo.annotations.push({
        type: 'dock',
        description: covered.join(' / '),
      });
      console.log(`DOCK ${size.width}x${size.height}: ${covered.join(' / ')}`);
    });
  });

// ---- 背の低い画面：投稿の見出し（左・中央・右）と × が、検索欄のチップの列・ボタン列に隠れない ----

/** 名前が1行に収まる短い架空の投稿 */
const SHORT_NAME_POST = {
  ...LONG_POST,
  id: '77777777-7777-4777-8777-777777777777',
  name: '架空短い投稿',
  note: '検証用。',
};

/** 見出しの文字の左端・中央・右端と、× の箱の9点で当たる要素が投稿のシートの中 */
async function headingAndCloseInSheet(page: Page) {
  return submissionSheet(page).evaluate((sheet) => {
    const title = sheet.querySelector('#selected-submission-title')!;
    const range = document.createRange();
    range.selectNodeContents(title);
    const rects = [...range.getClientRects()];
    const first = rects[0]!;
    const points: [string, number, number][] = [];
    const ty = first.top + first.height / 2;
    points.push(
      ['見出しの左', first.left + 2, ty],
      ['見出しの中央', first.left + first.width / 2, ty],
      ['見出しの右', first.right - 2, ty],
    );
    const close = sheet.querySelector('[aria-label="投稿の詳細を閉じる"]')!;
    const c = close.getBoundingClientRect();
    for (const x of [c.left + 2, c.left + c.width / 2, c.right - 2])
      for (const y of [c.top + 2, c.top + c.height / 2, c.bottom - 2])
        points.push(['×', x, y]);
    const misses = points.flatMap(([what, x, y]) => {
      const hit = document.elementFromPoint(x, y);
      return hit && sheet.contains(hit)
        ? []
        : [
            `${what} (${x.toFixed(1)}, ${y.toFixed(1)}) → ${hit?.tagName}.${String(hit?.className).slice(0, 30)} ${hit?.closest('[aria-label]')?.getAttribute('aria-label') ?? ''}`,
          ];
    });
    const s = sheet.getBoundingClientRect();
    return {
      sheetTop: +s.top.toFixed(1),
      titleLine: [first.left, first.top, first.width, first.height].map(
        (v) => +v.toFixed(1),
      ),
      titleLines: rects.length,
      close: [c.x, c.y].map((v) => +v.toFixed(1)),
      misses,
    };
  });
}

for (const size of [
  { width: 195, height: 332 },
  { width: 740, height: 360 },
])
  for (const [kind, post] of [
    ['短い名前', SHORT_NAME_POST],
    ['長いメモ', LONG_POST],
  ] as const)
    test.describe(`user post heading at ${size.width}×${size.height}・${kind}`, () => {
      test.use({ viewport: size });

      test('the heading and × are inside the sheet and the end can be reached', async ({
        page,
      }, testInfo) => {
        test.skip(testInfo.project.name !== 'mobile', 'mobile だけで確かめる');
        await openLongPost(page, false, 0, post);
        const r = await headingAndCloseInSheet(page);
        testInfo.annotations.push({
          type: 'heading',
          description: JSON.stringify(r),
        });
        expect(r.misses, JSON.stringify(r)).toEqual([]);
        expect(r.sheetTop).toBeGreaterThanOrEqual(122 - 0.5);
        await swipeUntilReachable(
          page,
          submissionSheet(page),
          postEnd(page, false),
        );
        await submissionSheet(page).evaluate((e) => {
          e.scrollTop = 0;
        });
        const back = await headingAndCloseInSheet(page);
        expect(back.misses, JSON.stringify(back)).toEqual([]);
        expect((await new AxeBuilder({ page }).analyze()).violations).toEqual(
          [],
        );
      });
    });
