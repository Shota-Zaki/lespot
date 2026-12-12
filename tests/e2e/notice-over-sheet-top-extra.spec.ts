import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

// notice-over-sheet-top.spec.ts の追加の確認（テスト役、2026-12-12）。
// スマホ幅で、知らせがシートの上端の帯（つまみ・見出し・×）をふさがないことを、
// 長い知らせ・別の知らせへの入れ替わり・書きかけの投稿・シートを動かした直後・画面の回転・
// 位置情報を許可した場合・背の低い画面（320×480）で確かめる。
// 知らせの8秒は「通知を閉じる」にフォーカスを置いて止める（notices.spec.ts と同じ止め方）。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};
const DENIED =
  '位置情報が許可されていません。ブラウザの設定で許可すると、現在地から探せます。';
const UNAVAILABLE =
  '現在地を取得できませんでした。もう一度試すか、地域を選んでください。';
const COPY_FAILED =
  'リンクをコピーできませんでした。アドレスバーのURLを共有してください';
const UNFILTERED = '絞り込みを外して表示しました';

const LIST = {
  sheet: '#results',
  title: '#results-title',
  close: 'button[aria-label="結果一覧を閉じる"]',
};
const PLACE = {
  sheet: 'section[aria-labelledby="selected-place-title"]',
  title: '#selected-place-title',
  close: 'button[aria-label="スポット詳細を閉じる"]',
};
type Parts = typeof LIST;

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop',
    '画面の大きさを決めて確かめるので、1つのプロジェクトだけで動かす',
  );
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
});

const bar = (page: Page) => page.locator('[data-notice-bar]');
const closeNotice = (page: Page) =>
  page.getByRole('button', { name: '通知を閉じる' });
const listButton = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/ });
const results = (page: Page) => page.locator('#results');
const resultsGrip = (page: Page) =>
  results(page).getByRole('button', { name: 'シートを拡大または縮小' });

async function hold(page: Page, text: string) {
  await expect(bar(page)).toContainText(text);
  await closeNotice(page).focus();
  await expect(closeNotice(page)).toBeFocused();
}

async function sheetHeight(page: Page) {
  return results(page).evaluate((el) => (el as HTMLElement).offsetHeight);
}

async function settledList(page: Page) {
  let last = -1;
  await expect
    .poll(async () => {
      const now = await sheetHeight(page);
      const settled = now === last;
      last = now;
      return settled;
    })
    .toBe(true);
}

async function openList(page: Page) {
  await listButton(page).click();
  await expect(results(page)).toBeVisible();
  await settledList(page);
}

async function dragGrip(page: Page, dy: number) {
  const box = (await resultsGrip(page).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy, { steps: 5 });
  await page.mouse.up();
}

/** peek まで下へ引く（背の低い横向きでは full と half が同じ高さなので、縮むまで最大3回引く） */
async function toPeek(page: Page) {
  const before = await sheetHeight(page);
  for (let i = 0; i < 3 && (await sheetHeight(page)) >= before; i += 1) {
    await dragGrip(page, 80);
    await settledList(page);
  }
  expect(await sheetHeight(page)).toBeLessThan(before);
}

/**
 * 知らせと帯の問題を文で返す（無ければ空）。
 * つまみ・見出し・× の中心が知らせの中を返さない／知らせが帯に重ならない（接するだけは可）／
 * 知らせが画面の中（左端 ≥ 12、右端 ≤ 幅 − 56）にあり、検索の入れ物に重ならない。
 */
