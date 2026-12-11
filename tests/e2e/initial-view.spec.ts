import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { spot } from '../fixtures';

/**
 * 初期表示（2026-12-11 決定、design.md の Initial viewport）。
 * 起点（栄、または許可したときの現在地）を画面の中心にしたまま、近い順5件のピンが見える所までだけズームを下げる。
 * 最大16・最小13。共有URLのスポット・絞り込みの変更・利用者が先に動かした地図では合わせない。
 * タイルはテスト用の空のタイルを返す（地図の警告が出ないように）。
 */
type Point = { lat: number; lon: number };
type DataSpot = Point & { id: string; name: string };
const published = JSON.parse(
  readFileSync('data/bootstrap-spots.json', 'utf8'),
) as { schemaVersion: number; spots: DataSpot[] };
const SAKAE = { lat: 35.1709, lon: 136.9084 };
const HISAYA = { lat: 35.1746, lon: 136.9083 };
/** 栄から近い順の5件（公開データ） */
const NEAREST_FROM_SAKAE = [
  'osm-bench-5291422940',
  'osm-bench-5291422930',
  'osm-bench-10559301648',
  'osm-bench-10559301646',
  'shirakawa-science-museum-bench',
];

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

test.beforeEach(async ({ page }) => {
  // スポットの確認期限（validUntil）が実行日で変わらないよう、日付を固定する
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await serveEmptyTiles(page);
  await page.route('**/api/spots', (r) => r.fulfill({ json: published }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
});

async function hasWebGl(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
}

async function open(page: Page, path = '/') {
  await page.goto(path);
  test.skip(
    !(await hasWebGl(page)),
    'この Chromium では WebGL が使えず、地図を作れない経路（unavailable）になるため',
  );
  await expect(page.locator('button[data-spot-id]').first()).toBeAttached();
}

const zoomOf = async (page: Page) =>
  Number(await page.locator('[data-zoom]').getAttribute('data-zoom'));

/** 地図の動きが止まるまで待つ（data-zoom とピンの位置が2回続けて同じ） */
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

interface PinOnScreen {
  id: string;
  /** svg の箱の中心 */
  x: number;
  y: number;
  /** 「画面に入るピン」：svg の箱が画面の内側に全部あり、svg の中心で一番上がスポットのピン */
  onScreen: boolean;
  why: string;
}

async function pinsOnScreen(page: Page): Promise<PinOnScreen[]> {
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
        // 失敗したときに、どこにあり何が重なっていたかを出す
        why: `${Math.round(r.left)},${Math.round(r.top)}-${Math.round(r.right)},${Math.round(r.bottom)} ${top?.outerHTML.slice(0, 120) ?? '(画面外)'}`,
      };
    }),
  );
}

function expectAllOnScreen(pins: PinOnScreen[], ids: string[]) {
  const missing = pins.filter((p) => ids.includes(p.id) && !p.onScreen);
  expect(
    missing.map((p) => `${p.id} ${p.why}`),
    '近い順のピンがすべて画面に入ること',
  ).toEqual([]);
  expect(pins.filter((p) => ids.includes(p.id))).toHaveLength(ids.length);
}

/** Web メルカトル（ズーム0、0〜1） */
function project({ lat, lon }: Point) {
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: (lon + 180) / 360,
    y: 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI),
  };
}
function unproject({ x, y }: { x: number; y: number }): Point {
  const lon = x * 360 - 180;
  const n = Math.PI - 2 * Math.PI * y;
  return {
    lat: (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))),
    lon,
  };
}

/**
 * 画面の中心（地図の入れ物の中心）の緯度経度を、ピン2件以上の位置から求める（画面の外のピンも位置は持つ）。
 * ピンの svg の中心は地点より 4px 上。data-zoom の丸めに左右されないよう、縮尺もピンから求める
 */
