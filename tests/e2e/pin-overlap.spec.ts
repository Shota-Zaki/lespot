import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { spot } from '../fixtures';

/**
 * 近くに並んだピンを、どれも押せること。
 * 名前（ラベル）が隣のピンのアイコンに重なって、そのピンを押せなくなる不具合の再発を防ぐ。
 * 初期表示の中心（栄 35.1709, 136.9084、ズーム16）に、東西へ 0.0011 度（約100m、画面で約100px）ずつ離れた3件のピンを置く。名前（約125px）は隣のピンに届く。
 */
const pins = [
  { id: 'e2e-pin-left', name: '検証専用スポット1', k: -1 },
  { id: 'e2e-pin-mid', name: '検証専用スポット2', k: 0 },
  { id: 'e2e-pin-right', name: '検証専用スポット3', k: 1 },
];
const data = {
  schemaVersion: 1,
  spots: pins.map(({ id, name, k }) => ({
    ...spot,
    id,
    name,
    lat: 35.1709,
    lon: 136.9084 + k * 0.0011,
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
const labelOf = (page: Page, id: string) =>
  pinOf(page, id).locator('[data-pin-label]');

async function openMap(page: Page) {
  await page.goto('/');
  test.skip(
    !(await hasWebGl(page)),
    'この Chromium では WebGL が使えず、地図を作れない経路（unavailable）になるため',
  );
  await expect(page.locator('button[data-spot-id]')).toHaveCount(3);
}

/**
 * ピンのアイコンの中心で一番上にある要素が、そのピン（の中）であること。中心の座標を返す。
 * 名前が隣のピンに重なって押せなくなる不具合を、押す前の状態で見つける。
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

/** 今の表示で、3件ともアイコンの上に別の要素（名前など）が重なっていないこと */
async function expectNoIconCovered(page: Page) {
  for (const { id, name } of pins) await expectIconOnTop(page, id, name);
}

/** 3件のピンを順に押し、どれもアイコンの上に別の要素が重なっておらず、詳細が開くこと */
async function expectEveryPinTappable(
  page: Page,
  useTouch: boolean,
  afterOpen?: (id: string) => Promise<void>,
) {
  for (const { id, name } of pins) {
    // 選択すると地図が動くので、毎回アイコンの位置を測り直す
    const { x, y } = await expectIconOnTop(page, id, name);
    if (useTouch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await afterOpen?.(id);
    await page.getByRole('button', { name: 'スポット詳細を閉じる' }).click();
    await expect(page.getByRole('heading', { name })).toHaveCount(0);
  }
}

test('every pin of a close group can be tapped, and no label covers a neighbouring pin', async ({
  page,
}, testInfo) => {
  await openMap(page);

  // 真ん中のピンの名前は左右とも隣のピンに重なるので隠す
  await expect(page.locator('[data-pin-names]')).toHaveAttribute(
    'data-pin-names',
    'auto',
  );
  await expect
    .poll(() => pinOf(page, 'e2e-pin-mid').getAttribute('data-label-side'))
    .toBe('hidden');
  await expect(labelOf(page, 'e2e-pin-mid')).toBeHidden();
  await expectNoIconCovered(page);

  await expectEveryPinTappable(page, testInfo.project.name !== 'desktop');

  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('the pin name button switches to "all" (every name shown, pins still tappable) and "none"', async ({
  page,
}, testInfo) => {
  await openMap(page);
  const useTouch = testInfo.project.name !== 'desktop';

  // 1回押す：すべて表示。重なる名前も出るが、名前は押せないのでピンは押せる
  const toggle = page.getByRole('button', { name: /^ピンの名前：/ });
  await expect(toggle).toHaveText('名前：自動');
  await toggle.click();
  await expect(toggle).toHaveAccessibleName(
    'ピンの名前：すべて表示。押すと 名前なし',
  );
  await expect(page.locator('[data-pin-names]')).toHaveAttribute(
    'data-pin-names',
    'all',
  );
  for (const { id } of pins) await expect(labelOf(page, id)).toBeVisible();
  // 押す前の状態で、重なった名前が隣のピンのアイコンを覆っていないこと（名前は押せない）
  await expectNoIconCovered(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await expectEveryPinTappable(page, useTouch);

  // ピンを押すと地図がそのピンへ動くので、読み込み直して位置を戻す。
  // 名前の出し方は保存しないので、読み込み直すと「自動」に戻る
  await openMap(page);
  await expect(toggle).toHaveText('名前：自動');

  // 2回押す：名前なし。選択中のピンの名前だけ出る
  await toggle.click();
  await expect(toggle).toHaveText('名前：すべて');
  await toggle.click();
  await expect(toggle).toHaveText('名前：なし');
  await expect(page.locator('[data-pin-names]')).toHaveAttribute(
    'data-pin-names',
    'none',
  );
  // 押したボタンの上にマウスが残るので、ピンから離してから確かめる
  if (!useTouch) await page.mouse.move(5, 300);
  for (const { id } of pins) await expect(labelOf(page, id)).toBeHidden();
  await expectNoIconCovered(page);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await expectEveryPinTappable(page, useTouch, async (id) => {
    await expect(labelOf(page, id)).toBeVisible();
  });

  // もう1回押すと、最初の「自動」に戻る
  await toggle.click();
  await expect(toggle).toHaveText('名前：自動');
});

/** 2つの箱が重なるか（接するだけは重ならない） */
function intersects(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

/** ピンの名前のボタンが、ほかの操作（検索欄とカテゴリの列・右の列・「このエリアを検索」）に重ならないこと */
async function expectToggleClearOfControls(page: Page) {
  const toggleBox = (await page
    .getByRole('button', { name: /^ピンの名前：/ })
    .boundingBox())!;
  const others = [
    // 検索欄とカテゴリの列（ワンタップ絞り込み）は、この入れ物の中にある
    page.getByRole('region', { name: 'スポット検索' }),
    page.getByRole('button', { name: 'アカウント', exact: true }),
    page.getByRole('button', { name: '使い方・情報', exact: true }),
    page.getByRole('button', { name: /^スポット一覧を開く/ }),
    page.getByRole('button', { name: 'このエリアを検索' }),
  ];
  for (const other of others) {
    if (!(await other.isVisible())) continue;
    const box = (await other.boundingBox())!;
    expect(
      intersects(toggleBox, box),
      `ピンの名前のボタン ${JSON.stringify(toggleBox)} が ${other} ${JSON.stringify(box)} に重ならないこと`,
    ).toBe(false);
  }
}

/** 一番上にあるのがピンの名前のボタンか。違えば、一番上の要素を返す（失敗の理由が分かるように） */
async function toggleOnTop(page: Page) {
  const box = (await page
    .getByRole('button', { name: /^ピンの名前：/ })
    .boundingBox())!;
  return page.evaluate(
    ([x, y]) => {
      const top = document.elementFromPoint(x!, y!);
      return top?.closest('[data-pin-name-mode]')
        ? true
        : (top?.outerHTML.slice(0, 200) ?? '(なし)');
    },
    [box.x + box.width / 2, box.y + box.height / 2],
  );
}

/** 起動時の位置情報の通知（App のトースト。しばらく出て閉じられる）を閉じる。地図の操作の確認の邪魔になるため */
async function dismissToast(page: Page) {
  const close = page.getByRole('button', { name: '通知を閉じる' });
  if (await close.isVisible()) await close.click();
  await expect(close).toHaveCount(0);
}

test('the pin name button stays reachable with the result list open (PC) or minimised (mobile), clear of other controls', async ({
  page,
}, testInfo) => {
  await openMap(page);
  await dismissToast(page);
  const toggle = page.getByRole('button', { name: /^ピンの名前：/ });
  expect(await toggleOnTop(page)).toBe(true);
  await expectToggleClearOfControls(page);

  // 地図を手で動かすと出る「このエリアを検索」とも重ならないこと
  const map = page.getByLabel('休憩スポットの地図').last();
  const mapBox = (await map.boundingBox())!;
  const cx = mapBox.x + mapBox.width / 2;
  const cy = mapBox.y + mapBox.height * 0.7;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 40, cy + 30, { steps: 8 });
  await page.mouse.up();
  await expect(
    page.getByRole('button', { name: 'このエリアを検索' }),
  ).toBeVisible();
  await expectToggleClearOfControls(page);

  await page.getByRole('button', { name: /^スポット一覧を開く/ }).click();
  await expect(page.locator('#results')).toBeVisible();
  if (testInfo.project.name !== 'desktop') {
    // 一覧を下へ引いて、小さい表示（peek）にする
    const grip = (await page
      .getByRole('button', { name: 'シートを拡大または縮小' })
      .boundingBox())!;
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 200, { steps: 5 });
    await page.mouse.up();
    await expect
      .poll(async () => (await page.locator('#results').boundingBox())!.height)
      .toBeLessThan(200);
  }
  expect(await toggleOnTop(page)).toBe(true);
  await toggle.click();
  await expect(toggle).toHaveText('名前：すべて');
});

test('on mobile the pin name button sits below the map warning even when the warning grows (large text)', async ({
  page,
}, testInfo) => {
  test.skip(
    testInfo.project.name === 'desktop',
    'PC では警告とボタンは離れた位置',
  );
  // 文字を2倍にして、警告の行数を増やす（タイルは止めてあるので警告が出る）
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '200%';
    });
  });
  await openMap(page);
  await dismissToast(page);
  const warning = page.getByRole('status').filter({
    hasText: '地図を読み込めません',
  });
  await expect(warning).toBeVisible();
  const toggle = page.getByRole('button', { name: /^ピンの名前：/ });
  const warningBox = (await warning.locator('..').boundingBox())!;
  const toggleBox = (await toggle.boundingBox())!;
  expect(warningBox.height).toBeGreaterThan(100);
  expect(warningBox.y + warningBox.height).toBeLessThan(toggleBox.y);
  expect(await toggleOnTop(page)).toBe(true);
  await toggle.click();
  await expect(toggle).toHaveText('名前：すべて');
});
