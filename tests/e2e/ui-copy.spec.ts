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
  // 仮の要素（LINE の案内・需要計測）は無い（2026-12-07 に削除）。リンク3つはある
  await expect(panel.getByRole('button', { name: /LINE/ })).toHaveCount(0);
  await expect(
    panel.getByRole('button', { name: '集計をリセット' }),
  ).toHaveCount(0);
  await expect(panel.locator('details')).toHaveCount(0);
  for (const word of ['LINE', '需要計測', '近日公開', '友だち追加']) {
    await expect(panel).not.toContainText(word);
  }
  await expect(panel.getByRole('heading', { level: 3 })).toHaveText([
    '使い方（3ステップ）',
    // 2026-12-11 に追加（地図にスポット名を出さないので、ピンの記号と色の意味を伝える）
    '地図のピンの見方',
    'スマホのホーム画面に追加する手順',
    'このアプリについて',
  ]);
  for (const name of ['利用規約', 'プライバシーポリシー', '運営者向け管理']) {
    await expect(panel.getByRole('link', { name })).toBeVisible();
  }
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

// 仮ボタン・近日公開の案内・LINE の案内・押した回数の計測を消した後（2026-12-07）：
// 検索パネルと、ピンを選んだ直後の小さい表示（peek）に、消した文が無いこと。
const REMOVED_WORDS = [
  '保存済みスポット',
  'お気に入り',
  'マイリスト',
  '近日公開',
  '近日連携',
  'PROTOTYPE',
  '完全版',
  '需要計測',
  'LINE',
  '友だち追加',
  '再訪導線',
  '次回もすぐ開く',
  '滞在しやすさ',
  '5段階評価',
  '評価する',
  'よく行く',
  'ログインして保存',
  'ログインして作成',
  'ログインしてスポットを保存',
  '場所を設定',
  '集計をリセット',
];
const TELEMETRY_KEY = 'lespot.telemetry.v1';
/** 以前の版が端末に残した、押した回数の記録（読み書きも削除もしないこと） */
const OLD_TELEMETRY = JSON.stringify({
  fake_door_rating: {
    count: 3,
    lastClickedAt: '2026-11-01T00:00:00.000Z',
    lastTarget: '以前の版で押したスポット',
  },
});

async function expectNoRemovedWords(scope: Locator) {
  for (const word of REMOVED_WORDS) {
    await expect(scope, `「${word}」が無いこと`).not.toContainText(word);
  }
}