async function screenCenter(page: Page, spots: DataSpot[], ids: string[]) {
  const pins = (await pinsOnScreen(page)).filter((p) => ids.includes(p.id));
  expect(pins.length).toBeGreaterThanOrEqual(2);
  const box = (await page.locator('[data-zoom]').boundingBox())!;
  const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const at = pins.map((p) => ({
    screen: { x: p.x, y: p.y + 4 },
    world: project(spots.find((s) => s.id === p.id)!),
  }));
  // いちばん離れた2件から縮尺（ズーム0の座標1あたりの px）を求める
  let scale = 0;
  for (const a of at)
    for (const b of at) {
      const dw = Math.hypot(a.world.x - b.world.x, a.world.y - b.world.y);
      const ds = Math.hypot(a.screen.x - b.screen.x, a.screen.y - b.screen.y);
      if (dw > 0 && ds / dw > 0 && dw > 1e-6) scale = Math.max(scale, ds / dw);
    }
  expect(scale).toBeGreaterThan(0);
  const sum = at.reduce(
    (acc, p) => ({
      x: acc.x + p.world.x - (p.screen.x - c.x) / scale,
      y: acc.y + p.world.y - (p.screen.y - c.y) / scale,
    }),
    { x: 0, y: 0 },
  );
  return unproject({ x: sum.x / at.length, y: sum.y / at.length });
}

function expectNear(actual: Point, expected: Point) {
  expect(Math.abs(actual.lat - expected.lat)).toBeLessThanOrEqual(0.0005);
  expect(Math.abs(actual.lon - expected.lon)).toBeLessThanOrEqual(0.0005);
}

/** 直線距離（m）で近い順に n 件 */
function nearest(spots: DataSpot[], from: Point, n = 5): string[] {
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
  return [...spots]
    .filter((s) => meters(s) <= 3000)
    .sort((a, b) => meters(a) - meters(b))
    .slice(0, n)
    .map((s) => s.id);
}

async function expectAccessible(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

const searchHere = (page: Page) =>
  page.getByRole('button', { name: 'このエリアを検索' });

/**
 * 位置情報を許可しないと出る知らせ（数秒で自動で消える）を閉じる。
 * 一時的な知らせなので、合わせ込みの余白では避けない（スマホ幅では近いピンに重なることがある）
 */
async function closeGeoNotice(page: Page) {
  const notice = page
    .getByRole('status')
    .filter({ hasText: '位置情報が許可されていません' });
  await expect(notice.first()).toBeVisible();
  const close = page.getByRole('button', { name: '通知を閉じる' });
  await close.click();
  await expect(close).toHaveCount(0);
}

test('位置情報なしの公開データでは、栄を中心のまま近い順5件が入るまでズームを下げる', async ({
  page,
}) => {
  await open(page);
  await expect.poll(() => zoomOf(page)).toBeLessThan(16);
  await closeGeoNotice(page);
  await settle(page);
  const zoom = await zoomOf(page);
  expect(zoom).toBeGreaterThanOrEqual(13);
  expect(zoom).toBeLessThan(16);
  const pins = await pinsOnScreen(page);
  expectAllOnScreen(pins, NEAREST_FROM_SAKAE);
  const shown = pins.filter((p) => p.onScreen).length;
  expect(shown).toBeGreaterThanOrEqual(5);
  test.info().annotations.push({
    type: 'initial-view',
    description: `zoom=${zoom} 画面に入るピン=${shown}`,
  });
  expectNear(
    await screenCenter(page, published.spots, NEAREST_FROM_SAKAE),
    SAKAE,
  );
  await expect(searchHere(page)).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: /スポット一覧を開く/ }),
  ).toHaveAttribute('aria-label', /（24件）/);
  await expectAccessible(page);
});

