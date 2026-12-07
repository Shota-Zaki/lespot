import { readFileSync } from 'node:fs';
import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 画面の文言を事実と要件書v3に合わせた変更（2026-12-07）：
// 情報パネル・検索条件・スポットの詳細・位置情報の知らせを開いた状態で、
// axe 違反0件・横はみ出しなし（desktop・390px・320px）を確かめる。
// API は Cloudflare Worker にしか無いので、公開中と同じ25件（bootstrap）で応答を差し替える。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8'));

const INFO_TITLE = '使い方・情報';
const FILTER_NOTE =
  '屋根・座れる人数・電源・料金が分かっていないスポットは「？」と表示します';
const DENIED =
  '位置情報が許可されていません。ブラウザの設定で許可すると、現在地から探せます。';

async function expectHealthy(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

/** 要素が、入れ物と画面の横幅の中に収まり、中の文字が切れていないこと */
async function expectInside(page: Page, inner: Locator, outer: Locator) {
  const innerBox = (await inner.boundingBox())!;
  const outerBox = (await outer.boundingBox())!;
  const viewportWidth = await page.evaluate(() => innerWidth);
  expect(innerBox.x).toBeGreaterThanOrEqual(outerBox.x - 0.5);
  expect(innerBox.x + innerBox.width).toBeLessThanOrEqual(
    outerBox.x + outerBox.width + 0.5,
  );
  expect(innerBox.x).toBeGreaterThanOrEqual(0);
  expect(innerBox.x + innerBox.width).toBeLessThanOrEqual(viewportWidth + 0.5);
  expect(
    await inner.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth + 1 &&
        el.scrollHeight <= el.clientHeight + 1,
    ),
  ).toBe(true);
}

/** 起動して、スポットの読み込みが終わるまで待つ */
async function openApp(page: Page, path = '/') {
  await page.goto(path);
  await expect(
    page.getByRole('button', { name: /^スポット一覧を開く/ }),
  ).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  // スポットの確認期限（validUntil）が実行日で変わらないよう、日付を固定する
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
});

test('information panel: copy matches the facts, no axe violations, no horizontal overflow', async ({
  page,
}) => {
  await openApp(page);
  await page.getByRole('button', { name: INFO_TITLE, exact: true }).click();
  const panel = page.locator('aside').filter({
    has: page.getByRole('heading', { name: INFO_TITLE, level: 2 }),
  });
  await expect(panel).toBeVisible();
  await expect(
    panel.getByText('名古屋の休憩できる場所を、地図と一覧で探せます'),
  ).toBeVisible();
  await expectHealthy(page);

  // 手順の文：人数の4段階と「？」の説明。写真・古い語は出さない
  const steps = panel.getByRole('region', { name: '使い方（3ステップ）' });
  await expect(steps).toContainText('1〜2人／3〜5人／6〜10人／10人以上');
  await expect(steps).toContainText(
    'この4つは、分かっていないとき「？」と表示します',
  );
  await expect(panel).not.toContainText('写真');
  await expect(panel).not.toContainText('迷わず');
  await expect(panel).not.toContainText('無料スポット');
  await expect(panel).not.toContainText('久屋大通');
  for (const paragraph of await steps.locator('p').all()) {
    await expectInside(page, paragraph, panel);
  }

  // パネルの下まで送った状態（このアプリについて）でも同じ
  const about = panel.getByRole('region', { name: 'このアプリについて' });
  await about.scrollIntoViewIfNeeded();
  await expect(about).toContainText(
    'スポットを投稿するときは、地図の中心の位置が送られます',
  );
  for (const paragraph of await about.locator('> p').all()) {
    await expectInside(page, paragraph, panel);
  }
  // 仮の要素（LINE の案内・需要計測）はそのまま
  await expect(
    panel.getByRole('button', {
      name: 'LINE公式アカウントを友だち追加（無料）',
    }),
  ).toBeVisible();
  await expect(
    panel.getByText('近日公開機能の需要計測（テスト集計）'),
  ).toBeVisible();
  await expectHealthy(page);
});

test('filter panel: the 「？」 note stays inside its frame, no axe violations, no horizontal overflow', async ({
  page,
}) => {
  await openApp(page);
  await expect(page.getByLabel('スポット名・場所')).toHaveAttribute(
    'placeholder',
    '休める場所を探す',
  );
  await page
    .getByRole('button', { name: '検索条件を開く', exact: true })
    .click();
  const filterPanel = page.getByRole('region', {
    name: 'こだわり条件メニュー',
  });
  await expect(filterPanel).toBeVisible();
  const note = filterPanel.getByText(FILTER_NOTE, { exact: true });
  await expect(note).toBeVisible();
  // 320px では3行、390px・1280px では2行に折り返す。枠（パネル）と画面からはみ出さず、文字も切れない
  await expectInside(page, note, filterPanel);
  await expect(filterPanel).not.toContainText('すべて無料');
  await expect(filterPanel).not.toContainText('プロトタイプ');
  await expectHealthy(page);
});

test('place details of a published spot: 未確認 and "no photo" texts, no axe violations, no horizontal overflow', async ({
  page,
}) => {
  const spot = (
    data.spots as Array<{ id: string; name: string; address: string }>
  ).find((item) => item.id === 'noritake-garden')!;
  await page.goto(`/?spot=${spot.id}`);
  await expect(
    page.getByRole('heading', { name: spot.name, level: 2 }),
  ).toBeVisible();
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click();
  const detail = page.getByRole('region', { name: spot.name });
  await expect(
    detail.getByText(`${spot.address}（行き方・目印は未確認）`),
  ).toBeVisible();
  await expect(detail.getByText('席の数：未確認')).toBeVisible();
  await expect(detail.getByText('場所の写真はまだありません')).toBeVisible();
  await expect(
    detail.getByText('このスポットの写真は登録されていません'),
  ).toBeVisible();
  await expect(detail).not.toContainText('掲載予定');
  await expect(detail).not.toContainText('確認中');
  await expect(detail).not.toContainText('反映予定');
  await expectHealthy(page);
});

test('location denial: the notice does not mention Sakae, no axe violations, no horizontal overflow', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        getCurrentPosition: (_s: unknown, e: (v: { code: number }) => void) =>
          e({ code: 1 }),
      },
    });
  });
  await openApp(page);
  // 知らせは数秒で消えるので、押した直後のものを見る（検索条件は開かない）
  await page.getByRole('button', { name: '現在地から探す' }).click();
  const notice = page.getByRole('status').filter({ hasText: DENIED });
  await expect(notice).toBeVisible();
  await expect(notice).not.toContainText('栄');
  await expectHealthy(page);
});
