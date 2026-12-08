import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 管理画面の設備の3択の追加観点（テスト役）。ビルドした /admin.html を実ブラウザで動かし、
// /api/admin/spots は page.route で差し替える（本番・D1・本物の管理キーには接続しない）。

const base = {
  category: 'rest',
  cost: 'free',
  lat: 35.1709,
  lon: 136.9084,
  address: '名古屋市中区栄3',
  conditions: '無料で休憩できる',
  facilities: ['ベンチ3台'],
  sourceUrl: 'https://example.com/source',
  sourceLabel: '現地調査記録',
  rights: '独自調査',
  verifiedAt: '2026-12-01',
  validUntil: '2027-12-01',
  published: true,
  fixture: false,
};

const SPOTS: ReadonlyArray<
  typeof base & { id: string; name: string; amenities?: object }
> = [
  { ...base, id: 'e2e-none', name: '設備なし', facilities: [] },
  {
    ...base,
    id: 'e2e-partial',
    name: '一部だけ',
    amenities: { indoor: true, power: false },
  },
  {
    ...base,
    id: 'e2e-full',
    name: '全部入り',
    facilities: ['屋根あり', 'コンセントあり', 'トイレあり'],
    amenities: {
      indoor: false,
      toilet: true,
      power: true,
      desk: false,
      vendingMachine: true,
      seatingTypes: ['bench'],
      roofLevel: 'roofed',
      powerLevels: ['outlet'],
      deskLevel: 'side_table',
      costTier: 'free',
      acLevel: 'weak',
      wifiLevel: 'yes',
      smokingLevel: 'no_smoking',
      stayDurations: ['short_15m'],
    },
  },
];

type PutBody = {
  revision: number;
  data: { schemaVersion: 1; spots: Record<string, unknown>[] };
};

async function openAdmin(page: Page) {
  const puts: PutBody[] = [];
  let current: { revision: number; data: unknown } = {
    revision: 1,
    data: { schemaVersion: 1, spots: SPOTS },
  };
  await page.route('**/api/admin/spots', async (route: Route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      const body = request.postDataJSON() as PutBody;
      puts.push(body);
      current = { revision: body.revision + 1, data: body.data };
    }
    await route.fulfill({ json: current });
  });
  await page.goto('/admin.html');
  await page.getByLabel('管理キー').fill('dummy-key-for-e2e');
  await page.getByRole('button', { name: 'ログイン' }).click();
  await expect(
    page.getByRole('heading', { name: '新しいスポットを追加' }),
  ).toBeVisible();
  return puts;
}

// select の名前はラベルの文字だけ（選んでいる値を含まない。aria-labelledby）なので、完全一致で探す
const choice = (page: Page, label: string) =>
  page.getByRole('combobox', { name: label, exact: true });

async function saveEdit(page: Page, puts: PutBody[], count: number) {
  await page.getByRole('button', { name: '変更を保存' }).click();
  await expect(
    page.getByText('DBへ保存しました。公開地図にも反映されます。'),
  ).toBeVisible();
  await expect.poll(() => puts.length).toBe(count);
}

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'PC の幅で確かめる');
  await page.setViewportSize({ width: 1280, height: 900 });
});

test('いろいろな既存スポットを開いて何も変えずに保存しても PUT の本文が GET と同じ', async ({
  page,
}) => {
  const puts = await openAdmin(page);
  for (let i = 0; i < SPOTS.length; i += 1) {
    await page.getByRole('button', { name: '編集' }).nth(i).click();
    await expect(
      page.getByRole('heading', { name: 'スポットを編集' }),
    ).toBeVisible();
    await saveEdit(page, puts, i + 1);
    expect(puts[i]!.data.spots).toEqual(SPOTS);
    expect(JSON.stringify(puts[i])).not.toContain('null');
  }
});