test('近くにピンがあれば16のまま、3km以内に無いデータでも16のまま、読み込みの失敗でも16のまま', async ({
  page,
}, testInfo) => {
  // 栄の中心と約100m 以内だけ（pin-overlap.spec.ts と同じ並び）
  const close = {
    schemaVersion: 1,
    spots: [-1, 0, 1].map((k) => ({
      ...spot,
      id: `e2e-close-${k + 1}`,
      name: `検証専用スポット${k + 2}`,
      lat: SAKAE.lat,
      lon: SAKAE.lon + k * 0.0011,
      fixture: false,
    })),
  };
  await page.route('**/api/spots', (r) => r.fulfill({ json: close }));
  await open(page);
  await expect(page.locator('button[data-spot-id]')).toHaveCount(3);
  await settle(page);
  if (testInfo.project.name === 'narrow') {
    // 幅320では、栄から東へ約100m のピンがズーム16だと右のズームのつまみに掛かるので、少しだけ下げる
    expect(await zoomOf(page)).toBeGreaterThanOrEqual(15.5);
    await closeGeoNotice(page);
    expectAllOnScreen(
      await pinsOnScreen(page),
      close.spots.map((s) => s.id),
    );
  } else {
    expect(await zoomOf(page)).toBe(16);
  }
  expectNear(
    await screenCenter(
      page,
      close.spots,
      close.spots.map((s) => s.id),
    ),
    SAKAE,
  );

  // 3km 以内に無い（栄の南 約5.5km。ピンは1件も出ない）。
  // 地図の読み込みと一覧の件数（0件）を待ってから見る（合わせ込みは件数が出るのと同じ描画で行う）
  const far = {
    schemaVersion: 1,
    spots: [
      {
        ...spot,
        id: 'e2e-far',
        // 名前に「架空」「テスト用」が入ると公開データとして読み込めない
        name: '検証専用の遠いスポット',
        lat: 35.1215,
        lon: 136.9084,
        fixture: false,
      },
    ],
  };
  await page.unroute('**/api/spots');
  await page.route('**/api/spots', (r) => r.fulfill({ json: far }));
  await page.goto('/');
  await expect(page.locator('[data-map-state="loaded"]')).toBeAttached();
  await expect(
    page.getByRole('button', { name: /スポット一覧を開く/ }),
  ).toHaveAttribute('aria-label', 'スポット一覧を開く（0件）');
  expect(await zoomOf(page)).toBe(16);

  // 読み込みの失敗
  await page.unroute('**/api/spots');
  await page.route('**/api/spots', (r) => r.fulfill({ status: 500 }));
  await page.goto('/');
  await expect(page.locator('[data-map-state="loaded"]')).toBeAttached();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(
    page.getByRole('button', { name: /スポット一覧を開く/ }),
  ).toHaveAttribute('aria-label', 'スポット一覧を開く');
  expect(await zoomOf(page)).toBe(16);
});

test.describe('現在地を許可したとき', () => {
  const HERE = { lat: 35.17, lon: 136.8975 };
  test.use({
    geolocation: { latitude: HERE.lat, longitude: HERE.lon },
    permissions: ['geolocation'],
  });

  test('現在地を中心に近い順5件が入り、座標を URL・ストレージに書かない', async ({
    page,
  }) => {
    await open(page);
    const me = page.getByRole('img', { name: '現在地' });
    await expect(me).toBeAttached();
    await settle(page);
    const zoom = await zoomOf(page);
    expect(zoom).toBeGreaterThanOrEqual(13);
    expect(zoom).toBeLessThanOrEqual(16);
    // 現在地の印が画面の中心（±2px）
    const dot = (await me.boundingBox())!;
    const box = (await page.locator('[data-zoom]').boundingBox())!;
    expect(
      Math.abs(dot.x + dot.width / 2 - (box.x + box.width / 2)),
    ).toBeLessThanOrEqual(2);
    expect(
      Math.abs(dot.y + dot.height / 2 - (box.y + box.height / 2)),
    ).toBeLessThanOrEqual(2);
    const ids = nearest(published.spots, HERE);
    expect(ids).toHaveLength(5);
    const pins = await pinsOnScreen(page);
    expectAllOnScreen(pins, ids);
    test.info().annotations.push({
      type: 'located-view',
      description: `zoom=${zoom} 画面に入るピン=${pins.filter((p) => p.onScreen).length}`,
    });
    await expectAccessible(page);

    // 現在地の緯度・経度を URL・ストレージに書かない
    const stored = await page.evaluate(() => {
      const dump = (s: Storage) =>
        Array.from({ length: s.length }, (_, i) => {
          const key = s.key(i)!;
          return `${key}=${s.getItem(key)}`;
        }).join('\n');
      return [location.href, dump(localStorage), dump(sessionStorage)].join(
        '\n',
      );
    });
    for (const text of ['35.17', '136.8975', '136.897'])
      expect(stored).not.toContain(text);
  });
});

