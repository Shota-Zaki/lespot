import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { hasWebGl, peekHeight, waitUntilSteady } from './helpers';

/**
 * テスト役の追加（2026-12-11 初期表示）。initial-view.spec.ts で見ていない点を確かめる。
 * - 読み込み前のドラッグ：ズームだけでなく、地図の中心もドラッグ後のまま
 * - 近くだけのデータ：幅ごとの data-zoom（完了条件4 は「16 のまま」）
 * - 現在地・地域へ動かしたときも「このエリアを検索」が出ない
 */
type Point = { lat: number; lon: number };
type DataSpot = Point & { id: string };
const published = JSON.parse(
  readFileSync('data/bootstrap-spots.json', 'utf8'),
) as { schemaVersion: number; spots: DataSpot[] };
const SAKAE = { lat: 35.1709, lon: 136.9084 };
const base = published.spots[0]!;

const style = JSON.parse(readFileSync('public/map-style.json', 'utf8')) as {
  layers: { 'source-layer'?: string }[];
};
const sourceLayers = [
  ...new Set(style.layers.flatMap((layer) => layer['source-layer'] ?? [])),
].map((id) => ({ id, fields: {} }));
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
/** 空のタイルを返す（地図の警告が出ないように。initial-view.spec.ts と同じ） */
async function serveEmptyTiles(page: Page) {
  await page.route('https://tiles.openfreemap.org/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/planet')
      return route.fulfill({
        json: {
          tilejson: '3.0.0',
          tiles: ['https://tiles.openfreemap.org/planet/e2e/{z}/{x}/{y}.pbf'],
          minzoom: 0,
          maxzoom: 14,
          vector_layers: sourceLayers,
        },
      });
    if (url.pathname.endsWith('.json')) return route.fulfill({ json: {} });
    if (url.pathname.endsWith('.png'))
      return route.fulfill({ contentType: 'image/png', body: PNG_1X1 });
    return route.fulfill({
      contentType: 'application/x-protobuf',
      body: Buffer.alloc(0),
    });
  });
}

async function stub(page: Page, json: unknown) {
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await serveEmptyTiles(page);
  await page.route('**/api/spots', (r) => r.fulfill({ json }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
}

const zoomOf = async (page: Page) =>
  Number(await page.locator('[data-zoom]').getAttribute('data-zoom'));

async function settle(page: Page) {
  let last = '';
  await expect
    .poll(async () => {
      const now = JSON.stringify([
        await zoomOf(page),
        await page
          .locator('button[data-spot-id]')
          .first()
          .evaluate((el) => {
            const r = el.getBoundingClientRect();
            return [Math.round(r.x), Math.round(r.y)];
          }),
      ]);
      const same = now === last;
      last = now;
      return same;
    })
    .toBe(true);
}

async function pins(page: Page) {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>('button[data-spot-id]'),
    ).map((pin) => {
      const r = pin.querySelector('svg')!.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const inside =
        r.left >= 0 &&
        r.top >= 0 &&
        r.right <= innerWidth &&
        r.bottom <= innerHeight;
      const top = inside ? document.elementFromPoint(x, y) : null;
      return {
        id: pin.dataset.spotId!,
        x,
        y,
        onScreen: Boolean(top?.closest('[data-spot-id]')),
        why: `${Math.round(r.left)},${Math.round(r.top)} ${top?.outerHTML.slice(0, 80) ?? '(画面外)'}`,
      };
    }),
  );
}

function project({ lat, lon }: Point) {
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: (lon + 180) / 360,
    y: 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI),
  };
}
function unproject({ x, y }: { x: number; y: number }): Point {
  const n = Math.PI - 2 * Math.PI * y;
  return {
    lat: (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))),
    lon: x * 360 - 180,
  };
}

