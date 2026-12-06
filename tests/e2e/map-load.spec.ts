import { readFileSync } from 'node:fs';
import { test, expect, type Page, type Request } from '@playwright/test';
import { spots } from '../fixtures';

/**
 * 地図の初回表示（I-19）。index.html の先読みタグ、スタイルと TileJSON を1回ずつだけ取ること、
 * 地図の load、ピン・検索・帰属表示が変わらず動くこと、CSP の違反が無いことを確かめる。
 * 実タイルには繋がない（map-degraded.spec.ts と同じ、テスト用の TileJSON と空のタイル）。
 */
const data = {
  schemaVersion: 1,
  spots: spots.map((spot, i) => ({
    ...spot,
    id: `e2e-${i}`,
    name: `検証専用スポット${i + 1}`,
    fixture: false,
  })),
};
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
/** 本番と同じ CSP（public/_headers）。vite preview は付けないので、テストで画面に付ける */
const CSP = /Content-Security-Policy:\s*(.+)/
  .exec(readFileSync('public/_headers', 'utf8'))![1]!
  .trim();

async function serveMap(page: Page) {
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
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
  await page.route(
    (url) => url.pathname === '/',
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), 'content-security-policy': CSP },
      });
    },
  );
  await page.addInitScript(() => {
    const w = window as unknown as { __cspViolations: CspViolation[] };
    w.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) =>
      w.__cspViolations.push({
        directive: e.violatedDirective,
        blockedURI: e.blockedURI,
        sourceFile: e.sourceFile,
        text: `${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}:${e.columnNumber} ${e.sample}`,
      }),
    );
  });
}

async function hasWebGl(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
}

test('index.html preconnects to the tile host only, without preloading the map', async ({
  request,
}) => {
  const html = await (await request.get('/')).text();
  const links = [...html.matchAll(/<link [^>]*>/g)].map((m) => m[0]);
  const preconnect = links.filter((l) => l.includes('rel="preconnect"'));
  expect(preconnect).toHaveLength(1);
  expect(preconnect[0]).toContain('href="https://tiles.openfreemap.org"');
  expect(preconnect[0]).toContain('crossorigin');
  // 地図チャンクの先読みと、スタイル・TileJSON の preload は、計測で操作できるまでが遅くなる、
  // または効果が無かったので入れない（docs/worklog/2026-12-06-zaki-map-performance.md）
  expect(links.filter((l) => /\/assets\/(maplibre|MapView)-/.test(l))).toEqual(
    [],
  );
  expect(links.filter((l) => l.includes('as="fetch"'))).toEqual([]);
  // 外部オリジンへのタグは OpenFreeMap だけ
  for (const link of links) {
    const href = /href="([^"]+)"/.exec(link)?.[1] ?? '';
    expect(
      href.startsWith('/') || href === 'https://tiles.openfreemap.org',
    ).toBe(true);
  }
  // 管理画面には入れない
  const admin = await (await request.get('/admin.html')).text();
  expect(admin).not.toContain('tiles.openfreemap.org');
  expect(admin).not.toContain('/assets/maplibre-');
});

interface CspViolation {
  directive: string;
  blockedURI: string;
  sourceFile: string;
  text: string;
}

/** 自サイトの /assets/ のスクリプト（ビルドした JS）か */
function fromOwnAssets(page: Page, url: string): boolean {
  try {
    const u = new URL(url);
    return (
      u.origin === new URL(page.url()).origin &&
      u.pathname.startsWith('/assets/')
    );
  } catch {
    return false;
  }
}

/**
 * 1回の読み込みでの CSP の違反。zod（v4）は起動時に `Function('')` が使えるかを try で確かめるため、
 * 'unsafe-eval' を許さない CSP では script-src eval の報告が1件出る（本番も同じ。動作は変わらない）。
 * 除くのは、自サイトの /assets/ から出た eval の1件だけ。それ以外（接続先・画像・worker・スクリプトの URL、
 * 2件目以降や別の出どころの eval）の違反が無いことを確かめる。
 */
