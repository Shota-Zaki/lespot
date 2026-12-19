import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { spots } from '../fixtures';

// 検索条件の select 3つの名前（2026-12-08）。Chrome が計算した名前を CDP（Accessibility.getFullAXTree）で読み、
// 選んでいる値が名前に混ざらないことを確かめる（Playwright の名前の計算は Chrome の計算とは別）。
// /api/spots は fixture に差し替え、地図のタイルは止める（本番には接続しない）。

const data = {
  schemaVersion: 1,
  spots: spots.map((spot, i) => ({
    ...spot,
    id: `e2e-${i}`,
    name: `検証専用スポット${i + 1}`,
    fixture: false,
  })),
};

const LABELS = ['検索する地域', 'カテゴリ', '直線距離'] as const;
const region = (page: Page) =>
  page.getByRole('region', { name: 'こだわり条件メニュー' });
const choice = (page: Page, label: string) =>
  page.getByRole('combobox', { name: label, exact: true });

async function openFilters(page: Page) {
  await page.getByRole('button', { name: /^検索条件を開く/ }).click();
  await expect(choice(page, 'カテゴリ')).toBeVisible();
}

/** 検索条件の中の select（DOM の順）の、Chrome が計算した役割と名前 */
async function chromeNames(page: Page) {
  const client = await page.context().newCDPSession(page);
  try {
    await client.send('DOM.enable');
    await client.send('Accessibility.enable');
    const { root } = await client.send('DOM.getDocument', { depth: -1 });
    const { nodeIds } = await client.send('DOM.querySelectorAll', {
      nodeId: root.nodeId,
      selector: '[aria-label="こだわり条件メニュー"] select',
    });
    const { nodes } = await client.send('Accessibility.getFullAXTree');
    const names: { role: unknown; name: unknown }[] = [];
    for (const nodeId of nodeIds) {
      const { node } = await client.send('DOM.describeNode', { nodeId });
      const ax = nodes.find(
        (item) => item.backendDOMNodeId === node.backendNodeId,
      );
      names.push({ role: ax?.role?.value, name: ax?.name?.value });
    }
    return names;
  } finally {
    await client.detach();
  }
}

const EXPECTED = LABELS.map((name) => ({ role: 'combobox', name }));

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name === 'narrow',
    'PC（desktop）とスマートフォン（mobile、390×844）の幅で確かめる',
  );
  if (testInfo.project.name === 'desktop')
    await page.setViewportSize({ width: 1280, height: 800 });
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
});

test('Chrome names each select by its label only, whatever value is chosen', async ({
  page,
}) => {
  await page.goto('/');
  await openFilters(page);
  expect(await chromeNames(page)).toEqual(EXPECTED);

  await choice(page, 'カテゴリ').selectOption('cafe');
  await choice(page, '直線距離').selectOption('500');
  await expect(choice(page, 'カテゴリ')).toHaveValue('cafe');
  await expect(choice(page, '直線距離')).toHaveValue('500');
  expect(await chromeNames(page)).toEqual(EXPECTED);

  // キーボードで値を変えても名前は変わらない
  const radius = choice(page, '直線距離');
  await radius.focus();
  await page.keyboard.press('ArrowDown');
  await expect(radius).not.toHaveValue('500');
  expect(await chromeNames(page)).toEqual(EXPECTED);
});

test.describe('with the current location', () => {
  test.use({
    geolocation: { latitude: 35.1709, longitude: 136.9084 },
    permissions: ['geolocation'],
  });

  test('keeps the area name when the area becomes 「現在地」', async ({
    page,
  }, testInfo) => {
    await page.goto('/');
    await openFilters(page);
    await region(page).getByRole('button', { name: '現在地から探す' }).click();
    // スマホ幅では、押すと検索条件の面が閉じて一覧が見える（PC 幅は開いたまま。2026-12-19）
    if (testInfo.project.name !== 'desktop') {
      await expect(region(page)).toHaveCount(0);
      await openFilters(page);
    }
    const area = choice(page, '検索する地域');
    await expect(area).toHaveValue('current');
    await expect(area.locator('option:checked')).toHaveText('現在地');
    expect(await chromeNames(page)).toEqual(EXPECTED);
  });
});