async function problems(page: Page, parts: Parts) {
  return page.evaluate((parts) => {
    const found: string[] = [];
    const notice = document.querySelector('[data-notice-bar]');
    const sheet = document.querySelector(parts.sheet);
    if (!notice || !sheet) return ['知らせかシートが無い'];
    const box = notice.getBoundingClientRect();
    const targets: [string, Element | null][] = [
      ['つまみ', sheet.querySelector('.sheetGrip')],
      ['見出し', document.querySelector(parts.title)],
      ['×', document.querySelector(parts.close)],
    ];
    for (const [name, element] of targets) {
      if (!element) {
        found.push(`${name} が無い`);
        continue;
      }
      const rect = element.getBoundingClientRect();
      const top = document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
      );
      if (top?.closest('[data-notice-bar]'))
        found.push(`${name} の中心が知らせの下`);
    }
    const sheetTop = sheet.getBoundingClientRect().top;
    const bandBottom = Math.max(
      ...[parts.title, parts.close].map(
        (s) => document.querySelector(s)?.getBoundingClientRect().bottom ?? 0,
      ),
    );
    if (box.top < bandBottom && sheetTop < box.bottom)
      found.push(
        `知らせ（${Math.round(box.top)}〜${Math.round(box.bottom)}）が帯（${Math.round(sheetTop)}〜${Math.round(bandBottom)}）に重なる`,
      );
    if (
      box.top < 0 ||
      box.bottom > innerHeight ||
      box.left < 12 ||
      box.right > innerWidth - 56
    )
      found.push(`知らせが画面の決まった範囲の外：${JSON.stringify(box)}`);
    const search = document
      .querySelector('section[aria-label="スポット検索"]')
      ?.getBoundingClientRect();
    if (
      search &&
      box.left < search.right &&
      search.left < box.right &&
      box.top < search.bottom &&
      search.top < box.bottom
    )
      found.push('知らせが検索の入れ物に重なる');
    return found;
  }, parts);
}

async function expectClear(page: Page, parts: Parts, text: string, label = '') {
  await expect
    .poll(
      async () => {
        await hold(page, text);
        return problems(page, parts);
      },
      { message: label },
    )
    .toEqual([]);
}

async function start(page: Page, path = '/') {
  await page.goto(path);
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
}

test.describe('long and replaced notices', () => {
  for (const size of [
    { width: 390, height: 600 },
    { width: 320, height: 568 },
    { width: 740, height: 360 },
    { width: 320, height: 480 },
  ]) {
    test.describe(`${size.width}×${size.height}`, () => {
      test.use({ viewport: size });

      test('「絞り込みを外して表示しました」 over the place sheet keeps the top pressable', async ({
        page,
      }) => {
        await start(page);
        await hold(page, DENIED);
        const charge = page
          .getByRole('group', { name: 'ワンタップ絞り込み' })
          .getByRole('button', { name: '充電' });
        await charge.click();
        await expect(listButton(page)).toHaveAttribute(
          'aria-label',
          'スポット一覧を開く（0件）',
        );
        await page.getByLabel('スポット名・場所').fill('ノリタケ');
        await page.getByRole('option', { name: /ノリタケの森/ }).click();
        await expect(page.locator(PLACE.sheet)).toBeVisible();
        await expectClear(page, PLACE, UNFILTERED);
      });

      test('a 35-character notice that replaces the 40-character one keeps the top pressable', async ({
        page,
      }) => {
        await page.addInitScript(() => {
          for (const name of ['share', 'clipboard'])
            Object.defineProperty(navigator, name, {
              value: undefined,
              configurable: true,
            });
        });
        await start(page, '/?spot=noritake-garden');
        await expect(page.locator(PLACE.sheet)).toBeVisible();
        await expectClear(page, PLACE, DENIED, '40字');
        await page.getByRole('button', { name: '共有', exact: true }).click();
        await expectClear(page, PLACE, COPY_FAILED, '35字に入れ替わった後');
        await page
          .getByRole('button', { name: '詳細を見る', exact: true })
          .click();
        await expectClear(page, PLACE, COPY_FAILED, '詳細を見る');
      });
    });
  }
});