test('キーボードだけで3択を選び、設備欄で Enter の改行を入れて保存できる', async ({
  page,
}) => {
  const puts = await openAdmin(page);
  await page.getByRole('button', { name: '編集' }).nth(2).click();
  await expect(
    page.getByRole('heading', { name: 'スポットを編集' }),
  ).toBeVisible();

  // 屋内（なし）→ 未確認、机（なし）→ あり をキーボードで選ぶ
  const indoor = choice(page, '屋内（屋根付き）');
  await indoor.focus();
  await expect(indoor).toHaveValue('no');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect(indoor).toHaveValue('');
  // Tab で次の3択へ進める
  await page.keyboard.press('Tab');
  await expect(choice(page, 'トイレ')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const desk = choice(page, '机');
  await expect(desk).toBeFocused();
  await expect(desk).toHaveValue('no');
  await page.keyboard.press('ArrowUp');
  await expect(desk).toHaveValue('yes');

  // 設備欄：Enter で改行が入り、行の途中の空白も消えない（フォームは送信されない）
  const facilities = page.getByRole('textbox', { name: '設備（出典の記載）' });
  await facilities.focus();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('ベンチ 3台');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(facilities).toHaveValue(
    '屋根あり\nコンセントあり\nトイレあり\nベンチ 3台\n\n',
  );
  expect(puts).toHaveLength(0);

  await saveEdit(page, puts, 1);
  const saved = puts[0]!.data.spots[2] as {
    amenities: Record<string, unknown>;
    facilities: string[];
  };
  const expected: Record<string, unknown> = {
    ...SPOTS[2]!.amenities,
    desk: true,
  };
  delete expected.indoor;
  expect(saved.amenities).toEqual(expected);
  expect('indoor' in saved.amenities).toBe(false);
  expect(saved.facilities).toEqual([
    '屋根あり',
    'コンセントあり',
    'トイレあり',
    'ベンチ 3台',
  ]);
  // 編集していないスポットは変わらない
  expect(puts[0]!.data.spots[0]).toEqual(SPOTS[0]);
  expect(puts[0]!.data.spots[1]).toEqual(SPOTS[1]);
});

test('新規登録で何も選ばなければ amenities を送らない（POST 相当の PUT の本文）', async ({
  page,
}) => {
  const puts = await openAdmin(page);
  await page.getByLabel('ID（英小文字・数字・ハイフン）').fill('e2e-new');
  await page.getByLabel('名称').fill('新しい場所');
  await page.getByLabel('住所').fill('名古屋市中区栄3');
  await page.getByLabel('休憩利用条件').fill('無料');
  await page.getByLabel('出典URL（HTTPS）').fill('https://example.com/new');
  await page.getByLabel('出典名').fill('現地調査記録');
  await page.getByLabel('出典の権利・利用根拠').fill('独自');
  await page.getByRole('button', { name: 'スポットを登録' }).click();
  await expect(
    page.getByText('DBへ保存しました。公開地図にも反映されます。'),
  ).toBeVisible();
  expect(puts).toHaveLength(1);
  const added = puts[0]!.data.spots[3]!;
  expect(added.id).toBe('e2e-new');
  expect('amenities' in added).toBe(false);
  expect(puts[0]!.data.spots.slice(0, 3)).toEqual(SPOTS);
});

test('3択と設備欄は説明が結び付き、ログイン後・編集中の管理画面に axe の違反が無い', async ({
  page,
}) => {
  await openAdmin(page);
  await page.getByRole('button', { name: '編集' }).nth(2).click();
  await expect(
    page.getByRole('heading', { name: 'スポットを編集' }),
  ).toBeVisible();
  const facilities = page.getByRole('textbox', { name: '設備（出典の記載）' });
  for (const text of ['1行に1つ', '屋根あり', '電源なし', '休憩利用条件']) {
    await expect(facilities).toHaveAccessibleDescription(
      new RegExp(text.replace(/[()（）]/g, '.')),
    );
  }
  for (const label of ['屋内（屋根付き）', 'トイレ', '充電', '机', '自販機']) {
    await expect(choice(page, label)).toHaveAccessibleDescription(/未確認/);
  }
  await expect(page.locator('body')).not.toContainText('確認済み設備');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

// select の名前はラベルの文字だけ（2026-12-08）。label の中の select は、そのままだと選んでいる値も名前に入る
const SELECT_LABELS = [
  'カテゴリ',
  '料金',
  '座れる人数の目安',
  '屋内（屋根付き）',
  'トイレ',
  '充電',
  '机',
  '自販機',
];

test('管理画面の select の名前は、選んでいる値に関係なくラベルの文字だけで、id は重複しない', async ({
  page,
}) => {
  await openAdmin(page);
  await page.getByRole('button', { name: '編集' }).nth(2).click();
  await expect(
    page.getByRole('heading', { name: 'スポットを編集' }),
  ).toBeVisible();
  const addPhoto = page.getByRole('button', { name: '＋ 写真入力欄を追加' });
  await addPhoto.click();
  await addPhoto.click();

  for (const label of SELECT_LABELS) {
    await expect(page.getByLabel(label, { exact: true })).toHaveCount(1);
    await expect(choice(page, label)).toHaveAccessibleName(label);
  }
  // 写真の「種別」は行の数だけある
  const roles = page.getByLabel('種別', { exact: true });
  await expect(roles).toHaveCount(2);
  await expect(choice(page, '種別')).toHaveCount(2);

  // 値を変えても名前は変わらない
  for (const label of ['屋内（屋根付き）', 'トイレ', '充電', '机', '自販機']) {
    for (const option of ['あり', 'なし', '未確認']) {
      await choice(page, label).selectOption({ label: option });
      await expect(choice(page, label)).toHaveAccessibleName(label);
    }
    // 3択の説明は今までどおり
    await expect(choice(page, label)).toHaveAccessibleDescription(/未確認/);
  }
  for (const label of ['料金', '座れる人数の目安']) {
    await choice(page, label).selectOption({ index: 1 });
    await expect(choice(page, label)).toHaveAccessibleName(label);
  }
  await roles.nth(1).selectOption({ index: 1 });
  for (const select of await roles.all())
    await expect(select).toHaveAccessibleName('種別');

  // カテゴリを喫煙所にすると、喫煙所の屋内／屋外の select が出る
  await choice(page, 'カテゴリ').selectOption('smoking');
  await expect(choice(page, 'カテゴリ')).toHaveAccessibleName('カテゴリ');
  const area = '喫煙所の屋内／屋外';
  await expect(page.getByLabel(area, { exact: true })).toHaveCount(1);
  await choice(page, area).selectOption({ index: 1 });
  await expect(choice(page, area)).toHaveAccessibleName(area);

  const duplicated = await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
    return ids.filter((id, at) => ids.indexOf(id) !== at);
  });
  expect(duplicated).toEqual([]);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('select のラベルの文字を押すと、その select にフォーカスが移る', async ({
  page,
}) => {
  await openAdmin(page);
  await page.getByRole('button', { name: '編集' }).nth(2).click();
  await expect(
    page.getByRole('heading', { name: 'スポットを編集' }),
  ).toBeVisible();
  await page.getByRole('button', { name: '＋ 写真入力欄を追加' }).click();
  for (const label of ['カテゴリ', 'トイレ', '種別']) {
    const select = choice(page, label);
    await page
      .locator('label', { has: select })
      .getByText(label, { exact: true })
      .click();
    await expect(select).toBeFocused();
  }
});