test('keeps the area name when the area becomes 「地図の表示範囲」', async ({
  page,
}) => {
  await page.goto('/');
  const withMap = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
  test.skip(!withMap, '地図を作れない環境では「このエリアを検索」が出ない');
  // 地図の部品が出るまで待つ（地図は遅れて読み込む）
  await expect(page.getByTestId('slide-zoom-control')).toBeVisible();
  // 地図を手で動かして「このエリアを検索」を押す
  const viewport = page.viewportSize()!;
  const cx = viewport.width / 2;
  const cy = viewport.height * 0.45;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 30, cy + 20, { steps: 8 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'このエリアを検索' }).click();
  await openFilters(page);
  const area = choice(page, '検索する地域');
  await expect(area).toHaveValue('map');
  await expect(area.locator('option:checked')).toHaveText('地図の表示範囲');
  expect(await chromeNames(page)).toEqual(EXPECTED);
});

test('finds each select by its label once, focuses it from the label text, and has no duplicate ids or axe violations', async ({
  page,
}) => {
  await page.goto('/');
  await openFilters(page);
  for (const label of LABELS) {
    // exact なしの getByLabel でも1件だけ取れる
    const byLabel = page.getByLabel(label);
    await expect(byLabel).toHaveCount(1);
    expect(
      await byLabel.evaluate(
        (el, other) => el === other,
        await choice(page, label).elementHandle(),
      ),
    ).toBe(true);
    // aria-labelledby でラベルの文字だけを名前にしたので、exact でも1件取れる（2026-12-09。前は0件）
    const byExactLabel = page.getByLabel(label, { exact: true });
    await expect(byExactLabel).toHaveCount(1);
    await expect(choice(page, label)).toHaveCount(1);
    expect(
      await byExactLabel.evaluate(
        (el, other) => el === other,
        await choice(page, label).elementHandle(),
      ),
    ).toBe(true);
    // ラベルの文字（select の前の、文字のある子）の真ん中を押す
    const center = await choice(page, label).evaluate((select) => {
      const text = [...select.closest('label')!.childNodes].find(
        (node) => node !== select && (node.textContent ?? '').trim() !== '',
      )!;
      const range = document.createRange();
      range.selectNodeContents(text);
      const rect = range.getBoundingClientRect();
      return {
        text: (text.textContent ?? '').trim(),
        x: rect.x + rect.width / 2,
        y: rect.y + rect.height / 2,
      };
    });
    expect(center.text).toBe(label);
    await page.mouse.click(center.x, center.y);
    await expect(choice(page, label)).toBeFocused();
  }
  const duplicated = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
    return ids.filter((id, at) => ids.indexOf(id) !== at);
  });
  expect(duplicated).toEqual([]);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('keeps the label text above its select inside the screen', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  await openFilters(page);
  const boxes = await region(page)
    .locator('select')
    .evaluateAll((selects) =>
      selects.map((select) => {
        const label = select.closest('label')!;
        // ラベルの文字（select の前の、文字のある子）の箱
        const text = [...label.childNodes].find(
          (node) => node !== select && (node.textContent ?? '').trim() !== '',
        )!;
        const range = document.createRange();
        range.selectNodeContents(text);
        const round = (rect: DOMRect) => ({
          x: Math.round(rect.x * 10) / 10,
          y: Math.round(rect.y * 10) / 10,
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        });
        return {
          label: (text.textContent ?? '').trim(),
          text: round(range.getBoundingClientRect()),
          select: round(select.getBoundingClientRect()),
          viewport: document.documentElement.clientWidth,
        };
      }),
    );
  // 位置と大きさの記録（作業記録の変更前後の比較に使う）
  if (process.env.E2E_SELECT_BOXES)
    console.log(testInfo.project.name, JSON.stringify(boxes));
  expect(boxes.map((box) => box.label)).toEqual([...LABELS]);
  for (const box of boxes) {
    expect(box.text.y + box.text.height).toBeLessThanOrEqual(box.select.y + 1);
    expect(box.select.x).toBeGreaterThanOrEqual(0);
    expect(box.select.x + box.select.width).toBeLessThanOrEqual(box.viewport);
  }
});
