import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

// 持ち上げた現在地ボタンとピンの重なり（2026-12-12）について、locate-button-over-pin.spec.ts に無い
// 場面を確かめる（テスト役が追加）。全スポットの詳細、投稿のピン、一覧の half、ズーム、
// 何度ものドラッグ（ちらつき）、画面の回転。
// API は Cloudflare Worker にしか無いので、ここでは応答を差し替える。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};

type Point = { x: number; y: number };

/** 利用者の投稿（架空）。久屋大通・栄のあたり */
const SUBMISSIONS = [
  {
    id: '33333333-3333-4333-8333-333333333333',
    name: '架空テスト用の公開中ベンチ',
    category: 'rest',
    lat: 35.1702,
    lon: 136.9092,
    cost: 'unknown',
    note: '',
    authorName: 'テスト花子',
    publishedBy: 'users',
  },
  {
    id: '44444444-4444-4444-8444-444444444444',
    name: '架空テスト用のとても長い名前の投稿（広場の奥の屋根のある休憩コーナーの横のベンチ）',
    category: 'rest',
    lat: 35.1716,
    lon: 136.9076,
    cost: 'free',
    note: '検証専用の長いメモ。屋根があり、雨の日でも座れます。近くに自販機とトイレがあります。',
    authorName: 'テスト花子',
    publishedBy: 'admin',
  },
];

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
});

const phoneOnly = (name: string) => name === 'desktop';
const locateButton = (page: Page) => page.locator('[data-locate-button]');
const placeSheet = (page: Page) =>
  page.locator('section[aria-labelledby="selected-place-title"]');
const results = (page: Page) => page.locator('#results');
const listButton = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/ });

async function canDrawMap(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
}

/** 今の状態：持ち上げているか、ボタンが見えているか、ボタンの箱に重なるピン */
async function snapshot(page: Page) {
  return page.evaluate(() => {
    const button = document.querySelector<HTMLElement>('[data-locate-button]')!;
    const lifted = !!button.closest('[style*="--locate-lift"]');
    const visible = getComputedStyle(button).visibility !== 'hidden';
    const box = button.getBoundingClientRect();
    const under = Array.from(
      document.querySelectorAll(
        '#spot-map [data-spot-id] svg, #spot-map [data-submission-id]',
      ),
    )
      .filter((icon) => {
        const b = icon.getBoundingClientRect();
        return (
          b.left < box.right &&
          box.left < b.right &&
          b.top < box.bottom &&
          box.top < b.bottom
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
    return { lifted, visible, under };
  });
}

/**
 * 完了条件7：持ち上げて見えている間は、どのピンもボタンに重ならない。
 * strict のときは逆も確かめる（持ち上げて隠しているなら、下にピンがある＝理由なく隠さない）。
 * 落ち着くまで待ってから判定する。
 */
async function expectConsistent(page: Page, label: string, strict = true) {
  await expect
    .poll(
      async () => {
        const s = await snapshot(page);
        if (!s.lifted) return 'not-lifted';
        if (s.visible && s.under.length > 0)
          return `visible over ${s.under.join(',')}`;
        if (strict && !s.visible && s.under.length === 0)
          return 'hidden without pin';
        return 'ok';
      },
      { message: label },
    )
    .toMatch(/^(ok|not-lifted)$/);
}

/** 落ち着いた状態が 600ms 続く間、ボタンの見え方が一度も変わらない */
async function expectSteady(page: Page) {
  const flips = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const button = document.querySelector('[data-locate-button]')!;
        let last = getComputedStyle(button).visibility;
        let count = 0;
        const start = performance.now();
        const tick = () => {
          const now = getComputedStyle(button).visibility;
          if (now !== last) count += 1;
          last = now;
          if (performance.now() - start < 600) requestAnimationFrame(tick);
          else resolve(count);
        };
        requestAnimationFrame(tick);
      }),
  );
  expect(flips, 'じっとしている間に見え方が変わらない').toBe(0);
}