async function cspViolations(page: Page): Promise<string[]> {
  const all = await page.evaluate(
    () =>
      (window as unknown as { __cspViolations: CspViolation[] })
        .__cspViolations,
  );
  const allowed = all.filter(
    (v) =>
      v.directive === 'script-src' &&
      v.blockedURI === 'eval' &&
      fromOwnAssets(page, v.sourceFile),
  );
  expect(allowed.length).toBeLessThanOrEqual(1);
  return all.filter((v) => !allowed.includes(v)).map((v) => v.text);
}

test('the map loads once, pins and search keep working, attribution and CSP are intact', async ({
  page,
}) => {
  // コンソールの CSP の報告。上と同じく、自サイトの /assets/ から出た eval の1件（1回の読み込みで）だけ除く
  let consoleCsp: string[] = [];
  let consoleEval: string[] = [];
  page.on('console', (msg) => {
    if (!/Content Security Policy/i.test(msg.text())) return;
    if (
      /unsafe-eval/.test(msg.text()) &&
      fromOwnAssets(page, msg.location().url)
    )
      consoleEval.push(msg.text());
    else consoleCsp.push(`${msg.text()} ${msg.location().url}`);
  });
  const expectNoConsoleCsp = () => {
    expect(consoleCsp).toEqual([]);
    expect(consoleEval.length).toBeLessThanOrEqual(1);
    consoleCsp = [];
    consoleEval = [];
  };
  const requests: Request[] = [];
  page.on('request', (r) => requests.push(r));
  await serveMap(page);
  await page.goto('/');
  test.skip(
    !(await hasWebGl(page)),
    'この Chromium では WebGL が使えず、地図を作れない経路（unavailable）になるため',
  );

  await expect(page.locator('[data-map-state="loaded"]')).toBeAttached({
    timeout: 20_000,
  });
  expect(
    await page.evaluate(
      () => performance.getEntriesByName('lespot:map-load').length,
    ),
  ).toBe(1);
  const count = (test: (url: URL) => boolean) =>
    requests.filter((r) => test(new URL(r.url()))).length;
  expect(count((u) => u.pathname === '/map-style.json')).toBe(1);
  expect(
    count(
      (u) => u.hostname === 'tiles.openfreemap.org' && u.pathname === '/planet',
    ),
  ).toBe(1);

  // 帰属表示（狭い画面では折りたたまれているので開いてから）
  const attrib = page.locator('.maplibregl-ctrl-attrib');
  const toggle = page.locator('.maplibregl-ctrl-attrib-button');
  if (
    !(await attrib.evaluate((el) =>
      el.classList.contains('maplibregl-compact-show'),
    )) &&
    (await toggle.isVisible())
  )
    await toggle.click();
  await expect(
    page
      .locator('.maplibregl-ctrl-attrib-inner')
      .getByRole('link', { name: 'OpenStreetMap contributors' }),
  ).toHaveCount(1);

  // ピンが出て、選べる
  const pins = page.locator('button[data-spot-id]');
  await expect(pins.first()).toBeAttached();
  expect(await pins.count()).toBeGreaterThan(1);
  await page
    .getByRole('button', { name: '検証専用スポット2を選択' })
    .dispatchEvent('click');
  await expect(
    page.getByRole('heading', { name: '検証専用スポット2' }),
  ).toBeVisible();
  expect(await cspViolations(page)).toEqual([]);
  expectNoConsoleCsp();

  // 検索条件でピンの数が変わる（開いたパネルを閉じるため読み直す）
  await page.goto('/');
  await expect(page.locator('[data-map-state="loaded"]')).toBeAttached({
    timeout: 20_000,
  });
  await page.getByRole('button', { name: '検索条件を開く' }).click();
  await page
    .getByRole('combobox', { name: 'カテゴリ', exact: true })
    .selectOption('cafe');
  await page.getByRole('button', { name: /この条件で探す/ }).click();
  await expect(pins).toHaveCount(1);

  expect(await cspViolations(page)).toEqual([]);
  expectNoConsoleCsp();
});
