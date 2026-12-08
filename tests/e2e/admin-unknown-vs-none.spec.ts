import { test, expect, type Route } from '@playwright/test';

// 管理画面の設備の3択（未確認／あり／なし）を、ビルドした /admin.html で確かめる。
// /api/admin/spots は page.route で差し替える（本番・D1・本物の管理キーには接続しない）。

const EXISTING = {
  id: 'admin-e2e-existing',
  name: '屋内ありの場所',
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
  amenities: { indoor: true, power: false },
};

type PutBody = {
  revision: number;
  data: { schemaVersion: 1; spots: Record<string, unknown>[] };
};

test('管理画面：未確認と「なし」を区別して開き、保存する', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'PC の幅で1回だけ');

  // 3択の名前はラベルの文字だけ（選んでいる値を含まない。aria-labelledby）なので、完全一致で探す
  const choice = (label: string) =>
    page.getByRole('combobox', { name: label, exact: true });

  const puts: PutBody[] = [];
  await page.route('**/api/admin/spots', async (route: Route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      const body = request.postDataJSON() as PutBody;
      puts.push(body);
      await route.fulfill({
        json: { revision: body.revision + 1, data: body.data },
      });
      return;
    }
    await route.fulfill({
      json: { revision: 1, data: { schemaVersion: 1, spots: [EXISTING] } },
    });
  });

  await page.goto('/admin.html');
  await page.getByLabel('管理キー').fill('dummy-key-for-e2e');
  await page.getByRole('button', { name: 'ログイン' }).click();
  await expect(
    page.getByRole('heading', { name: '新しいスポットを追加' }),
  ).toBeVisible();

  // 既存のスポットを開くと、あり／なし／未確認がそのまま選ばれている
  await page.getByRole('button', { name: '編集' }).click();
  await expect(
    page.getByRole('heading', { name: 'スポットを編集' }),
  ).toBeVisible();
  await expect(choice('屋内（屋根付き）')).toHaveValue('yes');
  await expect(choice('充電')).toHaveValue('no');
  for (const label of ['トイレ', '机', '自販機']) {
    await expect(choice(label)).toHaveValue('');
  }

  // 新規で屋内＝あり・充電＝なしを選ぶと、その2つだけを送る
  await page.getByRole('button', { name: '新規登録' }).click();
  await page.getByLabel('ID（英小文字・数字・ハイフン）').fill('admin-e2e-new');
  await page.getByLabel('名称').fill('新しい場所');
  await page.getByLabel('住所').fill('名古屋市中区栄3');
  await choice('屋内（屋根付き）').selectOption({ label: 'あり' });
  await choice('充電').selectOption({ label: 'なし' });
  await page.getByLabel('休憩利用条件').fill('無料');
  await page.getByLabel('出典URL（HTTPS）').fill('https://example.com/new');
  await page.getByLabel('出典名').fill('現地調査記録');
  await page.getByLabel('出典の権利・利用根拠').fill('独自');
  await page.getByRole('button', { name: 'スポットを登録' }).click();

  await expect(
    page.getByText('DBへ保存しました。公開地図にも反映されます。'),
  ).toBeVisible();
  expect(puts).toHaveLength(1);
  const [existing, added] = puts[0]!.data.spots;
  expect(existing).toEqual(EXISTING);
  expect(added!.id).toBe('admin-e2e-new');
  expect(added!.amenities).toEqual({ indoor: true, power: false });
  expect(Object.keys(added!.amenities as object).sort()).toEqual([
    'indoor',
    'power',
  ]);
});