/** 中の見えている押せる要素（ボタン・リンク・候補）が、入れ物と画面の横幅の中に収まっていること */
async function expectControlsInside(page: Page, scope: Locator) {
  const viewportWidth = await page.evaluate(() => innerWidth);
  const scopeBox = (await scope.boundingBox())!;
  // PC の幅では、シートのつまみ（上下のボタン）は表示しない
  const controls = await scope
    .locator('button:visible, a:visible, [role="option"]:visible')
    .all();
  expect(controls.length).toBeGreaterThan(0);
  for (const control of controls) {
    const box = (await control.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(Math.max(0, scopeBox.x) - 0.5);
    expect(box.x + box.width).toBeLessThanOrEqual(
      Math.min(viewportWidth, scopeBox.x + scopeBox.width) + 0.5,
    );
  }
}

test('search panel without history: starts with 検索履歴, no removed rows, no axe violations, no horizontal overflow', async ({
  page,
}) => {
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key!, value!),
    [TELEMETRY_KEY, OLD_TELEMETRY],
  );
  await openApp(page);
  const search = page.getByLabel('スポット名・場所');
  await search.click();
  const panel = page.getByRole('region', { name: '全画面検索' });
  await expect(panel).toBeVisible();

  // 履歴0件：最初の見出しは「検索履歴」。見出しの行にボタンは無く、すぐ下にスポットの行が出る
  const header = panel.locator('> div > div').first();
  await expect(header).toHaveText('検索履歴');
  await expect(header.getByRole('button')).toHaveCount(0);
  await expect(
    panel.getByRole('button', { name: '検索履歴について' }),
  ).toHaveCount(0);
  await expect(panel.getByRole('button', { name: '履歴を消去' })).toHaveCount(
    0,
  );
  const rows = panel
    .getByRole('list', { name: '検索履歴' })
    .getByRole('button');
  expect(await rows.count()).toBeGreaterThanOrEqual(1);
  await expect(rows.first()).toBeVisible();
  expect(
    await header.evaluate(
      (el) => el.nextElementSibling?.getAttribute('aria-label') ?? null,
    ),
  ).toBe('検索履歴');
  await expectNoRemovedWords(panel);
  await expectControlsInside(page, panel);
  // 見出しは、パネルの上端のすぐ下にある（消した行のぶんの空きが残っていない）
  const panelBox = (await panel.boundingBox())!;
  const headerBox = (await header.boundingBox())!;
  expect(headerBox.y - panelBox.y).toBeGreaterThanOrEqual(0);
  expect(headerBox.y - panelBox.y).toBeLessThanOrEqual(32);
  await expectHealthy(page);

  // 文字を入れると「検索候補」になり、「『○○』で検索」と候補が出る
  await search.fill('公園');
  await expect(header).toHaveText('検索候補');
  await expect(
    panel.getByRole('button', { name: /「公園」で検索/ }),
  ).toBeVisible();
  const options = panel
    .getByRole('listbox', { name: '検索候補' })
    .getByRole('option');
  expect(await options.count()).toBeGreaterThanOrEqual(1);
  await expect(panel).not.toContainText('検索履歴');
  await expectNoRemovedWords(panel);
  await expectControlsInside(page, panel);
  await expectHealthy(page);

  // 以前の版の記録は、そのまま（作らない・書き換えない・消さない）
  expect(
    await page.evaluate((key) => localStorage.getItem(key), TELEMETRY_KEY),
  ).toBe(OLD_TELEMETRY);
});

test('search panel with history: 履歴を消去 is the only button in the heading row, no axe violations, no horizontal overflow', async ({
  page,
}) => {
  await page.addInitScript(() => {
    // 読み込み直しても増えないよう、無いときだけ入れる
    if (window.sessionStorage.getItem('e2e-history-seeded')) return;
    window.sessionStorage.setItem('e2e-history-seeded', '1');
    window.localStorage.setItem(
      'lespot.searchHistory.v1',
      JSON.stringify([
        {
          id: 'kw:ひとやすみ',
          label: 'ひとやすみ',
          sublabel: 'キーワード検索',
        },
      ]),
    );
  });
  await openApp(page);
  await page.getByLabel('スポット名・場所').click();
  const panel = page.getByRole('region', { name: '全画面検索' });
  await expect(panel).toBeVisible();
  const header = panel.locator('> div > div').first();
  await expect(header.locator('span')).toHaveText('検索履歴');
  await expect(header.getByRole('button')).toHaveText(['履歴を消去']);
  await expect(panel.getByRole('button', { name: /ひとやすみ/ })).toBeVisible();
  await expectNoRemovedWords(panel);
  await expectControlsInside(page, panel);
  await expectHealthy(page);

  await header.getByRole('button', { name: '履歴を消去' }).click();
  await expect(header.getByRole('button')).toHaveCount(0);
  await expect(header).toHaveText('検索履歴');
  await expect(panel.getByRole('button', { name: /ひとやすみ/ })).toHaveCount(
    0,
  );
  await expectNoRemovedWords(panel);
  await expectHealthy(page);
  expect(
    await page.evaluate(() => localStorage.getItem('lespot.telemetry.v1')),
  ).toBeNull();
});

