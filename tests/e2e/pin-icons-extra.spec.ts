import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { spot } from '../fixtures';

/**
 * 地図のピンにスポット名を出さず、記号と色で種類を見分ける（2026-12-11）の追加確認。
 * - Space キーでも選べ、aria-pressed が選択に合わせて切り替わる
 * - hover・フォーカス・選択中も、地図上に文字が描かれない（title は残る）
 * - 凡例の見本は地図のピンと同じ記号（d）と色
 * - 指定の画面の大きさ（1280×800・390×844・320×740）で、近い3件をどれも押せる
 */
const pins = [
  { id: 'x-pin-left', name: '検証専用ピン左', k: -1, category: 'rest' },
  { id: 'x-pin-mid', name: '検証専用ピン中', k: 0, category: 'smoking' },
  { id: 'x-pin-right', name: '検証専用ピン右', k: 1, category: 'cafe' },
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

const genres = ['rest', 'smoking', 'toilet', 'charging', 'cafe'] as const;
const genreData = {
  schemaVersion: 1,
  spots: [
    ...genres.map((category, i) => ({
      ...spot,
      id: `x-genre-${category}`,
      name: `検証専用の種類${i + 1}`,
      category,
      lat: 35.1709,
      lon: 136.9084 + (i - 2.5) * 0.0005,
      fixture: false,
    })),
    {
      ...spot,
      id: 'x-genre-stale',
      name: '検証専用の期限切れ',
      category: 'toilet',
      verifiedAt: '2019-12-01',
      validUntil: '2020-01-01',
      lat: 35.1709,
      lon: 136.9084 + 2.5 * 0.0005,
      fixture: false,
    },
  ],
};

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
});

async function openMap(page: Page, count = 3) {
  await page.goto('/');
  const webgl = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
  test.skip(!webgl, 'WebGL が無い Chromium では地図を作れないため');
  await expect(page.locator('button[data-spot-id]')).toHaveCount(count);
}

const pinOf = (page: Page, id: string) =>
  page.locator(`button[data-spot-id="${id}"]`);

/** 地図の入れ物の中に、ピンのボタンから見える文字が無いこと */
async function expectNoPinText(page: Page) {
  const texts = await page
    .locator('button[data-spot-id]')
    .evaluateAll((els) =>
      els.map((el) => (el as HTMLElement).innerText.trim() + el.textContent!),
    );
  expect(texts.every((t) => t.trim() === '')).toBe(true);
  await expect(page.locator('[data-pin-label]')).toHaveCount(0);
}

test('Space selects a pin and aria-pressed follows the selection', async ({
  page,
}) => {
  await openMap(page);
  const mid = pinOf(page, 'x-pin-mid');
  const left = pinOf(page, 'x-pin-left');
  await mid.focus();
  await page.keyboard.press('Space');
  await expect(
    page.getByRole('heading', { name: '検証専用ピン中' }),
  ).toBeVisible();
  await expect(mid).toHaveAttribute('aria-pressed', 'true');
  await expect(left).toHaveAttribute('aria-pressed', 'false');
  await expectNoPinText(page);

  // 別のピンを Enter で選ぶと、前のピンは false に戻る
  await left.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: '検証専用ピン左' }),
  ).toBeVisible();
  await expect(left).toHaveAttribute('aria-pressed', 'true');
  await expect(mid).toHaveAttribute('aria-pressed', 'false');

  // 閉じると全部 false
  await page.getByRole('button', { name: 'スポット詳細を閉じる' }).click();
  for (const { id } of pins)
    await expect(pinOf(page, id)).toHaveAttribute('aria-pressed', 'false');
});

test('Tab from the page reaches a pin with a visible focus ring', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop',
    'Tab の順の確認は desktop だけで行う',
  );
  await openMap(page);
  let reached = false;
  for (let i = 0; i < 60 && !reached; i++) {
    await page.keyboard.press('Tab');
    reached = await page.evaluate(
      () => !!document.activeElement?.matches('button[data-spot-id]'),
    );
  }
  expect(reached, 'Tab だけでピンにフォーカスが移ること').toBe(true);
  const focused = page.locator('button[data-spot-id]:focus');
  const outline = await focused.evaluate((el) => {
    const s = getComputedStyle(el);
    return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
  });
  expect(outline.style).not.toBe('none');
  expect(outline.width).toBeGreaterThan(0);
  const name = (await focused.getAttribute('aria-label'))!.replace(
    /を選択$/,
    '',
  );
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name })).toBeVisible();
});

test('hovering a pin draws no text, and the tooltip title stays', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'hover は desktop だけ');
  await openMap(page);
  const mid = pinOf(page, 'x-pin-mid');
  await expect(mid).toHaveAttribute('title', '検証専用ピン中（喫煙所）');
  await mid.hover();
  await expectNoPinText(page);
  // 内側の色は hover でも種類の色のまま（赤に変えない）
  const fill = await mid.evaluate(
    (el) => getComputedStyle(el.querySelector('circle')!).fill,
  );
  expect(fill).toBe('rgb(109, 76, 65)');
});

