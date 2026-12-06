import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * 地図タイル（OpenFreeMap）が止まったときの縮退（I-18）。
 * 一覧・スポット選択・外部地図リンクが使え、警告・「地図を再読み込み」・帰属表示が見えること。
 * 外部への通信はすべて止めるか、テスト用の応答に差し替える（実タイルには繋がない）。
 */
const WARNING = '地図を読み込めません。一覧と外部地図リンクをご利用ください。';
const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8'));
/** テスト用の TileJSON に書く、スタイルが使うタイルのレイヤー（無いと MapLibre がエラーにする） */
const style = JSON.parse(readFileSync('public/map-style.json', 'utf8')) as {
  layers: { 'source-layer'?: string }[];
};
const sourceLayers = [
  ...new Set(style.layers.flatMap((layer) => layer['source-layer'] ?? [])),
].map((id) => ({ id, fields: {} }));

/** 1x1 の透明 PNG（スプライト・陰影タイルの代わり） */
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

/** タイルの取得を止める。stop() の後は、空のタイル・空のフォント等で「取れる」状態にする */
async function blockTiles(page: Page) {
  let blocked = true;
  await page.route('https://tiles.openfreemap.org/**', (route) => {
    if (blocked) return route.abort();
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
    // ベクタータイル・フォント（.pbf）は空でよい
    return route.fulfill({
      contentType: 'application/x-protobuf',
      body: Buffer.alloc(0),
    });
  });
  return {
    unblock: () => {
      blocked = false;
    },
  };
}

async function hasWebGl(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
}

/** 帰属表示。狭い画面では折りたたまれているので、開いてから確かめる */
async function expectAttribution(page: Page) {
  const attrib = page.locator('.maplibregl-ctrl-attrib');
  await expect(attrib).toBeAttached();
  const toggle = page.locator('.maplibregl-ctrl-attrib-button');
  if (
    !(await attrib.evaluate((el) =>
      el.classList.contains('maplibregl-compact-show'),
    )) &&
    (await toggle.isVisible())
  )
    await toggle.click();
  const inner = page.locator('.maplibregl-ctrl-attrib-inner');
  for (const name of [
    'OpenFreeMap',
    'OpenMapTiles',
    'OpenStreetMap contributors',
  ])
    await expect(inner.getByRole('link', { name })).toBeVisible();
  // スタイルの attribution と customAttribution が同じ文なので、1つにまとまる
  await expect(
    inner.getByRole('link', { name: 'OpenStreetMap contributors' }),
  ).toHaveCount(1);
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
});

test('tiles down: warning, reload, attribution, and the list still work', async ({
  page,
  context,
}) => {
  const tiles = await blockTiles(page);
  await page.goto('/');
  test.skip(
    !(await hasWebGl(page)),
    'この Chromium では WebGL が使えず、地図を作れない経路（unavailable）になるため',
  );

  const warning = page.getByRole('status').filter({ hasText: WARNING });
  await expect(warning).toBeVisible();
  // ボタンは status（読み上げる文）の外に置く
  const reload = page.getByRole('button', { name: '地図を再読み込み' });
  await expect(warning.getByRole('button')).toHaveCount(0);
  await expect(reload).toBeVisible();
  await expectAttribution(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // 止まったままの再読み込みでは、警告が残る
  await reload.click();
  await expect(warning).toBeVisible();

  // 一覧・スポット選択・外部地図リンク
  await page.getByRole('button', { name: 'スポット一覧を開く' }).click();
  await expect(page.getByRole('article').first()).toBeVisible();
  await page.getByRole('button', { name: '結果一覧を閉じる' }).click();
  await page.getByLabel('スポット名・場所').fill('ノリタケ');
  await page.getByRole('option', { name: /ノリタケの森/ }).click();
  await expect(
    page.getByRole('heading', { name: 'ノリタケの森' }),
  ).toBeVisible();
  const route = page.getByRole('link', { name: /徒歩ルート/ });
  await expect(route).toHaveAttribute(
    'href',
    /^https:\/\/www\.google\.com\/maps\/dir\/.*travelmode=walking/,
  );
  await context.route('https://www.google.com/maps/dir/**', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<html><body>external test</body></html>',
    }),
  );
  const popupEvent = page.waitForEvent('popup');
  await route.click();
  const popup = await popupEvent;
  expect(new URL(popup.url()).searchParams.has('origin')).toBe(false);
  await popup.close();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);

  // タイルが戻ってから再読み込みすると、警告が消える
  tiles.unblock();
  await page.getByRole('button', { name: '地図を再読み込み' }).click();
  await expect(page.getByText(WARNING)).toBeHidden({ timeout: 15_000 });
  // ボタンが消えても、フォーカスは地図の中に移る（ページの先頭に戻らない）
  expect(
    await page.evaluate(
      () =>
        !!document.activeElement?.closest('[aria-label="休憩スポットの地図"]'),
    ),
  ).toBe(true);
});

test('style file down: attribution stays and the reload button is offered', async ({
  page,
}) => {
  await blockTiles(page);
  await page.route('**/map-style.json', (r) => r.abort());
  await page.goto('/');
  test.skip(
    !(await hasWebGl(page)),
    'この Chromium では WebGL が使えず、地図を作れない経路（unavailable）になるため',
  );
  const warning = page.getByRole('status').filter({ hasText: WARNING });
  await expect(warning).toBeVisible();
  await expect(
    page.getByRole('button', { name: '地図を再読み込み' }),
  ).toBeVisible();
  // スタイルを読めなくても、customAttribution の帰属表示は出る
  await expectAttribution(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