/** ボタンの見え方の変化をフレームごとに数え始める（前の見張りは世代で止める） */
async function startFlipWatch(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __flips: string[]; __gen: number };
    w.__gen = (w.__gen ?? 0) + 1;
    const gen = w.__gen;
    w.__flips = [];
    const button = document.querySelector('[data-locate-button]')!;
    let last = getComputedStyle(button).visibility;
    const t0 = performance.now();
    const tick = () => {
      if (w.__gen !== gen) return;
      const now = getComputedStyle(button).visibility;
      if (now !== last)
        w.__flips.push(`${Math.round(performance.now() - t0)}ms ${now}`);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
async function stopFlipWatch(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __flips: string[]; __gen: number };
    w.__gen += 1;
    return w.__flips;
  });
}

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
        // 始点も終点も地図の空いている所（終点が上の部品の上だと、マウスを離したことが地図に届かない）
        const top = document.elementFromPoint(x, y);
        const end = document.elementFromPoint(x + move.x, y + move.y);
        if (
          top?.classList.contains('maplibregl-canvas') &&
          (end?.classList.contains('maplibregl-canvas') ||
            end?.closest('#spot-map [data-spot-id]') ||
            end?.closest('#spot-map [data-submission-id]'))
        )
          return { x, y };
      }
    return null;
  }, by);
  expect(point, '地図の空いている点').not.toBeNull();
  return point!;
}

async function dragMap(page: Page, by: Point) {
  const from = await emptyMapPoint(page, by);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 12 });
  await page.waitForTimeout(300);
  await page.mouse.up();
}

/** ボタンの中心からピンのアイコンの中心までの差（ピンをボタンの下へ運ぶドラッグ量） */
async function offsetToButton(page: Page, selector: string): Promise<Point> {
  return page.evaluate((sel) => {
    const button = document
      .querySelector('[data-locate-button]')!
      .getBoundingClientRect();
    const pin = document.querySelector(sel)!;
    const icon = (
      pin.querySelector('svg') ??
      pin.querySelector(':scope > span') ??
      pin
    ).getBoundingClientRect();
    return {
      x: button.x + button.width / 2 - (icon.x + icon.width / 2),
      y: button.y + button.height / 2 - (icon.y + icon.height / 2),
    };
  }, selector);
}

/** ピンのアイコンの中心でいちばん上にあるのがそのピンか */
async function pinOnTop(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const pin = document.querySelector(sel)!;
    const icon = (
      pin.querySelector('svg') ??
      pin.querySelector(':scope > span') ??
      pin
    ).getBoundingClientRect();
    const top = document.elementFromPoint(
      icon.x + icon.width / 2,
      icon.y + icon.height / 2,
    );
    return top?.closest(sel) ? true : (top?.outerHTML.slice(0, 160) ?? '');
  }, selector);
}

/** 地図の中に全体が見えていて、ボタンから離れたピン */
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
      const box = pin.querySelector('svg')!.getBoundingClientRect();
      const inside =
        box.left >= 8 &&
        box.right <= innerWidth - 60 &&
        box.top >= 150 &&
        box.bottom <= bottom - 8;
      const clear =
        box.right < button.left - 4 ||
        button.right + 4 < box.left ||
        box.bottom < button.top - 4 ||
        button.bottom + 4 < box.top;
      if (inside && clear) return pin.getAttribute('data-spot-id');
    }
    return null;
  });
  expect(id, '動かすピン').not.toBeNull();
  return id!;
}

// ---------------------------------------------------------------------------