test('legend samples use the same symbols and colours as the map pins', async ({
  page,
}) => {
  await page.route('**/api/spots', (r) => r.fulfill({ json: genreData }));
  await openMap(page, 6);
  const mapPins = await page
    .locator('button[data-spot-id]')
    .evaluateAll((els) =>
      Object.fromEntries(
        els.map((el) => [
          el.getAttribute('data-pin-genre')!,
          {
            fill: getComputedStyle(el.querySelector('circle')!).fill,
            d: Array.from(el.querySelectorAll('svg g path'))
              .map((p) => p.getAttribute('d'))
              .join('|'),
          },
        ]),
      ),
    );
  expect(Object.keys(mapPins).sort()).toEqual(
    ['cafe', 'charging', 'rest', 'smoking', 'stale', 'toilet'].sort(),
  );
  // 塗りの色は tokens.css の --pin-* の値のまま（色の指定を PinShape.module.css へ移した後も同じ）
  expect(
    Object.fromEntries(
      Object.entries(mapPins).map(([genre, { fill }]) => [genre, fill]),
    ),
  ).toEqual({
    rest: 'rgb(8, 121, 111)',
    smoking: 'rgb(109, 76, 65)',
    toilet: 'rgb(29, 78, 216)',
    charging: 'rgb(162, 28, 175)',
    cafe: 'rgb(180, 83, 9)',
    stale: 'rgb(95, 99, 104)',
  });

  await page.getByRole('button', { name: '使い方・情報', exact: true }).click();
  const legend = page.getByRole('region', { name: '地図のピンの見方' });
  await expect(legend).toBeVisible();
  const legendPins = await legend
    .locator('svg[data-pin-genre]')
    .evaluateAll((els) =>
      Object.fromEntries(
        els.map((el) => [
          el.getAttribute('data-pin-genre')!,
          {
            fill: getComputedStyle(el.querySelector('circle')!).fill,
            d: Array.from(el.querySelectorAll('g path'))
              .map((p) => p.getAttribute('d'))
              .join('|'),
          },
        ]),
      ),
    );
  expect(legendPins).toEqual(mapPins);
  // 投稿のピン・現在地の見本の色（tokens.css の --submission-pin・--user-location）
  const samples = await legend.locator('li').evaluateAll((items) =>
    items.slice(-2).map((li) => {
      const inner = li.querySelector('[aria-hidden="true"] span')!;
      const style = getComputedStyle(inner);
      return [style.borderTopColor, style.backgroundColor];
    }),
  );
  expect(samples[0]![0]).toBe('rgb(91, 63, 168)');
  expect(samples[1]![1]).toBe('rgb(26, 115, 232)');
  // 見本は読み上げない（aria-hidden）、名前は文字で伝える
  const hidden = await legend
    .locator('svg[data-pin-genre]')
    .evaluateAll((els) =>
      els.every((el) => el.closest('[aria-hidden="true"]') !== null),
    );
  expect(hidden).toBe(true);
});

for (const size of [
  { label: '1280x800', width: 1280, height: 800, touch: false },
  { label: '390x844', width: 390, height: 844, touch: true },
  { label: '320x740', width: 320, height: 740, touch: true },
]) {
  test(`close pins are all pressable at ${size.label}`, async ({
    page,
  }, testInfo) => {
    test.skip(
      (testInfo.project.name === 'desktop') === size.touch,
      'マウスは desktop、タップは mobile・narrow のプロジェクトで行う',
    );
    await page.setViewportSize({ width: size.width, height: size.height });
    await openMap(page);
    await expectNoPinText(page);
    for (const { id, name } of pins) {
      const box = (await pinOf(page, id).locator('svg').boundingBox())!;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      const hitId = await page.evaluate(
        ([px, py]) =>
          document
            .elementFromPoint(px!, py!)
            ?.closest('[data-spot-id]')
            ?.getAttribute('data-spot-id') ?? null,
        [x, y],
      );
      expect(hitId).toBe(id);
      if (size.touch) await page.touchscreen.tap(x, y);
      else await page.mouse.click(x, y);
      await expect(page.getByRole('heading', { name })).toBeVisible();
      await expectNoPinText(page);
      await page.getByRole('button', { name: 'スポット詳細を閉じる' }).click();
      await expect(page.getByRole('heading', { name })).toHaveCount(0);
    }
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page
      .getByRole('button', { name: '使い方・情報', exact: true })
      .click();
    await expect(
      page.getByRole('region', { name: '地図のピンの見方' }),
    ).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
