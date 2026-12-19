import { test, expect, type Page } from '@playwright/test';
import { spot } from '../fixtures';
import { hasWebGl, expectNoAxeViolations, waitUntilSteady } from './helpers';

/**
 * ピンの押せる範囲（2026-12-11、design.md の Place experience）。
 * ボタンは 44×44px 以上で、アイコン（34×40）の周りは透明な余白。アイコンの見た目の位置は前と同じ
 * （ボタンの中心はアイコンの箱の中心で、地点より4px 上）。
 */
const SAKAE = { lat: 35.1709, lon: 136.9084 };
const make = (id: string, name: string, dLon: number) => ({
  ...spot,
  id,
  name,
  lat: SAKAE.lat,
  lon: SAKAE.lon + dLon,
  fixture: false,
});
/** 隣のピンと 44px 以上離れた3件（pin-overlap.spec.ts と同じ並び。ズーム16で約100px） */
const spread = [
  make('e2e-hit-left', '検証専用スポット1', -0.0011),
  make('e2e-hit-mid', '検証専用スポット2', 0),
  make('e2e-hit-right', '検証専用スポット3', 0.0011),
];
/** 中心どうしが約28px（ズーム16）の2件 */
const nearPair = [
  make('e2e-near-a', '検証専用の近いスポットA', 0),
  make('e2e-near-b', '検証専用の近いスポットB', 0.0003),
];

async function serve(page: Page, spots: object[]) {
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) =>
    r.fulfill({ json: { schemaVersion: 1, spots } }),
  );
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
}

const pinOf = (page: Page, id: string) =>
  page.locator(`button[data-spot-id="${id}"]`);

/** 地図を開き、ピンが出て地図が止まるまで待つ。位置情報の知らせ（一時的）は閉じる */
async function openMap(page: Page, count: number) {
  await page.goto('/');
  test.skip(
    !(await hasWebGl(page)),
    'この Chromium では WebGL が使えず、地図を作れない経路（unavailable）になるため',
  );
  await expect(page.locator('button[data-spot-id]')).toHaveCount(count);
  const close = page.getByRole('button', { name: '通知を閉じる' });
  await expect(close).toBeVisible();
  await close.click();
  await expect(close).toHaveCount(0);
  // ズームと全部のピンの svg の箱が2回続けて同じ＝地図とピンが止まった
  await waitUntilSteady(
    () =>
      Promise.all([
        page.locator('[data-zoom]').getAttribute('data-zoom'),
        page.locator('button[data-spot-id] svg').evaluateAll((svgs) =>
          svgs.map((svg) => {
            const r = svg.getBoundingClientRect();
            return [r.x, r.y, r.width, r.height];
          }),
        ),
      ]),
    '地図とピンが止まる',
  );
}