test('every spot opened by URL on phone widths leaves no pin under the visible lifted button', async ({
  page,
}, testInfo) => {
  test.skip(phoneOnly(testInfo.project.name), 'スマホ幅だけの動き');
  test.setTimeout(180_000);
  await page.goto('/');
  test.skip(!(await canDrawMap(page)), '地図を作れない環境ではピンが無い');
  let hiddenCount = 0;
  for (const spot of data.spots) {
    await page.goto(`/?spot=${spot.id}`);
    await expect(placeSheet(page)).toBeVisible();
    await expect(
      page.locator(`#spot-map [data-spot-id="${spot.id}"]`),
    ).toBeAttached();
    await expectConsistent(page, spot.id);
    // 選んだピンは押せる
    expect(
      await pinOnTop(page, `#spot-map [data-spot-id="${spot.id}"]`),
      spot.id,
    ).toBe(true);
    if (!(await snapshot(page)).visible) hiddenCount += 1;
  }
  testInfo.annotations.push({
    type: 'hidden',
    description: `${hiddenCount}/${data.spots.length}`,
  });
});

test('user post pins: the button is never shown over a post pin, and a post pin dragged under it stays tappable', async ({
  page,
}, testInfo) => {
  test.skip(phoneOnly(testInfo.project.name), 'スマホ幅だけの動き');
  await page.unroute('**/api/submissions');
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: SUBMISSIONS } }),
  );
  await page.goto('/');
  test.skip(!(await canDrawMap(page)), '地図を作れない環境ではピンが無い');
  const postPin = `#spot-map [data-submission-id="${SUBMISSIONS[0]!.id}"]`;
  await expect(page.locator(postPin)).toBeAttached();

  for (const item of SUBMISSIONS) {
    await page
      .locator(`#spot-map [data-submission-id="${item.id}"]`)
      .click({ force: true });
    await expect(page.locator('#selected-submission-title')).toHaveText(
      item.name,
    );
    await expectConsistent(page, item.id);
  }

  // 投稿のピンをボタンの下へ運ぶ
  await expect.poll(async () => (await snapshot(page)).lifted).toBe(true);
  await expect.poll(async () => (await snapshot(page)).under).toEqual([]);
  await expect(locateButton(page)).toBeVisible();
  const before = (await locateButton(page).boundingBox())!;
  const by = await offsetToButton(page, postPin);
  await dragMap(page, by);
  await expect
    .poll(async () => (await snapshot(page)).under)
    .toContain(SUBMISSIONS[0]!.id);
  await expect(locateButton(page)).toBeHidden();
  await expect.poll(() => pinOnTop(page, postPin)).toBe(true);
  await expectConsistent(page, 'post pin under button');

  await dragMap(page, { x: -by.x, y: -by.y });
  await expectConsistent(page, 'post pin moved back');
  if ((await snapshot(page)).visible) {
    const after = (await locateButton(page).boundingBox())!;
    expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
  }
});