/** 画面の中心の緯度経度を、2件以上のピンの位置と data-zoom から求める（svg の中心は地点より4px 上） */
async function screenCenter(page: Page, spots: DataSpot[]) {
  const zoom = await zoomOf(page);
  const scale = 512 * 2 ** zoom;
  const box = (await page.locator('[data-zoom]').boundingBox())!;
  const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const ps = (await pins(page)).slice(0, 5);
  const sum = ps.reduce(
    (acc, p) => {
      const w = project(spots.find((s) => s.id === p.id)!);
      return {
        x: acc.x + w.x - (p.x - c.x) / scale,
        y: acc.y + w.y - (p.y + 4 - c.y) / scale,
      };
    },
    { x: 0, y: 0 },
  );
  return unproject({ x: sum.x / ps.length, y: sum.y / ps.length });
}

const searchHere = (page: Page) =>
  page.getByRole('button', { name: 'このエリアを検索' });

test('完了条件9：読み込み前にドラッグすると、読み込み後も中心とズームがドラッグ後のまま', async ({
  page,
}) => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
  await page.route('**/api/spots', async (r) => {
    await gate;
    await r.fulfill({ json: published });
  });
  await page.goto('/');
  test.skip(!(await hasWebGl(page)), 'WebGL が使えない');
  await expect(page.locator('[data-map-state="loaded"]')).toBeAttached();
  const vp = page.viewportSize()!;
  const cx = vp.width / 2;
  const cy = vp.height * 0.45;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 60, cy + 40, { steps: 8 });
  await page.mouse.up();
  // waitForTimeout のまま：ドラッグの後、一定時間たってもズームが変わらない（起きないこと）を確かめる。条件待ちにできない
  await page.waitForTimeout(600);
  expect(await zoomOf(page)).toBe(16);
  release();
  await expect(page.locator('button[data-spot-id]').first()).toBeAttached();
  // waitForTimeout のまま：データが届いた後、一定時間たっても合わせ込み（ズーム・中心の変化）が起きないことを確かめる
  await page.waitForTimeout(1000);
  expect(await zoomOf(page)).toBe(16);
  // ドラッグで中心は西へ60px・北へ40px 動いたはず（ズーム16）
  const scale = 512 * 2 ** 16;
  const s = project(SAKAE);
  const expected = unproject({ x: s.x - 60 / scale, y: s.y - 40 / scale });
  const actual = await screenCenter(page, published.spots);
  // ドラッグの慣性があるので 15px 分まで許す
  expect(Math.abs(actual.lon - expected.lon)).toBeLessThan(15 / 93206);
  expect(Math.abs(actual.lat - expected.lat)).toBeLessThan(0.00015);
  // 合わせ込みが起きていれば中心は栄に戻る。戻っていないこと
  expect(Math.abs(actual.lon - SAKAE.lon)).toBeGreaterThan(0.0002);
  await expect(searchHere(page)).toBeVisible();
});

test('完了条件4：栄の近く（約100m）だけのデータでは data-zoom が16のまま（3幅）', async ({
  page,
}) => {
  const close = {
    schemaVersion: 1,
    spots: [-1, 0, 1].map((k) => ({
      ...base,
      id: `e2e-close-${k + 1}`,
      lat: SAKAE.lat,
      lon: SAKAE.lon + k * 0.0011,
    })),
  };
  await stub(page, close);
  await page.goto('/');
  test.skip(!(await hasWebGl(page)), 'WebGL が使えない');
  await expect(page.locator('button[data-spot-id]')).toHaveCount(3);
  await settle(page);
  const zoom = await zoomOf(page);
  console.log(
    `COND4 ${test.info().project.name} zoom=${zoom} ${JSON.stringify((await pins(page)).map((p) => [p.id, Math.round(p.x), p.onScreen, p.why]))}`,
  );
  if (test.info().project.name === 'narrow') {
    // 幅320では東のピンがズーム16だと右のズームのつまみの余白に掛かるので、少しだけ下げる
    // （2026-12-11 指揮役の決定。完了条件4 を「幅320では 15.5 以上で、3件とも画面に入る」と読み替える）
    expect(zoom).toBeGreaterThanOrEqual(15.5);
    expect(zoom).toBeLessThan(16);
    // 位置情報を断った知らせ（一時的）がピンに重なることがあるので閉じてから見る
    const closeNotice = page.getByRole('button', { name: '通知を閉じる' });
    await expect(closeNotice).toBeVisible();
    await closeNotice.click();
    await expect(closeNotice).toHaveCount(0);
    expect(
      (await pins(page)).filter((p) => p.onScreen).map((p) => p.id),
    ).toHaveLength(3);
  } else {
    expect(zoom).toBe(16);
  }
});