test('place peek right after choosing a pin: real actions only, no LINE row, no axe violations, no horizontal overflow', async ({
  page,
}) => {
  await page.addInitScript(
    ([key, value]) => window.localStorage.setItem(key!, value!),
    [TELEMETRY_KEY, OLD_TELEMETRY],
  );
  await openApp(page);
  const spot = (data.spots as Array<{ id: string; name: string }>).find(
    (item) => item.id === 'shirakawa-science-museum-bench',
  )!;
  // ほかのピンが重なっていても開けるよう、キーボードで選ぶ
  const pin = page.locator(`button[data-spot-id="${spot.id}"]`);
  await expect(pin).toBeAttached();
  await pin.focus();
  await page.keyboard.press('Enter');
  const peek = page.getByRole('region', { name: spot.name });
  await expect(peek).toBeVisible();
  const detailButton = peek.getByRole('button', {
    name: '詳細を見る',
    exact: true,
  });
  // 選んだ直後は小さい表示（詳細は開いていない）
  await expect(detailButton).toHaveAttribute('aria-expanded', 'false');
  await expect(
    peek.getByRole('link', { name: /^Googleマップで徒歩ルート/ }),
  ).toBeVisible();
  for (const name of ['保存', '共有', '一覧で詳細を見る']) {
    await expect(peek.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await expect(peek.getByRole('button', { name: /LINE/ })).toHaveCount(0);
  await expectNoRemovedWords(peek);
  await expectControlsInside(page, peek);
  // peek の最後はボタンの行（その下に別の行が無い）。行は画面の中に収まっている
  expect(
    await peek.evaluate((el) =>
      Array.from(el.lastElementChild?.querySelectorAll('button') ?? []).map(
        (button) => button.textContent,
      ),
    ),
  ).toEqual(['詳細を見る', '保存', '共有', '一覧で詳細を見る']);
  const peekBox = (await peek.boundingBox())!;
  const actionsBox = (await peek.locator('> :last-child').boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(actionsBox.y + actionsBox.height).toBeLessThanOrEqual(
    peekBox.y + peekBox.height + 0.5,
  );
  expect(peekBox.y + peekBox.height).toBeLessThanOrEqual(viewport.height + 0.5);
  await expectHealthy(page);

  // 本物の「保存」は動く（ログインしていないときは端末に保存する）
  await peek.getByRole('button', { name: '保存', exact: true }).click();
  await expect(
    peek.getByRole('button', { name: '保存済み', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(
    await page.evaluate(() => localStorage.getItem('lespot.favorites.v1')),
  ).toBe(JSON.stringify([spot.id]));
  await expectHealthy(page);

  // 詳細：評価の仮ボタンと LINE の案内は無く、口コミと出典・確認日はある
  await detailButton.click();
  await expect(
    peek.getByRole('button', { name: '口コミを見る' }),
  ).toBeVisible();
  await expect(peek.getByText('出典・確認日')).toBeVisible();
  await expect(peek.getByRole('button', { name: '評価する' })).toHaveCount(0);
  await expect(peek.getByRole('button', { name: /LINE/ })).toHaveCount(0);
  await expectNoRemovedWords(peek);
  await expectHealthy(page);

  // 以前の版の記録は、そのまま（作らない・書き換えない・消さない）
  expect(
    await page.evaluate((key) => localStorage.getItem(key), TELEMETRY_KEY),
  ).toBe(OLD_TELEMETRY);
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

test('while the map is still loading: no axe violations (the heading order does not skip a level)', async ({
  page,
}) => {
  // 地図は遅れて読み込む部品。負荷が高いと読み込み中の表示のまま axe が動く（2026-12-12 にまれに落ちた）。
  // ここではわざと遅らせて、読み込み中の表示を確かめる
  await page.route('**/assets/MapView-*.js', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.continue();
  });
  await openApp(page);
  await expect(
    page.getByRole('heading', { name: '地図を準備しています…' }),
  ).toBeVisible();
  await expectHealthy(page);
});