test('user post pins: the visible 30×30 pin body (not only the 12px dot) counts as under the button', async ({
  page,
}, testInfo) => {
  test.skip(phoneOnly(testInfo.project.name), 'スマホ幅だけの動き');
  await page.unroute('**/api/submissions');
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: SUBMISSIONS } }),
  );
  await page.goto('/');
  test.skip(!(await canDrawMap(page)), '地図を作れない環境ではピンが無い');
  const postPin = `#spot-map [data-submission-id="${SUBMISSIONS[0]!.id}"]`;
  await page.locator(postPin).click({ force: true });
  await expect(page.locator('#selected-submission-title')).toHaveText(
    SUBMISSIONS[0]!.name,
  );
  await expect.poll(async () => (await snapshot(page)).lifted).toBe(true);
  await expect.poll(async () => (await snapshot(page)).under).toEqual([]);
  await expect(locateButton(page)).toBeVisible();

  // ピンの本体（30×30）の右端がボタンの左端から 8px 内側に入り、中の点（12×12）は入らない位置へ運ぶ
  const by = await page.evaluate((sel) => {
    const button = document
      .querySelector('[data-locate-button]')!
      .getBoundingClientRect();
    const pin = document.querySelector(sel)!.getBoundingClientRect();
    return {
      x: button.left + 8 - pin.right,
      y: button.top + button.height / 2 - (pin.top + pin.height / 2),
    };
  }, postPin);
  await dragMap(page, by);
  const readState = () =>
    page.evaluate((sel) => {
      const button = document.querySelector('[data-locate-button]')!;
      const b = button.getBoundingClientRect();
      const pin = document.querySelector(sel)!.getBoundingClientRect();
      const dot = document
        .querySelector(sel)!
        .querySelector(':scope > span')!
        .getBoundingClientRect();
      const overlaps = (a: DOMRect) =>
        a.left < b.right &&
        b.left < a.right &&
        a.top < b.bottom &&
        b.top < a.bottom;
      // ピンの本体のうち、ボタンと重なる所の真ん中
      const x = (b.left + pin.right) / 2;
      const y = pin.top + pin.height / 2;
      const top = document.elementFromPoint(x, y);
      return {
        bodyOverlaps: overlaps(pin),
        dotOverlaps: overlaps(dot),
        visible: getComputedStyle(button).visibility !== 'hidden',
        topIsPin: !!top?.closest(sel),
      };
    }, postPin);
  // 見えているボタンが投稿のピンの本体を覆わない。
  // 離した直後は地図の移動の終わり（moveend）の後の描画がまだなので、決まるまで待つ
  await expect
    .poll(
      async () => {
        const { visible, topIsPin } = await readState();
        return { visible, topIsPin };
      },
      {
        message:
          '投稿のピンの本体に重なったボタンが見えたまま、その部分を覆っている',
      },
    )
    .toEqual({ visible: false, topIsPin: true });
  // 配置の前提
  const state = await readState();
  expect(state.bodyOverlaps, 'ピンの本体はボタンと重なる').toBe(true);
  expect(state.dotOverlaps, '中の点はボタンと重ならない').toBe(false);
});

test('results half on a 390×844 screen: a pin dragged under the lifted button hides it, and moving away shows it again', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', '390px 幅で1回だけ');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  test.skip(!(await canDrawMap(page)), '地図を作れない環境ではピンが無い');
  // 地図（遅れて読み込む部品）ができて、起動時の合わせ込み（近いピンが入るズーム）が済むまで待つ。
  // 合わせ込みはピンを置くのと同じ時に、ピンより先に動く。負荷が高いと地図が一覧を開いた後にでき、
  // 合わせ込みが half の一覧の分も避けて高いズームになり、一覧の上の狭い所にピンが残らない
  await expect(page.locator('#spot-map [data-spot-id]').first()).toBeAttached();
  await listButton(page).click();
  await expect(results(page)).toBeVisible();
  await expect.poll(async () => (await snapshot(page)).lifted).toBe(true);
  await expectConsistent(page, 'half opened');
  // 下にピンがあれば、まず少し地図をずらしてボタンを出す
  if (!(await snapshot(page)).visible) {
    await dragMap(page, { x: -40, y: 40 });
    await expectConsistent(page, 'half after clearing');
  }
  await expect(locateButton(page)).toBeVisible();
  await expect.poll(async () => (await snapshot(page)).under).toEqual([]);
  const before = (await locateButton(page).boundingBox())!;

  const id = await pickPin(page);
  const selector = `#spot-map [data-spot-id="${id}"]`;
  const by = await offsetToButton(page, selector);
  await dragMap(page, by);
  await expect.poll(async () => (await snapshot(page)).under).toContain(id);
  await expect(locateButton(page)).toBeHidden();
  await expect.poll(() => pinOnTop(page, selector)).toBe(true);
  await expectConsistent(page, 'half pin under');

  await dragMap(page, { x: -by.x, y: -by.y });
  await expect(locateButton(page)).toBeVisible();
  await expectConsistent(page, 'half pin back');
  const after = (await locateButton(page).boundingBox())!;
  expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
});