test.describe('現在地あり', () => {
  test.use({
    geolocation: { latitude: 35.17, longitude: 136.8975 },
    permissions: ['geolocation'],
  });
  test('現在地へ合わせた後と、現在地ボタンの後に「このエリアを検索」が出ない', async ({
    page,
  }) => {
    await stub(page, published);
    await page.goto('/');
    test.skip(!(await hasWebGl(page)), 'WebGL が使えない');
    await expect(page.getByRole('img', { name: '現在地' })).toBeAttached();
    await settle(page);
    const zoom = await zoomOf(page);
    const shown = (await pins(page)).filter((p) => p.onScreen).length;
    console.log(
      `LOCATED ${test.info().project.name} zoom=${zoom} onScreen=${shown}`,
    );
    await expect(searchHere(page)).toHaveCount(0);
    const locate = page.getByRole('button', { name: /現在地/ }).first();
    if (await locate.isVisible()) {
      await locate.click();
      // waitForTimeout のまま：現在地ボタンの後、一定時間たっても「このエリアを検索」が出ない（起きないこと）を確かめる
      await page.waitForTimeout(1200);
      await expect(searchHere(page)).toHaveCount(0);
    }
  });
});

// ---- 修正1周目の再検証（2026-12-11）：一覧を開いたままの合わせ込み・peek で開く ----

const HISAYA = { lat: 35.1746, lon: 136.9083 };
const HERE = { lat: 35.17, lon: 136.8975 };

/** 直線距離（m）で近い順に n 件（3km 以内） */
function nearestIds(from: Point, n = 5): string[] {
  const rad = Math.PI / 180;
  const meters = (s: Point) => {
    const dLat = (s.lat - from.lat) * rad;
    const dLon = (s.lon - from.lon) * rad;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(from.lat * rad) *
        Math.cos(s.lat * rad) *
        Math.sin(dLon / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(a));
  };
  return [...published.spots]
    .filter((s) => meters(s) <= 3000)
    .sort((a, b) => meters(a) - meters(b))
    .slice(0, n)
    .map((s) => s.id);
}

async function expectNearestShown(page: Page, ids: string[]) {
  const all = await pins(page);
  const missing = all
    .filter((p) => ids.includes(p.id) && !p.onScreen)
    .map((p) => `${p.id} ${p.why}`);
  expect(missing, '近い順5件が一覧などに隠れず画面に入る').toEqual([]);
  expect(all.filter((p) => ids.includes(p.id))).toHaveLength(ids.length);
}

/** ピンの位置から画面の中心の緯度経度を求める（縮尺もピンから。svg の中心は地点より4px 上） */
async function centerFromPins(page: Page, ids: string[]) {
  const ps = (await pins(page)).filter((p) => ids.includes(p.id));
  const box = (await page.locator('[data-zoom]').boundingBox())!;
  const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const at = ps.map((p) => ({
    s: { x: p.x, y: p.y + 4 },
    w: project(published.spots.find((s) => s.id === p.id)!),
  }));
  let scale = 0;
  for (const a of at)
    for (const b of at) {
      const dw = Math.hypot(a.w.x - b.w.x, a.w.y - b.w.y);
      if (dw > 1e-6)
        scale = Math.max(scale, Math.hypot(a.s.x - b.s.x, a.s.y - b.s.y) / dw);
    }
  const sum = at.reduce(
    (acc, p) => ({
      x: acc.x + p.w.x - (p.s.x - c.x) / scale,
      y: acc.y + p.w.y - (p.s.y - c.y) / scale,
    }),
    { x: 0, y: 0 },
  );
  return unproject({ x: sum.x / at.length, y: sum.y / at.length });
}

