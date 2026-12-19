import { test, expect, type Page } from '@playwright/test';
import { spot } from '../fixtures';
import { waitUntilSteady } from './helpers';

/**
 * テスト役の追加：ピンの見た目（svg の箱）の地点からの位置と大きさを、
 * 選んでいない・hover・選択中の3つの状態で測って出す。
 * main の build と作業ツリーの build の両方に対して流し、値を比べる（E2E_BASE_URL で切り替える）。
 * ここでは変更後の決まり（大きさ 34×40、中心のずれ (0, −4)）も確かめる。
 */
const SAKAE = { lat: 35.1709, lon: 136.9084 };
const spread = [-1, 0, 1].map((k) => ({
  ...spot,
  id: `e2e-vis-${k + 1}`,
  name: `検証専用スポット${k + 2}`,
  lat: SAKAE.lat,
  lon: SAKAE.lon + k * 0.0011,
  fixture: false,
}));

async function open(page: Page) {
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) =>
    r.fulfill({ json: { schemaVersion: 1, spots: spread } }),
  );
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
  await page.goto('/');
  const gl = await page.evaluate(() => {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  });
  test.skip(!gl, 'WebGL が使えない');
  await expect(page.locator('button[data-spot-id]')).toHaveCount(3);
  const close = page.getByRole('button', { name: '通知を閉じる' });
  await expect(close).toBeVisible();
  await close.click();
  await expect(close).toHaveCount(0);
  await waitUntilSteady(() => measure(page, 'e2e-vis-1'), '地図とピンが止まる');
}

/** ピンの見た目の変化（hover・選択の CSS の transition）がすべて終わるまで待つ */
async function pinTransitionsDone(page: Page, id: string) {
  await page.locator(`button[data-spot-id="${id}"]`).evaluate(async (el) => {
    await Promise.allSettled(
      el.getAnimations({ subtree: true }).map((a) => a.finished),
    );
  });
}

/** マウスがピンに乗っている（hovered=true）か外れた（false）のを待ち、見た目の変化が終わるまで待つ */
async function settleHover(page: Page, id: string, hovered: boolean) {
  await expect
    .poll(() =>
      page
        .locator(`button[data-spot-id="${id}"]`)
        .evaluate((el) => el.matches(':hover')),
    )
    .toBe(hovered);
  await pinTransitionsDone(page, id);
}

async function measure(page: Page, id: string) {
  const svg = (await page
    .locator(`button[data-spot-id="${id}"] svg`)
    .boundingBox())!;
  const map = (await page.locator('[data-zoom]').boundingBox())!;
  return {
    w: +svg.width.toFixed(2),
    h: +svg.height.toFixed(2),
    dx: +(svg.x + svg.width / 2 - (map.x + map.width / 2)).toFixed(2),
    dy: +(svg.y + svg.height / 2 - (map.y + map.height / 2)).toFixed(2),
    zoom: await page.locator('[data-zoom]').getAttribute('data-zoom'),
    // 選んでいない左隣のピンの svg の中心から見た位置（地図が動いても比べられる）
    ...(await (async () => {
      const n = (await page
        .locator('button[data-spot-id="e2e-vis-0"] svg')
        .boundingBox())!;
      return {
        relX: +(svg.x + svg.width / 2 - (n.x + n.width / 2)).toFixed(2),
        relY: +(svg.y + svg.height / 2 - (n.y + n.height / 2)).toFixed(2),
      };
    })()),
  };
}

test('ピンの svg の箱：選んでいない・hover・選択中', async ({
  page,
}, testInfo) => {
  await open(page);
  const id = 'e2e-vis-1';
  const idle = await measure(page, id);
  let hover = null;
  if (testInfo.project.name === 'desktop') {
    const box = (await page
      .locator(`button[data-spot-id="${id}"] svg`)
      .boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await settleHover(page, id, true);
    hover = await measure(page, id);
    await page.mouse.move(5, 300);
    await settleHover(page, id, false);
  }
  await page.locator(`button[data-spot-id="${id}"]`).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(`button[data-spot-id="${id}"]`)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await pinTransitionsDone(page, id);
  await waitUntilSteady(
    () => measure(page, id),
    '選んだ後の地図とピンが止まる',
  );
  const selected = await measure(page, id);
  console.log(
    `VISUAL ${testInfo.project.name} ${process.env.E2E_BASE_URL ?? 'worktree'} ${JSON.stringify({ idle, hover, selected })}`,
  );
  expect(Math.abs(idle.w - 34)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(idle.h - 40)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(idle.dx)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(idle.dy + 4)).toBeLessThanOrEqual(0.5);
});
