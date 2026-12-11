import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { spot } from '../fixtures';

/**
 * 近くに並んだピンを、どれも押せること。地図にスポット名を出さず、種類を記号と色で見分けられること（2026-12-11）。
 * 初期表示の中心（栄 35.1709, 136.9084、ズーム16）に、東西へ 0.0011 度（約100m、画面で約100px）ずつ離れた3件のピンを置く。
 * 3件は種類を変える（ベンチ・トイレ・充電）。
 */
const pins = [
  { id: 'e2e-pin-left', name: '検証専用スポット1', k: -1, category: 'rest' },
  { id: 'e2e-pin-mid', name: '検証専用スポット2', k: 0, category: 'toilet' },
  {
    id: 'e2e-pin-right',
    name: '検証専用スポット3',
    k: 1,
    category: 'charging',
  },
];
const data = {
  schemaVersion: 1,
  spots: pins.map(({ id, name, k, category }) => ({
    ...spot,
    id,
    name,
    category,
    lat: 35.1709,
    lon: 136.9084 + k * 0.0011,
    fixture: false,
  })),
};

/** 6種類（期限切れ1件を含む）を横に並べたデータ。色と記号がそれぞれ違うことを見る */
const genreRow = [
  { category: 'rest', color: 'rgb(8, 121, 111)' },
  { category: 'smoking', color: 'rgb(109, 76, 65)' },
  { category: 'toilet', color: 'rgb(29, 78, 216)' },
  { category: 'charging', color: 'rgb(162, 28, 175)' },
  { category: 'cafe', color: 'rgb(180, 83, 9)' },
  { category: 'rest', color: 'rgb(95, 99, 104)', stale: true },
];
const genreData = {
  schemaVersion: 1,
  spots: genreRow.map(({ category, stale }, i) => ({
    ...spot,
    id: `e2e-genre-${i}`,
    name: `検証専用の種類${i + 1}`,
    category,
    // 期限切れは確認日も前にする（確認期限は確認日以降でないと読み込めない）
    ...(stale ? { verifiedAt: '2019-12-01', validUntil: '2020-01-01' } : {}),
    lat: 35.1709,
    lon: 136.9084 + (i - 2.5) * 0.0005,
    fixture: false,
  })),
};

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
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

const pinOf = (page: Page, id: string) =>
  page.locator(`button[data-spot-id="${id}"]`);

async function openMap(page: Page, count = 3) {
  await page.goto('/');
  test.skip(
    !(await hasWebGl(page)),
    'この Chromium では WebGL が使えず、地図を作れない経路（unavailable）になるため',
  );
  await expect(page.locator('button[data-spot-id]')).toHaveCount(count);
}

/** 地図にスポット名の文字が出ていないこと（ピンは文字を持たず、名前のラベルの要素も無い） */
async function expectNoNamesOnMap(page: Page) {
  await expect(page.locator('[data-pin-label]')).toHaveCount(0);
  const texts = await page
    .locator('button[data-spot-id]')
    .evaluateAll((els) => els.map((el) => el.textContent?.trim() ?? ''));
  expect(texts.every((text) => text === '')).toBe(true);
}

/**
 * ピンのアイコンの中心で一番上にある要素が、そのピン（の中）であること。中心の座標を返す。
 * 別の要素が隣のピンに重なって押せなくなる不具合を、押す前の状態で見つける。
 */
async function expectIconOnTop(page: Page, id: string, name: string) {
  const box = await pinOf(page, id).locator('svg').boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + box!.width / 2;
  const y = box!.y + box!.height / 2;
  const hit = await page.evaluate(
    ([px, py]) => {
      const top = document.elementFromPoint(px!, py!);
      return {
        id:
          top?.closest('[data-spot-id]')?.getAttribute('data-spot-id') ?? null,
        // 失敗したときに、何が重なっていたかを出す
        top: top?.outerHTML.slice(0, 160) ?? '(なし)',
      };
    },
    [x, y],
  );
  expect(
    hit.id,
    `${name}のアイコン（${x}, ${y}）の上に別の要素が重なっていないこと：${hit.top}`,
  ).toBe(id);
  return { x, y };
}

/** 今の表示で、3件ともアイコンの上に別の要素が重なっていないこと */
async function expectNoIconCovered(page: Page) {
  for (const { id, name } of pins) await expectIconOnTop(page, id, name);
}