test('dragging the map again and again does not make the button flicker', async ({
  page,
}, testInfo) => {
  test.skip(phoneOnly(testInfo.project.name), 'スマホ幅だけの動き');
  test.setTimeout(90_000);
  await page.goto('/?spot=noritake-garden');
  await expect(placeSheet(page)).toBeVisible();
  test.skip(!(await canDrawMap(page)), '地図を作れない環境ではピンが無い');
  await expect(page.locator('#spot-map [data-spot-id]').first()).toBeVisible();
  await expectConsistent(page, 'start');
  await expect(locateButton(page)).toBeVisible();

  const id = await pickPin(page);
  const selector = `#spot-map [data-spot-id="${id}"]`;
  for (let round = 0; round < 4; round += 1) {
    const by = await offsetToButton(page, selector);
    // ピンをボタンの下へ：見え方の変化は離した後の1回だけ
    await startFlipWatch(page);
    await dragMap(page, by);
    // ドラッグが地図に届いたこと（ピンが本当にボタンの下にある）を先に確かめる
    await expect.poll(async () => (await snapshot(page)).under).toContain(id);
    await expect(locateButton(page)).toBeHidden();
    await expectSteady(page);
    expect(await stopFlipWatch(page), `round ${round} in`).toHaveLength(1);
    await expectConsistent(page, `round ${round} in`);

    // ピンが下にある間に少しだけ動かす（まだ重なる）：隠れたまま
    await startFlipWatch(page);
    await dragMap(page, { x: 4, y: 3 });
    await expectSteady(page);
    await dragMap(page, { x: -4, y: -3 });
    await expectSteady(page);
    expect(await stopFlipWatch(page), `round ${round} jiggle`).toHaveLength(0);
    await expect(locateButton(page)).toBeHidden();

    // 戻す
    await startFlipWatch(page);
    await dragMap(page, { x: -by.x, y: -by.y });
    await expect(locateButton(page)).toBeVisible();
    await expectSteady(page);
    expect(await stopFlipWatch(page), `round ${round} out`).toHaveLength(1);
    await expectConsistent(page, `round ${round} out`);
  }
});

test('changing the zoom keeps the rule: never shown over a pin, never hidden without one', async ({
  page,
}, testInfo) => {
  test.skip(phoneOnly(testInfo.project.name), 'スマホ幅だけの動き');
  test.setTimeout(90_000);
  await page.goto('/?spot=tsuruma-park');
  await expect(placeSheet(page)).toBeVisible();
  test.skip(!(await canDrawMap(page)), '地図を作れない環境ではピンが無い');
  await expect(page.locator('#spot-map [data-spot-id]').first()).toBeVisible();
  await expectConsistent(page, 'zoom 16');

  const zoom = () =>
    page.locator('#spot-map [data-zoom]').first().getAttribute('data-zoom');
  const seen = new Set<boolean>();
  // 地図のキーボード操作（+ / -）でズームする（ホイールは負荷が高いと届かないことがある）
  await page.locator('#spot-map canvas.maplibregl-canvas').focus();
  for (const key of ['Equal', 'Equal', 'Minus', 'Minus', 'Minus', 'Minus']) {
    const before = await zoom();
    await page.keyboard.press(key);
    await expect.poll(zoom, { timeout: 15_000 }).not.toBe(before);
    // ズームの動きが止まるのを待つ
    let last = await zoom();
    await expect
      .poll(async () => {
        const now = await zoom();
        const same = now === last;
        last = now;
        return same;
      })
      .toBe(true);
    await expectConsistent(page, `zoom ${await zoom()}`);
    seen.add((await snapshot(page)).visible);
  }
  testInfo.annotations.push({
    type: 'visibility seen',
    description: [...seen].join(','),
  });
});