test.describe('moving the sheet (390×600, 740×360, 664×390)', () => {
  for (const size of [
    { width: 390, height: 600 },
    { width: 740, height: 360 },
    { width: 664, height: 390 },
  ]) {
    test.describe(`${size.width}×${size.height}`, () => {
      test.use({ viewport: size });

      test('half → peek → half → full → peek keeps the top pressable after every move', async ({
        page,
      }) => {
        await start(page);
        await openList(page);
        await expectClear(page, LIST, DENIED, 'half');
        await toPeek(page);
        await expectClear(page, LIST, DENIED, 'peek');
        await resultsGrip(page).click();
        await settledList(page);
        await expectClear(page, LIST, DENIED, 'peek → つまみを押す');
        await resultsGrip(page).click();
        await settledList(page);
        await expectClear(page, LIST, DENIED, 'さらにつまみを押す');
        await dragGrip(page, -200);
        await settledList(page);
        await expectClear(page, LIST, DENIED, '上へ引く');
        await toPeek(page);
        await expectClear(page, LIST, DENIED, 'もう一度 peek');
      });

      test('the grip can be pressed by the mouse in peek and the list closes', async ({
        page,
      }) => {
        await start(page);
        await openList(page);
        await toPeek(page);
        await hold(page, DENIED);
        await dragGrip(page, 80);
        await expect(results(page)).toHaveCount(0);
      });
    });
  }
});

test.describe('rotating the screen', () => {
  test.use({ viewport: { width: 390, height: 600 } });

  test('the list peek and the place sheet stay clear after turning the phone both ways', async ({
    page,
  }) => {
    await start(page);
    await openList(page);
    await toPeek(page);
    await expectClear(page, LIST, DENIED, '390×600 peek');
    await page.setViewportSize({ width: 600, height: 390 });
    await expectClear(page, LIST, DENIED, '600×390 へ回転');
    await page.setViewportSize({ width: 740, height: 360 });
    await expectClear(page, LIST, DENIED, '740×360');
    await page.setViewportSize({ width: 390, height: 600 });
    await expectClear(page, LIST, DENIED, '390×600 へ戻す');
    await page.setViewportSize({ width: 390, height: 844 });
    await expectClear(page, LIST, DENIED, '390×844');
  });

  test('the place sheet stays clear when turned to landscape and back', async ({
    page,
  }) => {
    await start(page, '/?spot=noritake-garden');
    await expect(page.locator(PLACE.sheet)).toBeVisible();
    await expectClear(page, PLACE, DENIED, '390×600');
    await page.setViewportSize({ width: 664, height: 390 });
    await expectClear(page, PLACE, DENIED, '664×390');
    await page.setViewportSize({ width: 390, height: 664 });
    await expectClear(page, PLACE, DENIED, '390×664');
  });
});

test.describe('location allowed', () => {
  test.use({
    viewport: { width: 390, height: 600 },
    geolocation: { latitude: 35.17, longitude: 136.8975 },
    permissions: ['geolocation'],
  });

  test('no notice is shown and the list can be reduced and closed with the grip', async ({
    page,
  }) => {
    await start(page);
    await openList(page);
    await toPeek(page);
    await expect(bar(page)).toHaveCount(0);
    await dragGrip(page, 80);
    await expect(results(page)).toHaveCount(0);
  });
});

for (const size of [
  { width: 390, height: 600 },
  { width: 740, height: 360 },
]) {
  test.describe(`location fails (${size.width}×${size.height})`, () => {
    test.use({ viewport: size, permissions: ['geolocation'] });

    test('the failure notice keeps the top of the list pressable in half and peek', async ({
      page,
    }) => {
      await page.addInitScript(() => {
        const fail = (
          _ok: PositionCallback,
          error?: PositionErrorCallback | null,
        ) => {
          setTimeout(() =>
            error?.({
              code: 2,
              message: 'unavailable',
              PERMISSION_DENIED: 1,
              POSITION_UNAVAILABLE: 2,
              TIMEOUT: 3,
            } as GeolocationPositionError),
          );
          return 1;
        };
        Object.defineProperty(navigator, 'geolocation', {
          value: {
            getCurrentPosition: fail,
            watchPosition: fail,
            clearWatch: () => undefined,
          },
          configurable: true,
        });
      });
      await start(page);
      await page.getByTitle('現在地に戻る').click();
      await expect(bar(page)).toContainText(UNAVAILABLE);
      await openList(page);
      await expectClear(page, LIST, UNAVAILABLE, 'half');
      await toPeek(page);
      await expectClear(page, LIST, UNAVAILABLE, 'peek');
      await dragGrip(page, 80);
      await expect(results(page)).toHaveCount(0);
    });
  });
}