/** svg の箱の中心を中心とする 44×44 の正方形の9点（端は内側へ2px） */
async function ninePoints(page: Page, id: string) {
  const box = (await pinOf(page, id).locator('svg').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const d = 22 - 2;
  const points: { x: number; y: number; label: string }[] = [];
  for (const [dx, h] of [
    [-d, '左'],
    [0, '中'],
    [d, '右'],
  ] as const)
    for (const [dy, v] of [
      [-d, '上'],
      [0, '中'],
      [d, '下'],
    ] as const)
      points.push({ x: cx + dx, y: cy + dy, label: `${v}${h}` });
  return points;
}

async function hitId(page: Page, x: number, y: number) {
  return page.evaluate(
    ([px, py]) => {
      const top = document.elementFromPoint(px!, py!);
      return {
        id:
          top?.closest('[data-spot-id]')?.getAttribute('data-spot-id') ?? null,
        top: top?.outerHTML.slice(0, 120) ?? '(なし)',
      };
    },
    [x, y],
  );
}

async function expectNineHit(page: Page, id: string) {
  for (const point of await ninePoints(page, id)) {
    const hit = await hitId(page, point.x, point.y);
    expect(hit.id, `${id} の${point.label}（${hit.top}）`).toBe(id);
  }
}

async function press(page: Page, x: number, y: number, touch: boolean) {
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

test('選んでいないピンは、アイコンの中心の周り 44×44 のどこでもそのピン', async ({
  page,
}) => {
  await serve(page, spread);
  await openMap(page, 3);
  for (const { id } of spread) await expectNineHit(page, id);
  // ボタン（押せる範囲・フォーカスの枠）は 44×44 以上
  for (const { id } of spread) {
    const box = (await pinOf(page, id).boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await expectNoAxeViolations(page);
});

test('44×44 の角を押しても、そのスポットの詳細が開く', async ({
  page,
}, testInfo) => {
  const touch = testInfo.project.name !== 'desktop';
  await serve(page, spread);
  for (const corner of ['上左', '下右']) {
    await openMap(page, 3);
    const point = (await ninePoints(page, 'e2e-hit-mid')).find(
      (p) => p.label === corner,
    )!;
    await press(page, point.x, point.y, touch);
    await expect(
      page.getByRole('heading', { name: '検証専用スポット2' }),
    ).toBeVisible();
  }
});

test('アイコンの見た目（大きさと地点からの位置）は前と同じ', async ({
  page,
}) => {
  await serve(page, spread);
  await openMap(page, 3);
  const svg = (await pinOf(page, 'e2e-hit-mid').locator('svg').boundingBox())!;
  const map = (await page.locator('[data-zoom]').boundingBox())!;
  expect(Math.abs(svg.width - 34)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(svg.height - 40)).toBeLessThanOrEqual(0.5);
  // 地点（地図の中心＝栄）から見た svg の箱の中心。変更前の main でも (0, −4)
  const dx = svg.x + svg.width / 2 - (map.x + map.width / 2);
  const dy = svg.y + svg.height / 2 - (map.y + map.height / 2);
  expect(Math.abs(dx - 0)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(dy - -4)).toBeLessThanOrEqual(0.5);
});

test('選択中のピンは大きくなり、その中心の周り 44×44 もそのピン', async ({
  page,
}) => {
  await serve(page, spread);
  await openMap(page, 3);
  const mid = pinOf(page, 'e2e-hit-mid');
  await mid.focus();
  await page.keyboard.press('Enter');
  await expect(mid).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('heading', { name: '検証専用スポット2' }),
  ).toBeVisible();
  // 拡大の動き（150ms）が終わるまで待つ
  await expect
    .poll(async () => (await mid.locator('svg').boundingBox())!.width)
    .toBeGreaterThan(38);
  const width = (await mid.locator('svg').boundingBox())!.width;
  expect(Math.abs(width - 34 * 1.13)).toBeLessThanOrEqual(0.6);
  await expectNineHit(page, 'e2e-hit-mid');
  await expectNoAxeViolations(page);
});

test('中心どうしが約28px の2件も、それぞれのアイコンの中心で押し分けられる', async ({
  page,
}, testInfo) => {
  const touch = testInfo.project.name !== 'desktop';
  await serve(page, nearPair);
  for (const { id, name } of nearPair) {
    await openMap(page, 2);
    expect(await page.locator('[data-zoom]').getAttribute('data-zoom')).toBe(
      '16',
    );
    // 両方のアイコンの中心が、それぞれ自分のピン
    for (const other of nearPair) {
      const box = (await pinOf(page, other.id).locator('svg').boundingBox())!;
      const hit = await hitId(
        page,
        box.x + box.width / 2,
        box.y + box.height / 2,
      );
      expect(hit.id, `${other.id} の中心（${hit.top}）`).toBe(other.id);
    }
    await expectNoAxeViolations(page);
    const box = (await pinOf(page, id).locator('svg').boundingBox())!;
    await press(page, box.x + box.width / 2, box.y + box.height / 2, touch);
    await expect(page.getByRole('heading', { name })).toBeVisible();
  }
});

test('キーボード：Tab でピンに止まり、44×44 以上の枠が見え、Enter と Space で選べる', async ({
  page,
}) => {
  await serve(page, spread);
  await openMap(page, 3);
  // 文書の並びで隣のピンから Tab で真ん中のピンへ移る
  const order = await page
    .locator('button[data-spot-id]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-spot-id')!));
  const index = order.indexOf('e2e-hit-mid');
  await pinOf(page, order[index > 0 ? index - 1 : index + 1]!).focus();
  await page.keyboard.press(index > 0 ? 'Tab' : 'Shift+Tab');
  const mid = pinOf(page, 'e2e-hit-mid');
  await expect(mid).toBeFocused();
  expect(
    await mid.evaluate((el) => getComputedStyle(el).outlineStyle),
  ).not.toBe('none');
  const box = (await mid.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);

  await page.keyboard.press('Enter');
  await expect(mid).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'スポット詳細を閉じる' }).click();
  await expect(mid).toHaveAttribute('aria-pressed', 'false');

  await mid.focus();
  await page.keyboard.press('Space');
  await expect(mid).toHaveAttribute('aria-pressed', 'true');
});
