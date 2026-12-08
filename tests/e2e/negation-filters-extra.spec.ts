import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

// トイレ・机・自販機の文の打ち消し（2026-12-08）を、ビルドした利用者画面で確かめる（テスト役の追加観点）。
// /api/spots は page.route で差し替える。設備の文を差し替えた合成の応答はこのテストの中だけで使う。

type ApiSpot = {
  id: string;
  name: string;
  facilities: string[];
  amenities?: Record<string, unknown>;
};
const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: ApiSpot[];
};

const listButton = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/ });
const quick = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true });
const expectCount = (page: Page, count: number) =>
  expect(listButton(page)).toHaveAttribute(
    'aria-label',
    `スポット一覧を開く（${count}件）`,
  );

/** 差し替える設備（id → 設備の文・amenities） */
const CHANGES: Record<string, Partial<ApiSpot>> = {
  'tsuruma-park': { facilities: ['トイレなし', '机なし', '自販機なし'] },
  'noritake-garden': { facilities: ['トイレあり', 'テーブル席'] },
  'shirakawa-science-museum-bench': {
    facilities: ['サイドテーブルあり', '自販機'],
  },
  'shimozono-park-bench-west': {
    facilities: ['トイレ（故障中）', 'サイドテーブルなし'],
  },
  'shimozono-park-bench-northwest': {
    // 指定値と文が食い違う：トイレ・机とも不明
    facilities: ['トイレなし', '机あり'],
    amenities: { toilet: true, deskLevel: 'no' },
  },
  'shimozono-park-bench-east': { facilities: ['トイレあり', 'ロッカー'] },
  'nishi-osu-park-bench-east': { facilities: ['トイレ・自販機なし'] },
};
const name = (id: string) => data.spots.find((s) => s.id === id)!.name;

async function load(page: Page, spots: ApiSpot[]) {
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) =>
    r.fulfill({ json: { ...data, spots } }),
  );
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
}

async function resultNames(page: Page): Promise<string[]> {
  if ((await page.locator('#results').count()) === 0)
    await listButton(page).click();
  const cards = page.locator('#results').getByRole('article');
  return (await cards.locator('h3, h2').allTextContents()).sort();
}

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'PC の幅で確かめる');
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('published data: the toilet, desk and vending quick filters and the desk filter match nothing, as before', async ({
  page,
}) => {
  await load(page, data.spots);
  await page.goto('/');
  await expect(listButton(page)).toBeVisible();
  // 読み込みが終わってから件数を取る（公開中の25件のうち、既定の条件で出る件数）
  await expect(listButton(page)).toHaveAttribute(
    'aria-label',
    /（[1-9][0-9]*件）/,
  );
  const total = await listButton(page).getAttribute('aria-label');
  for (const chip of ['トイレ', '机あり', '自販機']) {
    await quick(page, chip).click();
    await expect(quick(page, chip)).toHaveAttribute('aria-pressed', 'true');
    await expectCount(page, 0);
    await quick(page, chip).click();
    await expect(listButton(page)).toHaveAttribute('aria-label', total!);
  }
  await page.getByRole('button', { name: /^検索条件を開く/ }).click();
  const desk = page.getByRole('group', { name: '机の有無' });
  for (const option of [
    'あり（PC・スマホ作業しやすい）',
    '小さなサイドテーブルのみあり',
    'なし',
  ]) {
    await desk.getByRole('button', { name: option, exact: true }).click();
    await expectCount(page, 0);
    await desk.getByRole('button', { name: option, exact: true }).click();
    await expect(listButton(page)).toHaveAttribute('aria-label', total!);
  }
});

test('quick filters, the desk filter and the card tags agree on the negated and remarked lines', async ({
  page,
}) => {
  const spots = data.spots.map((s) => {
    const change = CHANGES[s.id];
    return change ? { ...s, ...change } : s;
  });
  await load(page, spots);
  await page.goto('/');
  await expect(listButton(page)).toBeVisible();

  // ワンタップ「トイレ」：「トイレあり」だけ。「トイレなし」・注記付き・矛盾・読めない行のあるスポットは出ない
  await quick(page, 'トイレ').click();
  await expectCount(page, 1);
  expect(await resultNames(page)).toEqual([name('noritake-garden')]);
  const card = page.locator('#results').getByRole('article').first();
  await expect(card.getByText('トイレ', { exact: true })).toBeVisible();
  await quick(page, 'トイレ').click();

  // ワンタップ「机あり」：テーブル席（yes）とサイドテーブルあり（side_table）だけ
  await quick(page, '机あり').click();
  await expectCount(page, 2);
  expect(await resultNames(page)).toEqual(
    [name('noritake-garden'), name('shirakawa-science-museum-bench')].sort(),
  );
  await quick(page, '机あり').click();

  // ワンタップ「自販機」：「自販機」だけ（「自販機なし」「トイレ・自販機なし」は出ない）
  await quick(page, '自販機').click();
  await expectCount(page, 1);
  expect(await resultNames(page)).toEqual([
    name('shirakawa-science-museum-bench'),
  ]);
  await quick(page, '自販機').click();

  // 検索条件「机の有無」：区分ごとに1件。deskLevel: 'no' と「机あり」が食い違うスポットはどれにも出ない
  await page.getByRole('button', { name: /^検索条件を開く/ }).click();
  const desk = page.getByRole('group', { name: '机の有無' });
  for (const [option, id] of [
    ['あり（PC・スマホ作業しやすい）', 'noritake-garden'],
    ['小さなサイドテーブルのみあり', 'shirakawa-science-museum-bench'],
    ['なし', 'tsuruma-park'],
  ] as const) {
    await desk.getByRole('button', { name: option, exact: true }).click();
    await expectCount(page, 1);
    await page.getByRole('button', { name: /^検索条件を閉じる/ }).click();
    expect(await resultNames(page)).toEqual([name(id)]);
    await page.getByRole('button', { name: /^検索条件を開く/ }).click();
    await desk.getByRole('button', { name: option, exact: true }).click();
  }
});

test('the details of a spot with "トイレなし" and "机なし" show no toilet or desk tag', async ({
  page,
}) => {
  const spots = data.spots.map((s) =>
    s.id === 'tsuruma-park'
      ? { ...s, facilities: ['トイレなし', '机なし', '自販機なし'] }
      : s.id === 'noritake-garden'
        ? { ...s, facilities: ['トイレあり', 'テーブル席', '自販機'] }
        : s,
  );
  await load(page, spots);
  await page.goto('/?spot=tsuruma-park');
  const details = page.getByRole('heading', { name: '鶴舞公園', level: 2 });
  await expect(details).toBeVisible();
  const panel = page.locator('section, aside, div[role="dialog"]', {
    has: details,
  });
  // 設備の文はそのまま出るが、「トイレ」「机」「自販機」のタグ（文字だけの要素）は出ない
  for (const tag of ['トイレ', '机', '自販機'])
    await expect(panel.last().getByText(tag, { exact: true })).toHaveCount(0);

  await page.goto('/?spot=noritake-garden');
  const other = page.getByRole('heading', { name: 'ノリタケの森', level: 2 });
  await expect(other).toBeVisible();
  const otherPanel = page
    .locator('section, aside, div[role="dialog"]', { has: other })
    .last();
  for (const tag of ['トイレ', '机', '自販機'])
    await expect(otherPanel.getByText(tag, { exact: true })).toHaveCount(1);
});