test.describe('a short phone (320×480)', () => {
  test.use({ viewport: { width: 320, height: 480 } });

  test('list half and full keep the top pressable', async ({ page }) => {
    await start(page);
    await openList(page);
    await expectClear(page, LIST, DENIED, 'half');
    await resultsGrip(page).click();
    await settledList(page);
    await expectClear(page, LIST, DENIED, 'つまみを押した後');
  });

  test('list peek keeps the top pressable', async ({ page }) => {
    await start(page);
    await openList(page);
    await toPeek(page);
    await expectClear(page, LIST, DENIED, 'peek');
  });

  test('from list peek, pulling the grip down again closes the list', async ({
    page,
  }) => {
    await start(page);
    await openList(page);
    await toPeek(page);
    await hold(page, DENIED);
    await dragGrip(page, 80);
    await expect(results(page)).toHaveCount(0);
  });

  test('the place sheet, small and expanded, keeps the top pressable', async ({
    page,
  }) => {
    await start(page, '/?spot=noritake-garden');
    await expect(page.locator(PLACE.sheet)).toBeVisible();
    await expectClear(page, PLACE, DENIED, '小さい表示');
    await page.getByRole('button', { name: '詳細を見る', exact: true }).click();
    await expectClear(page, PLACE, DENIED, '詳細を見る');
  });
});

test.describe('a draft post is waiting (390×600)', () => {
  test.use({ viewport: { width: 390, height: 600 } });

  test('the notice keeps the top of the list pressable and does not cover 「投稿の続きを書く」', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lespot.signedInHint', '1');
    });
    await page.route('**/api/auth-providers', (r) =>
      r.fulfill({ json: { google: true, line: true } }),
    );
    await page.route('**/api/auth/get-session', (r) =>
      r.fulfill({ json: { user: { id: 'test-user-1', name: 'テスト太郎' } } }),
    );
    await page.route('**/api/favorites', (r) =>
      r.fulfill({ json: { spotIds: [] } }),
    );
    await page.route('**/api/submissions/pending', (r) =>
      r.fulfill({ json: { submissions: [] } }),
    );
    await start(page);
    const webgl = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
    });
    test.skip(!webgl, '地図を作れない環境では「投稿の続きを書く」が出ない');
    await page.getByRole('button', { name: '投稿', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'スポットを投稿' });
    await sheet
      .getByRole('textbox', { name: '名前' })
      .fill('架空テスト用の書きかけ');
    await sheet.getByRole('button', { name: 'スポットの投稿を閉じる' }).click();
    // シートに完全に覆われると「投稿の続きを書く」は隠れる（2026-12-12）。隠れた間も箱を測れるよう探す
    const resume = page.getByRole('button', {
      name: '投稿の続きを書く',
      includeHidden: true,
    });
    await expect(resume).toBeVisible();
    await expect(bar(page)).toContainText(DENIED);

    const resumeNotCovered = () =>
      resume.evaluate((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0) return true;
        const top = document.elementFromPoint(
          r.left + r.width / 2,
          r.top + r.height / 2,
        );
        return !top?.closest('[data-notice-bar]');
      });

    await openList(page);
    await expectClear(page, LIST, DENIED, 'half');
    expect(await resumeNotCovered(), 'half：投稿の続きを書く').toBe(true);
    await toPeek(page);
    await expectClear(page, LIST, DENIED, 'peek');
    expect(await resumeNotCovered(), 'peek：投稿の続きを書く').toBe(true);
    await dragGrip(page, 80);
    await expect(results(page)).toHaveCount(0);
  });
});
