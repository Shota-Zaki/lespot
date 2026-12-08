import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

// 喫煙・Wi-Fi・空調・椅子の種類の文の打ち消し（2026-12-08）を、ビルドした利用者画面で確かめる（テスト役の追加観点）。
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
const name = (id: string) => data.spots.find((s) => s.id === id)!.name;

const listButton = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/ });
const quick = (page: Page, label: string) =>
  page.getByRole('button', { name: label, exact: true });
const expectCount = (page: Page, count: number) =>
  expect(listButton(page)).toHaveAttribute(
    'aria-label',
    `スポット一覧を開く（${count}件）`,
  );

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

const SMOKING = [
  '喫煙可',
  '禁煙（近くに喫煙所あり）',
  '禁煙（近くに喫煙所なし）',
] as const;
const WIFI = ['あり（施設・市営Wi-Fi等）', 'なし'] as const;
const AC = ['しっかり効いている', '弱め', 'なし'] as const;
const SEATS = [
  'ベンチあり（背もたれあり）',
  'ベンチあり（背もたれなし）',
  '1人掛け椅子',
  'カウンター席',
  'その他',
] as const;

/** 検索条件の区分を1つずつ選び、件数と出たスポットを集める（選んだ区分は戻す） */
async function sectionResults(
  page: Page,
  group: string,
  options: readonly string[],
): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  for (const option of options) {
    await page.getByRole('button', { name: /^検索条件を開く/ }).click();
    const section = page.getByRole('group', { name: group });
    await section.getByRole('button', { name: option, exact: true }).click();
    await expect(
      section.getByRole('button', { name: option, exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: /^検索条件を閉じる/ }).click();
    const label = (await listButton(page).getAttribute('aria-label')) ?? '';
    const count = Number(/（(\d+)件）/.exec(label)?.[1]);
    out[option] = count === 0 ? [] : await resultNames(page);
    expect(out[option]).toHaveLength(count);
    if ((await page.locator('#results').count()) > 0)
      await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^検索条件を開く/ }).click();
    await section.getByRole('button', { name: option, exact: true }).click();
    await page.getByRole('button', { name: /^検索条件を閉じる/ }).click();
  }
  return out;
}

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'PC の幅で確かめる');
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('published data: smoking, Wi-Fi, air conditioning and seat type counts stay as before, except 禁煙（近くに喫煙所なし）', async ({
  page,
}) => {
  await load(page, data.spots);
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute(
    'aria-label',
    /（[1-9][0-9]*件）/,
  );
  const total = await listButton(page).getAttribute('aria-label');
  expect(total).toBe('スポット一覧を開く（24件）');

  await quick(page, '喫煙スペース').click();
  await expect(quick(page, '喫煙スペース')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expectCount(page, 0);
  await quick(page, '喫煙スペース').click();
  await expect(listButton(page)).toHaveAttribute('aria-label', total!);

  // 変更前（origin/main）は「禁煙（近くに喫煙所なし）」だけ1件（noritake-garden の conditions「園内禁煙」）
  expect(await sectionResults(page, '喫煙環境の有無', SMOKING)).toEqual(
    Object.fromEntries(SMOKING.map((o) => [o, []])),
  );
  expect(await sectionResults(page, 'フリーWi-Fiの有無', WIFI)).toEqual(
    Object.fromEntries(WIFI.map((o) => [o, []])),
  );
  expect(await sectionResults(page, '空調の有無', AC)).toEqual(
    Object.fromEntries(AC.map((o) => [o, []])),
  );
  expect(await sectionResults(page, '席のタイプ', SEATS)).toEqual({
    ...Object.fromEntries(SEATS.map((o) => [o, []])),
    '1人掛け椅子': [name('noritake-garden')],
  });
  await expect(listButton(page)).toHaveAttribute('aria-label', total!);
});

test('quick filter, filters and card tags agree on negated, remarked and plain lines', async ({
  page,
}) => {
  const CHANGES: Record<string, string[]> = {
    'tsuruma-park': [
      '喫煙スペースなし',
      'Wi-Fiはありません',
      '空調ありません',
      'ソファなし',
    ],
    'shirakawa-science-museum-bench': [
      '喫煙所あり',
      'Wi-Fi',
      '空調あり',
      '背もたれ付きベンチ',
    ],
    'shimozono-park-bench-west': ['喫煙所（故障中）', 'Wi-Fiあり', '2階'],
    'nishi-osu-park-bench-east': ['背もたれなしのベンチ', '禁煙'],
    'shimozono-park-bench-east': ['ベンチ（故障中）', 'Wi-Fi×'],
  };
  const spots = data.spots.map((s) =>
    CHANGES[s.id] ? { ...s, facilities: CHANGES[s.id]! } : s,
  );
  await load(page, spots);
  await page.goto('/');
  await expect(listButton(page)).toHaveAttribute(
    'aria-label',
    /（[1-9][0-9]*件）/,
  );

  await quick(page, '喫煙スペース').click();
  await expectCount(page, 1);
  expect(await resultNames(page)).toEqual([
    name('shirakawa-science-museum-bench'),
  ]);
  const card = page.locator('#results').getByRole('article').first();
  await expect(card.getByText('Wi-Fi', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await quick(page, '喫煙スペース').click();

  expect(await sectionResults(page, '喫煙環境の有無', SMOKING)).toEqual({
    喫煙可: [],
    '禁煙（近くに喫煙所あり）': [name('shirakawa-science-museum-bench')],
    '禁煙（近くに喫煙所なし）': [name('nishi-osu-park-bench-east')],
  });
  expect(await sectionResults(page, 'フリーWi-Fiの有無', WIFI)).toEqual({
    'あり（施設・市営Wi-Fi等）': [name('shirakawa-science-museum-bench')],
    なし: [name('tsuruma-park')],
  });
  expect(await sectionResults(page, '空調の有無', AC)).toEqual({
    しっかり効いている: [name('shirakawa-science-museum-bench')],
    弱め: [],
    なし: [name('tsuruma-park')],
  });
  expect(await sectionResults(page, '席のタイプ', SEATS)).toEqual({
    'ベンチあり（背もたれあり）': [name('shirakawa-science-museum-bench')],
    'ベンチあり（背もたれなし）': [name('nishi-osu-park-bench-east')],
    '1人掛け椅子': [name('noritake-garden')],
    カウンター席: [],
    その他: [],
  });
});