test.describe('現在地の近くにスポットが無いとき', () => {
  test.use({
    geolocation: { latitude: 34.95, longitude: 137.17 },
    permissions: ['geolocation'],
  });
  test('ズーム16のまま', async ({ page }) => {
    await page.goto('/');
    test.skip(!(await hasWebGl(page)), 'WebGL が使えない');
    await expect(page.locator('[data-map-state="loaded"]')).toBeAttached();
    const me = page.getByRole('img', { name: '現在地' });
    await expect(me).toBeAttached();
    await expect(
      page.getByRole('button', { name: /スポット一覧を開く/ }),
    ).toHaveAttribute('aria-label', 'スポット一覧を開く（0件）');
    // 現在地への移動（flyTo）が終わり、現在地の印が画面の中心に来てから見る
    const map = (await page.locator('[data-zoom]').boundingBox())!;
    await expect
      .poll(async () => {
        const dot = (await me.boundingBox())!;
        return Math.round(
          Math.hypot(
            dot.x + dot.width / 2 - (map.x + map.width / 2),
            dot.y + dot.height / 2 - (map.y + map.height / 2),
          ),
        );
      })
      .toBeLessThanOrEqual(2);
    expect(await zoomOf(page)).toBe(16);
  });
});

test('共有URLのスポットはズーム16で開き、無いスポットならふつうの合わせ込みをする', async ({
  page,
}) => {
  await open(page, '/?spot=noritake-garden');
  await expect(
    page.getByRole('heading', { name: 'ノリタケの森', level: 2 }),
  ).toBeVisible();
  await settle(page);
  expect(await zoomOf(page)).toBe(16);
  expect(new URL(page.url()).search).toBe('?spot=noritake-garden');

  await page.goto('/?spot=does-not-exist');
  await expect(
    page.getByRole('status').filter({
      hasText: '共有されたスポットが見つかりませんでした',
    }),
  ).toBeVisible();
  await expect.poll(() => zoomOf(page)).toBeLessThan(16);
  await settle(page);
  expect(await zoomOf(page)).toBeGreaterThanOrEqual(13);
  expectAllOnScreen(await pinsOnScreen(page), NEAREST_FROM_SAKAE);
});

test('読み込みの前に地図を動かしていたら、読み込みの後も地図を動かさない', async ({
  page,
}) => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.unroute('**/api/spots');
  await page.route('**/api/spots', async (r) => {
    await gate;
    await r.fulfill({ json: published });
  });
  await page.goto('/');
  test.skip(!(await hasWebGl(page)), 'WebGL が使えない');
  await expect(page.locator('[data-map-state="loaded"]')).toBeAttached();
  const viewport = page.viewportSize()!;
  const cx = viewport.width / 2;
  const cy = viewport.height * 0.45;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 60, cy + 40, { steps: 8 });
  await page.mouse.up();
  await expect(searchHere(page)).toBeVisible();
  const before = await zoomOf(page);
  release();
  await expect(page.locator('button[data-spot-id]').first()).toBeAttached();
  await page.waitForTimeout(800);
  expect(await zoomOf(page)).toBe(before);
  expect(before).toBe(16);
  await expect(searchHere(page)).toBeVisible();
});