async function chooseHisaya(page: Page) {
  await page.getByRole('button', { name: /^検索条件を開く/ }).click();
  await page.getByLabel('検索する地域').selectOption('hisaya');
  await page.getByRole('button', { name: /^検索条件を閉じる/ }).click();
  await expect(page.locator('#results')).toBeVisible();
}

const resultsHeight = (page: Page) =>
  page.locator('#results').evaluate((el) => (el as HTMLElement).offsetHeight);

test('再検証：地域「久屋大通」で一覧を開いたまま、近い順5件が一覧に隠れず、中心は久屋大通', async ({
  page,
}) => {
  await stub(page, published);
  await page.goto('/');
  test.skip(!(await hasWebGl(page)), 'WebGL が使えない');
  await expect(page.locator('button[data-spot-id]').first()).toBeAttached();
  await expect.poll(() => zoomOf(page)).toBeLessThan(16);
  await chooseHisaya(page);
  await settle(page);
  const zoom = await zoomOf(page);
  const ids = nearestIds(HISAYA);
  console.log(
    `HISAYA ${test.info().project.name} zoom=${zoom} panelH=${await resultsHeight(page)} shown=${(await pins(page)).filter((p) => p.onScreen).length}`,
  );
  expect(zoom).toBeGreaterThanOrEqual(13);
  expect(zoom).toBeLessThanOrEqual(16);
  await expectNearestShown(page, ids);
  const c = await centerFromPins(page, ids);
  expect(Math.abs(c.lat - HISAYA.lat)).toBeLessThanOrEqual(0.0005);
  expect(Math.abs(c.lon - HISAYA.lon)).toBeLessThanOrEqual(0.0005);
  await expect(searchHere(page)).toHaveCount(0);
});

test.describe('再検証：現在地あり・一覧を開いたまま', () => {
  test.use({
    geolocation: { latitude: HERE.lat, longitude: HERE.lon },
    permissions: ['geolocation'],
  });
  test('地域で一覧を開いたまま現在地ボタンを押すと、現在地を中心に近い順5件が一覧に隠れず入る', async ({
    page,
  }) => {
    await stub(page, published);
    await page.goto('/');
    test.skip(!(await hasWebGl(page)), 'WebGL が使えない');
    await expect(page.getByRole('img', { name: '現在地' })).toBeAttached();
    await settle(page);
    await chooseHisaya(page);
    await settle(page);
    const heightBefore = await resultsHeight(page);
    if (test.info().project.name === 'desktop') {
      // PC は右下の現在地ボタン
      await page.locator('[data-locate-button]').click();
    } else {
      // スマホ幅は右下の現在地ボタンが一覧のシートの下に隠れる（main の half でも同じ）ので、
      // 検索条件の「現在地から探す」で押す（App の handleLocateReturn は同じ）
      await page.getByRole('button', { name: /^検索条件を開く/ }).click();
      await page
        .locator('button:not([data-locate-button])', {
          hasText: '現在地から探す',
        })
        .click();
      const closeFilters = page.getByRole('button', {
        name: /^検索条件を閉じる/,
      });
      if (await closeFilters.isVisible()) await closeFilters.click();
    }
    await expect(page.getByRole('img', { name: '現在地' })).toBeAttached();
    await expect(page.locator('#results')).toBeVisible();
    await settle(page);
    // 一覧の大きさは変わらない
    expect(await resultsHeight(page)).toBe(heightBefore);
    const zoom = await zoomOf(page);
    const ids = nearestIds(HERE);
    console.log(
      `LOCATE-PANEL ${test.info().project.name} zoom=${zoom} panelH=${heightBefore}`,
    );
    expect(zoom).toBeGreaterThanOrEqual(13);
    expect(zoom).toBeLessThanOrEqual(16);
    await expectNearestShown(page, ids);
    // 現在地の印が画面の中心（±2px）
    const me = (await page.getByRole('img', { name: '現在地' }).boundingBox())!;
    const box = (await page.locator('[data-zoom]').boundingBox())!;
    expect(
      Math.abs(me.x + me.width / 2 - (box.x + box.width / 2)),
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs(me.y + me.height / 2 - (box.y + box.height / 2)),
    ).toBeLessThanOrEqual(2);
    await expect(searchHere(page)).toHaveCount(0);
    // 座標を URL・ストレージに書かない
    const stored = await page.evaluate(() =>
      [
        location.href,
        JSON.stringify({ ...localStorage }),
        JSON.stringify({ ...sessionStorage }),
      ].join('\n'),
    );
    expect(stored).not.toContain('35.17');
    expect(stored).not.toContain('136.8975');
  });
});