test('rotating a 390×844 screen to 844×390 and back keeps the rule over the place sheet and the list', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile', '390px 幅で1回だけ');
  for (const url of [
    '/?spot=noritake-garden',
    '/?spot=osm-bench-6344772940',
    '/?spot=shimozono-park-bench-northwest',
  ]) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(url);
    await expect(placeSheet(page)).toBeVisible();
    if (!(await canDrawMap(page))) test.skip(true, '地図を作れない環境');
    await expect(
      page.locator('#spot-map [data-spot-id]').first(),
    ).toBeAttached();
    await expectConsistent(page, `${url} portrait`);
    await page.setViewportSize({ width: 844, height: 390 });
    await expectConsistent(page, `${url} landscape`);
    await page.setViewportSize({ width: 390, height: 844 });
    await expectConsistent(page, `${url} portrait again`);
    await page.setViewportSize({ width: 390, height: 664 });
    await expectConsistent(page, `${url} 390×664`);
  }

  // 一覧（half）でも
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  await listButton(page).click();
  await expect(results(page)).toBeVisible();
  await expectConsistent(page, 'list portrait', false);
  await page.setViewportSize({ width: 844, height: 390 });
  await expectConsistent(page, 'list landscape', false);
  await page.setViewportSize({ width: 390, height: 844 });
  await expectConsistent(page, 'list portrait again', false);
});

test('existing lift scenes: noritake, tsuruma then a taller sheet, list peek and half', async ({
  page,
}, testInfo) => {
  test.skip(phoneOnly(testInfo.project.name), 'スマホ幅だけの動き');
  await page.goto('/?spot=noritake-garden');
  await expect(placeSheet(page)).toBeVisible();
  test.skip(!(await canDrawMap(page)), '地図を作れない環境ではピンが無い');
  await expect(page.locator('#spot-map [data-spot-id]').first()).toBeAttached();
  await expectConsistent(page, 'noritake');

  await page.goto('/?spot=tsuruma-park');
  await expect(placeSheet(page)).toBeVisible();
  await expectConsistent(page, 'tsuruma');
  await page
    .locator('#spot-map button[data-spot-id="osm-bench-6398525641"]')
    .click({ force: true });
  await expect(
    page.getByRole('heading', { name: '鶴舞周辺のベンチ（02）', level: 2 }),
  ).toBeVisible();
  await expectConsistent(page, 'tsuruma bench 02');

  // 一覧 peek（地域：久屋）と half
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  await page.getByRole('button', { name: /^検索条件を開く/ }).click();
  await page.getByLabel('検索する地域').selectOption('hisaya');
  await page.getByRole('button', { name: /^検索条件を閉じる/ }).click();
  await expect(results(page)).toBeVisible();
  await expectConsistent(page, 'list peek', false);
  await results(page)
    .getByRole('button', { name: 'シートを拡大または縮小' })
    .click();
  await expectConsistent(page, 'list half', false);
});

test('without a sheet (not lifted) a pin under the locate button does not hide it', async ({
  page,
}, testInfo) => {
  test.skip(phoneOnly(testInfo.project.name), 'スマホ幅だけの動き');
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  test.skip(!(await canDrawMap(page)), '地図を作れない環境ではピンが無い');
  await expect(page.locator('#spot-map [data-spot-id]').first()).toBeVisible();
  await expect(placeSheet(page)).toHaveCount(0);
  await expect(results(page)).toHaveCount(0);
  expect((await snapshot(page)).lifted).toBe(false);
  const before = (await locateButton(page).boundingBox())!;

  const id = await pickPin(page);
  const by = await offsetToButton(page, `#spot-map [data-spot-id="${id}"]`);
  await dragMap(page, by);
  await expect.poll(async () => (await snapshot(page)).under).toContain(id);
  // 持ち上げていないので、今までどおり見えていて、位置も変わらない
  await expect(locateButton(page)).toBeVisible();
  const after = (await locateButton(page).boundingBox())!;
  expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
  await locateButton(page).focus();
  await expect(locateButton(page)).toBeFocused();
});