test('合わせ込みの後に絞り込みを変えても、地図の中心とズームは変わらない', async ({
  page,
}) => {
  await open(page);
  await expect.poll(() => zoomOf(page)).toBeLessThan(16);
  await settle(page);
  const zoom = await zoomOf(page);
  const all = published.spots.map((s) => s.id);
  const before = await screenCenter(page, published.spots, all);
  const expectSameCamera = async () => {
    await page.waitForTimeout(500);
    expect(await zoomOf(page)).toBe(zoom);
    expectNear(await screenCenter(page, published.spots, all), before);
  };

  // ワンタップの絞り込み（押す・外す）
  const free = page
    .getByRole('group', { name: 'ワンタップ絞り込み' })
    .getByRole('button', { name: '無料' });
  await free.click();
  await expect(free).toHaveAttribute('aria-pressed', 'true');
  await expectSameCamera();
  await free.click();
  await expect(free).toHaveAttribute('aria-pressed', 'false');
  await expectSameCamera();

  // 検索条件のカテゴリ
  await page.getByRole('button', { name: /^検索条件を開く/ }).click();
  await page.getByLabel('カテゴリ', { exact: true }).selectOption('rest');
  await page.getByRole('button', { name: /^検索条件を閉じる/ }).click();
  await expectSameCamera();
});

test('地域「久屋大通」を選ぶと、開いた一覧を閉じなくても、久屋大通を中心に近い順5件が一覧に隠れずに入る', async ({
  page,
}) => {
  await open(page);
  await expect.poll(() => zoomOf(page)).toBeLessThan(16);
  await page.getByRole('button', { name: /^検索条件を開く/ }).click();
  await page.getByLabel('検索する地域').selectOption('hisaya');
  await page.getByRole('button', { name: /^検索条件を閉じる/ }).click();
  // 地域を選ぶと一覧が開く（スマホ幅は小さい表示）。閉じずに見る
  await expect(page.locator('#results')).toBeVisible();
  await settle(page);
  const zoom = await zoomOf(page);
  expect(zoom).toBeGreaterThanOrEqual(13);
  expect(zoom).toBeLessThanOrEqual(16);
  const ids = nearest(published.spots, HISAYA);
  expectAllOnScreen(await pinsOnScreen(page), ids);
  expectNear(await screenCenter(page, published.spots, ids), HISAYA);
});

test('合成データ150件（栄から3km以内）でも、近い順5件が入る', async ({
  page,
}) => {
  // 決まった並びの擬似乱数（実行ごとに同じ点）
  let seed = 20261211;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const many = {
    schemaVersion: 1,
    spots: Array.from({ length: 150 }, (_, i) => {
      const r = 2900 * Math.sqrt(random());
      const angle = random() * 2 * Math.PI;
      return {
        ...spot,
        id: `e2e-many-${i}`,
        name: `検証専用の合成スポット${i + 1}`,
        lat: SAKAE.lat + (r * Math.sin(angle)) / 111320,
        lon:
          SAKAE.lon +
          (r * Math.cos(angle)) /
            (111320 * Math.cos((SAKAE.lat * Math.PI) / 180)),
        fixture: false,
      };
    }),
  };
  await page.unroute('**/api/spots');
  await page.route('**/api/spots', (r) => r.fulfill({ json: many }));
  const started = Date.now();
  await open(page);
  await expect(page.locator('[data-map-state="loaded"]')).toBeAttached();
  const loadedMs = Date.now() - started;
  await closeGeoNotice(page);
  await settle(page);
  const zoom = await zoomOf(page);
  expect(zoom).toBeGreaterThanOrEqual(13);
  expect(zoom).toBeLessThanOrEqual(16);
  expectAllOnScreen(await pinsOnScreen(page), nearest(many.spots, SAKAE));
  test.info().annotations.push({
    type: 'synthetic-150',
    description: `zoom=${zoom} loaded=${loadedMs}ms`,
  });
});