test.describe('再検証：スマホ幅の一覧の大きさ', () => {
  test.beforeEach(() => {
    test.skip(
      test.info().project.name === 'desktop',
      'peek・half・full はスマホ幅（799px 以下）のシート',
    );
  });

  test('地域を選ぶと一覧は peek で開き、grip で half・full、Enter・Escape・× が今までどおり', async ({
    page,
  }) => {
    await stub(page, published);
    await page.goto('/');
    test.skip(!(await hasWebGl(page)), 'WebGL が使えない');
    await expect(page.locator('button[data-spot-id]').first()).toBeAttached();
    await chooseHisaya(page);
    await expect.poll(() => resultsHeight(page)).toBe(peekHeight(page));
    const grip = page
      .locator('#results')
      .getByRole('button', { name: 'シートを拡大または縮小' });
    // クリックで half → full
    await grip.click();
    await expect.poll(() => resultsHeight(page)).toBeGreaterThan(300);
    const half = await resultsHeight(page);
    await grip.click();
    await expect.poll(() => resultsHeight(page)).toBeGreaterThan(half);
    // キーボード：grip にフォーカスして Enter（full のまま）、Escape で閉じる
    await grip.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#results')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#results')).toHaveCount(0);
    // フォーカスは body に落ちない
    expect(
      await page.evaluate(() => document.activeElement?.tagName ?? 'null'),
    ).not.toBe('BODY');
    // もう一度地域を選ぶと（一覧が閉じているので）また peek。× で閉じる
    await page.getByRole('button', { name: /^検索条件を開く/ }).click();
    await page.getByLabel('検索する地域').selectOption('yaba');
    await page.getByRole('button', { name: /^検索条件を閉じる/ }).click();
    await expect.poll(() => resultsHeight(page)).toBe(peekHeight(page));
    await page.getByRole('button', { name: '結果一覧を閉じる' }).click();
    await expect(page.locator('#results')).toHaveCount(0);
    expect(
      await page.evaluate(() => document.activeElement?.tagName ?? 'null'),
    ).not.toBe('BODY');
  });

  for (const extent of ['half', 'full'] as const) {
    test(`一覧が ${extent} で開いているときに地域を選ぶと、大きさは変わらずズーム16`, async ({
      page,
    }) => {
      await stub(page, published);
      await page.goto('/');
      test.skip(!(await hasWebGl(page)), 'WebGL が使えない');
      await expect(page.locator('button[data-spot-id]').first()).toBeAttached();
      await page.getByRole('button', { name: /^スポット一覧を開く/ }).click();
      await expect(page.locator('#results')).toBeVisible();
      await waitUntilSteady(() => resultsHeight(page), '一覧の高さが止まる');
      if (extent === 'full') {
        const half = await resultsHeight(page);
        await page
          .locator('#results')
          .getByRole('button', { name: 'シートを拡大または縮小' })
          .click();
        await expect.poll(() => resultsHeight(page)).toBeGreaterThan(half);
        await waitUntilSteady(() => resultsHeight(page), '一覧の高さが止まる');
      }
      const before = await resultsHeight(page);
      expect(before).toBeGreaterThan(peekHeight(page));
      await chooseHisaya(page);
      await settle(page);
      expect(await resultsHeight(page)).toBe(before);
      expect(await zoomOf(page)).toBe(16);
    });
  }
});