/** 3件のピンを順に押し、どれもアイコンの上に別の要素が重なっておらず、詳細が開くこと */
async function expectEveryPinTappable(page: Page, useTouch: boolean) {
  for (const { id, name } of pins) {
    // 選択すると地図が動くので、毎回アイコンの位置を測り直す
    const { x, y } = await expectIconOnTop(page, id, name);
    if (useTouch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await page.getByRole('button', { name: 'スポット詳細を閉じる' }).click();
    await expect(page.getByRole('heading', { name })).toHaveCount(0);
  }
}

test('every pin of a close group can be tapped, and no spot name is drawn on the map', async ({
  page,
}, testInfo) => {
  await openMap(page);
  await expectNoNamesOnMap(page);
  await expectNoIconCovered(page);

  await expectEveryPinTappable(page, testInfo.project.name !== 'desktop');
  // 選んだ後も地図に名前は出ない（名前は詳細の見出しで出る）
  await expectNoNamesOnMap(page);

  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('the pin name button is gone, and each pin keeps its "〜を選択" name', async ({
  page,
}) => {
  await openMap(page);
  await expect(page.getByRole('button', { name: /^ピンの名前/ })).toHaveCount(
    0,
  );
  for (const { id, name } of pins) {
    await expect(pinOf(page, id)).toHaveAccessibleName(`${name}を選択`);
    await expect(pinOf(page, id)).toHaveAttribute('aria-pressed', 'false');
  }
});

test('six genres (one expired) have different colours and symbols', async ({
  page,
}) => {
  await page.route('**/api/spots', (r) => r.fulfill({ json: genreData }));
  await openMap(page, genreRow.length);
  await expectNoNamesOnMap(page);

  const seen = await page.locator('button[data-spot-id]').evaluateAll((els) =>
    els.map((el) => ({
      id: el.getAttribute('data-spot-id'),
      genre: el.getAttribute('data-pin-genre'),
      fill: getComputedStyle(el.querySelector('circle')!).fill,
      symbol: Array.from(el.querySelectorAll('svg g path'))
        .map((path) => path.getAttribute('d'))
        .join('|'),
      outline: getComputedStyle(el.querySelector('path')!).stroke,
    })),
  );
  const byId = new Map(seen.map((item) => [item.id, item]));
  genreRow.forEach(({ category, color, stale }, i) => {
    const item = byId.get(`e2e-genre-${i}`)!;
    expect(item.genre).toBe(stale ? 'stale' : category);
    expect(item.fill).toBe(color);
    // 白い外形には暗い縁取り（--text）がある
    expect(item.outline).toBe('rgb(32, 40, 43)');
  });
  expect(new Set(seen.map((item) => item.fill)).size).toBe(genreRow.length);
  expect(new Set(seen.map((item) => item.symbol)).size).toBe(genreRow.length);
});

test('the selected pin keeps its colour, grows, and gets a thicker outline', async ({
  page,
}) => {
  await openMap(page);
  const mid = pinOf(page, 'e2e-pin-mid');
  const before = await mid.evaluate((el) => ({
    fill: getComputedStyle(el.querySelector('circle')!).fill,
    stroke: parseFloat(getComputedStyle(el.querySelector('path')!).strokeWidth),
  }));
  const widthBefore = (await mid.locator('svg').boundingBox())!.width;

  // キーボードだけで選ぶ：文書の並びで隣のピンから Tab（先頭なら次のピンから Shift+Tab）で
  // 真ん中のピンへ移り、Enter で開く。ピンの並びは近い順なので、文書の並びを測る
  const order = await page
    .locator('button[data-spot-id]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-spot-id')!));
  const index = order.indexOf('e2e-pin-mid');
  await pinOf(page, order[index > 0 ? index - 1 : index + 1]!).focus();
  await page.keyboard.press(index > 0 ? 'Tab' : 'Shift+Tab');
  await expect(mid).toBeFocused();
  // フォーカスの枠が見える（global.css の :focus-visible）
  expect(
    await mid.evaluate((el) => getComputedStyle(el).outlineStyle),
  ).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: '検証専用スポット2' }),
  ).toBeVisible();
  await expect(mid).toHaveAttribute('aria-pressed', 'true');

  // 拡大のアニメーション（150ms）が終わるのを待つ
  await expect
    .poll(async () => (await mid.locator('svg').boundingBox())!.width)
    .toBeGreaterThan(widthBefore + 2);
  const after = await mid.evaluate((el) => ({
    fill: getComputedStyle(el.querySelector('circle')!).fill,
    stroke: parseFloat(getComputedStyle(el.querySelector('path')!).strokeWidth),
  }));
  expect(after.fill).toBe(before.fill);
  expect(after.stroke).toBeGreaterThan(before.stroke);
  await expectNoNamesOnMap(page);
});

test('the info panel explains the pin symbols and colours', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: '使い方・情報', exact: true }).click();
  const legend = page.getByRole('region', { name: '地図のピンの見方' });
  await expect(legend).toBeVisible();
  await expect(legend.locator('li strong')).toHaveText([
    'ベンチ・休憩スペース',
    '喫煙所',
    'トイレ',
    '充電スポット',
    'カフェ',
    '要確認',
    '利用者の投稿',
    '現在地',
  ]);
  // 見本は地図のピンと同じ色（6種類それぞれ違う）
  const fills = await legend
    .locator('svg[data-pin-genre] circle')
    .evaluateAll((els) => els.map((el) => getComputedStyle(el).fill));
  expect(fills).toHaveLength(6);
  expect(new Set(fills).size).toBe(6);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});
