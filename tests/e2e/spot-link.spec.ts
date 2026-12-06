import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 個別スポットを共有するURL（I-22）：/?spot=<スポットID> で詳細を開く、開閉をURLへ反映する、「共有」ボタン。
// API は Cloudflare Worker にしか無いので、ここでは応答を差し替える。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8'));
const NOT_FOUND = '共有されたスポットが見つかりませんでした';

async function expectAccessible(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

/** パス・クエリ・ハッシュ（origin を除く） */
function pathOf(page: Page): string {
  const url = new URL(page.url());
  return `${url.pathname}${url.search}${url.hash}`;
}

const heading = (page: Page, name: string) =>
  page.getByRole('heading', { name, level: 2 });
const closeButton = (page: Page) =>
  page.getByRole('button', { name: 'スポット詳細を閉じる' });

/** 共有シートの無いブラウザにして、クリップボードへ書いた文字を覚える */
async function stubClipboard(page: Page) {
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.defineProperty(window, '__copied', { value: copied });
    Object.defineProperty(navigator, 'share', {
      value: undefined,
      configurable: true,
    });
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: (text: string) => {
          copied.push(text);
          return Promise.resolve();
        },
      },
      configurable: true,
    });
  });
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

test('opens the place details from a shared URL and copies the link', async ({
  page,
  baseURL,
}) => {
  await stubClipboard(page);
  await page.goto('/?spot=noritake-garden');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  // 検索語を入れず、絞り込みも変えない
  await expect(page.getByLabel('スポット名・場所')).toHaveValue('');
  await expect(
    page.getByRole('button', { name: '検索条件を開く', exact: true }),
  ).toBeVisible();
  expect(pathOf(page)).toBe('/?spot=noritake-garden');
  await expectAccessible(page);

  // 「共有」はキーボードで押せる。入るのは <origin>/?spot=<ID> だけ
  const share = page.getByRole('button', { name: '共有', exact: true });
  await share.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('status').filter({ hasText: 'リンクをコピーしました' }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { __copied: string[] }).__copied,
    ),
  ).toEqual([`${new URL(baseURL!).origin}/?spot=noritake-garden`]);
  await expectAccessible(page);

  // 展開した詳細でも「共有」がある
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click();
  await expect(share).toBeVisible();
  await expectAccessible(page);
});

test('passes the spot name and URL to the share sheet', async ({
  page,
  baseURL,
}) => {
  await page.addInitScript(() => {
    const shared: unknown[] = [];
    Object.defineProperty(window, '__shared', { value: shared });
    Object.defineProperty(navigator, 'share', {
      value: (payload: unknown) => {
        shared.push(payload);
        return Promise.resolve();
      },
      configurable: true,
    });
  });
  await page.goto('/?utm_source=x&spot=noritake-garden#spot-map');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await page.getByRole('button', { name: '共有', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __shared: unknown[] }).__shared,
      ),
    )
    .toEqual([
      {
        title: 'ノリタケの森',
        url: `${new URL(baseURL!).origin}/?spot=noritake-garden`,
      },
    ]);
  // 共有シートを使えたときは、コピーの知らせを出さない
  await expect(page.getByText(/リンクをコピー/)).toHaveCount(0);
});

for (const [label, query, raw] of [
  ['an unknown id', 'spot=does-not-exist', 'does-not-exist'],
  ['a malformed value', 'spot=%3Cscript%3E', '<script>'],
] as const) {
  test(`falls back to the normal screen for ${label}`, async ({ page }) => {
    await page.goto(`/?${query}`);
    await expect(
      page.getByRole('status').filter({ hasText: NOT_FOUND }),
    ).toBeVisible();
    await expect(closeButton(page)).toHaveCount(0);
    await expect.poll(() => pathOf(page)).toBe('/');
    // URLの値そのものは画面に描かない
    expect(await page.locator('body').innerText()).not.toContain(raw);
    await expectAccessible(page);
    // 通常の画面として使える
    await page.getByRole('button', { name: '通知を閉じる' }).click();
    await page.getByRole('button', { name: /スポット一覧を開く/ }).click();
    await expect(page.getByRole('article').first()).toBeVisible();
  });
}

test('keeps the spot in the URL while loading fails and opens it after a retry', async ({
  page,
}) => {
  let fail = true;
  await page.route('**/api/spots', (r) =>
    fail ? r.fulfill({ status: 500 }) : r.fulfill({ json: data }),
  );
  await page.goto('/?spot=noritake-garden');
  await expect(page.getByRole('alert')).toBeVisible();
  expect(pathOf(page)).toBe('/?spot=noritake-garden');
  fail = false;
  await page.getByRole('button', { name: '再試行' }).click();
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  expect(pathOf(page)).toBe('/?spot=noritake-garden');
});

test('writes the open spot to the URL without adding history entries', async ({
  page,
}) => {
  await page.goto('/?utm_source=x#spot-map');
  await expect(
    page.getByRole('button', { name: /スポット一覧を開く（\d+件）/ }),
  ).toBeVisible();
  const before = await page.evaluate(() => history.length);

  // 検索の候補から開く
  await page.getByLabel('スポット名・場所').fill('ノリタケ');
  await page.getByRole('option', { name: /ノリタケの森/ }).click();
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expect
    .poll(() => pathOf(page))
    .toBe('/?utm_source=x&spot=noritake-garden#spot-map');

  // × で閉じると spot だけが消える
  await closeButton(page).click();
  await expect.poll(() => pathOf(page)).toBe('/?utm_source=x#spot-map');

  // 別のスポットへ切り替えると、そのIDに変わる
  await page.getByLabel('スポット名・場所').fill('鶴舞');
  await page.getByRole('option', { name: /鶴舞公園/ }).click();
  await expect(heading(page, '鶴舞公園')).toBeVisible();
  await expect
    .poll(() => pathOf(page))
    .toBe('/?utm_source=x&spot=tsuruma-park#spot-map');

  // Escape で閉じても消える
  await closeButton(page).focus();
  await page.keyboard.press('Escape');
  await expect(closeButton(page)).toHaveCount(0);
  await expect.poll(() => pathOf(page)).toBe('/?utm_source=x#spot-map');

  expect(await page.evaluate(() => history.length)).toBe(before);
});

test('returns to the same state with the browser back button', async ({
  page,
}) => {
  // spot のあるURLから規約ページへ行って戻る
  await page.goto('/?spot=tsuruma-park');
  await expect(heading(page, '鶴舞公園')).toBeVisible();
  await page.goto('/terms.html');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    '利用規約',
  );
  await page.goBack();
  await expect(heading(page, '鶴舞公園')).toBeVisible();
  expect(pathOf(page)).toBe('/?spot=tsuruma-park');

  // 詳細を閉じてから規約ページへ行って戻ると、詳細は出ない
  await closeButton(page).click();
  await expect.poll(() => pathOf(page)).toBe('/');
  await page.goto('/terms.html');
  await page.goBack();
  await expect(
    page.getByRole('button', { name: /スポット一覧を開く（\d+件）/ }),
  ).toBeVisible();
  await expect(closeButton(page)).toHaveCount(0);
  expect(pathOf(page)).toBe('/');
});

test('does not put a user post in the URL', async ({ page }) => {
  await page.route('**/api/submissions', (r) =>
    r.fulfill({
      json: {
        submissions: [
          {
            id: '11111111-1111-4111-8111-111111111111',
            name: '架空テスト用の投稿ベンチ',
            category: 'rest',
            lat: 35.1702,
            lon: 136.9092,
            cost: 'unknown',
            note: 'テスト用の目印',
            authorName: 'のだ',
          },
        ],
      },
    }),
  );
  await page.goto('/');
  const pin = page.getByRole('button', {
    name: '架空テスト用の投稿ベンチ（利用者の投稿）を選択',
  });
  await expect(pin).toBeVisible();
  await pin.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: '架空テスト用の投稿ベンチ' }),
  ).toBeVisible();
  expect(pathOf(page)).toBe('/');
  await expect(
    page.getByRole('button', { name: '共有', exact: true }),
  ).toHaveCount(0);
});

// ---- レビュー指摘への対応分：実ブラウザの popstate（ページ内リンク、戻る・進む） ----

/** 描き直しを待つ */
async function nextFrames(page: Page) {
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
}

/** ピンからスポットを開く（キーボード） */
async function openFromPin(page: Page, id: string) {
  const pin = page.locator(`button[data-spot-id="${id}"]`);
  await expect(pin).toBeAttached();
  await pin.focus();
  await page.keyboard.press('Enter');
}

test('keeps the expanded details when the skip link is activated', async ({
  page,
}) => {
  await page.goto('/');
  const listButton = page.getByRole('button', { name: /スポット一覧を開く/ });
  await expect(listButton).toHaveAccessibleName(/（\d+件）/);
  await openFromPin(page, 'tsuruma-park');
  await expect(heading(page, '鶴舞公園')).toBeVisible();
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click();
  const toggle = page.getByRole('button', {
    name: '詳細を閉じる',
    exact: true,
  });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(() => pathOf(page)).toBe('/?spot=tsuruma-park');
  // 起点が動くと件数が変わりうるので、押す前の件数を覚えておく
  const countBefore = await listButton.getAttribute('aria-label');

  // 「地図へスキップ」はページ内リンク。押すとハッシュが変わり、popstate が届く
  await page.evaluate(() => {
    const fired: string[] = [];
    Object.defineProperty(window, '__popstates', { value: fired });
    window.addEventListener('popstate', () => fired.push(location.href));
  });
  await page.getByRole('link', { name: '地図へスキップ' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => pathOf(page)).toBe('/?spot=tsuruma-park#spot-map');
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __popstates: string[] }).__popstates,
      ),
    )
    .toHaveLength(1);
  await nextFrames(page);

  // 展開・詳細・URLの spot・起点（件数）はそのまま
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(heading(page, '鶴舞公園')).toBeVisible();
  expect(pathOf(page)).toBe('/?spot=tsuruma-park#spot-map');
  expect(await listButton.getAttribute('aria-label')).toBe(countBefore);

  // ブラウザの「戻る」「進む」で同じスポットのURLの間を行き来しても、展開は保たれる
  await page.goBack();
  await expect.poll(() => pathOf(page)).toBe('/?spot=tsuruma-park');
  await nextFrames(page);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.goForward();
  await expect.poll(() => pathOf(page)).toBe('/?spot=tsuruma-park#spot-map');
  await nextFrames(page);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(heading(page, '鶴舞公園')).toBeVisible();
});

test('follows the URL when back and forward move between history entries', async ({
  page,
}) => {
  await page.goto('/');
  await expect(
    page.getByRole('button', { name: /スポット一覧を開く（\d+件）/ }),
  ).toBeVisible();
  // 履歴1：鶴舞公園を開いたURL
  await openFromPin(page, 'tsuruma-park');
  await expect(heading(page, '鶴舞公園')).toBeVisible();
  await expect.poll(() => pathOf(page)).toBe('/?spot=tsuruma-park');
  // 履歴2：スキップリンクで1件増え、そこでノリタケの森へ切り替える
  await page.getByRole('link', { name: '地図へスキップ' }).focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => pathOf(page)).toBe('/?spot=tsuruma-park#spot-map');
  await openFromPin(page, 'noritake-garden');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expect.poll(() => pathOf(page)).toBe('/?spot=noritake-garden#spot-map');

  // 戻る：履歴1のスポットが開く
  await page.goBack();
  await expect(heading(page, '鶴舞公園')).toBeVisible();
  expect(pathOf(page)).toBe('/?spot=tsuruma-park');
  // 進む：履歴2のスポットが開く
  await page.goForward();
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  expect(pathOf(page)).toBe('/?spot=noritake-garden#spot-map');

  // 履歴2で詳細を閉じる → 戻ると履歴1のスポットが開き、進むと詳細が閉じる
  await closeButton(page).click();
  await expect.poll(() => pathOf(page)).toBe('/#spot-map');
  await page.goBack();
  await expect(heading(page, '鶴舞公園')).toBeVisible();
  expect(pathOf(page)).toBe('/?spot=tsuruma-park');
  await page.goForward();
  await expect(closeButton(page)).toHaveCount(0);
  expect(pathOf(page)).toBe('/#spot-map');
});

// ---- ここから下はテスト役の追加分（完了条件 1・6・9・12・13 の補強） ----

test('leaves the search box empty and the filter count at zero', async ({
  page,
}) => {
  await page.goto('/?spot=noritake-garden');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expect(page.getByLabel('スポット名・場所')).toHaveValue('');
  // 絞り込みの件数が付くと「検索条件を開く（N件を指定中）」になる
  await expect(
    page.getByRole('button', { name: /^検索条件を開く/ }),
  ).toHaveAttribute('aria-label', '検索条件を開く');
  await expect(page.getByText(/件を指定中/)).toHaveCount(0);
  // 検索の履歴にも入れない
  expect(
    await page.evaluate(() => localStorage.getItem('lespot.searchHistory.v1')),
  ).toBeNull();
});

test('writes the spot to the URL from a pin and from the list without adding history entries', async ({
  page,
}) => {
  await page.goto('/');
  const listButton = page.getByRole('button', {
    name: /スポット一覧を開く（\d+件）/,
  });
  await expect(listButton).toBeVisible();
  const before = await page.evaluate(() => history.length);

  // ピンから開く（キーボード）
  const pin = page.locator('button[data-spot-id="tsuruma-park"]');
  await expect(pin).toBeAttached();
  await pin.focus();
  await page.keyboard.press('Enter');
  await expect(heading(page, '鶴舞公園')).toBeVisible();
  await expect.poll(() => pathOf(page)).toBe('/?spot=tsuruma-park');
  expect(await page.evaluate(() => history.length)).toBe(before);

  // 別のピンへ切り替える
  const other = page.locator('button[data-spot-id="noritake-garden"]');
  await other.focus();
  await page.keyboard.press('Enter');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expect.poll(() => pathOf(page)).toBe('/?spot=noritake-garden');
  await closeButton(page).click();
  await expect.poll(() => pathOf(page)).toBe('/');
  expect(await page.evaluate(() => history.length)).toBe(before);

  // 一覧から開く。一覧を出している間は付けない
  await listButton.click();
  const card = page
    .locator('#results')
    .getByRole('button', { name: '鶴舞公園', exact: true });
  await expect(card).toBeVisible();
  expect(pathOf(page)).toBe('/');
  await card.click();
  await expect(heading(page, '鶴舞公園')).toBeVisible();
  await expect.poll(() => pathOf(page)).toBe('/?spot=tsuruma-park');

  // 絞り込みの変更で詳細が閉じると消える
  await page.getByLabel('スポット名・場所').fill('ノリ');
  await expect(closeButton(page)).toHaveCount(0);
  await expect.poll(() => pathOf(page)).toBe('/');
  expect(await page.evaluate(() => history.length)).toBe(before);
});

test('says the link could not be copied when neither sharing nor the clipboard exists', async ({
  page,
}) => {
  await page.addInitScript(() => {
    for (const name of ['share', 'clipboard'])
      Object.defineProperty(navigator, name, {
        value: undefined,
        configurable: true,
      });
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?spot=noritake-garden');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await page.getByRole('button', { name: '共有', exact: true }).click();
  await expect(
    page.getByRole('status').filter({
      hasText:
        'リンクをコピーできませんでした。アドレスバーのURLを共有してください',
    }),
  ).toBeVisible();
  // 画面は壊れない
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  expect(pathOf(page)).toBe('/?spot=noritake-garden');
  expect(errors).toEqual([]);
  await expectAccessible(page);
  await closeButton(page).click();
  await expect(
    page.getByRole('button', { name: /スポット一覧を開く（\d+件）/ }),
  ).toBeVisible();
});

test('keeps the linked details open when the location arrives right after they open', async ({
  page,
}) => {
  // 現在地を届ける時点をテストで決める（詳細が出た直後に最初の現在地、その後に更新）
  await page.addInitScript(() => {
    type Success = (position: unknown) => void;
    const handlers: { located: Success | null; watched: Success | null } = {
      located: null,
      watched: null,
    };
    const at = (latitude: number, longitude: number) => ({
      coords: { latitude, longitude, accuracy: 20 },
      timestamp: 0,
    });
    Object.defineProperty(window, '__geo', {
      value: {
        ready: () => handlers.located !== null,
        watching: () => handlers.watched !== null,
        first: (lat: number, lon: number) => handlers.located?.(at(lat, lon)),
        update: (lat: number, lon: number) => handlers.watched?.(at(lat, lon)),
      },
    });
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        getCurrentPosition: (success: Success) => {
          handlers.located = success;
        },
        watchPosition: (success: Success) => {
          handlers.watched = success;
          return 1;
        },
        clearWatch: () => undefined,
      },
      configurable: true,
    });
  });
  type Geo = {
    ready: () => boolean;
    watching: () => boolean;
    first: (lat: number, lon: number) => void;
    update: (lat: number, lon: number) => void;
  };
  await page.goto('/?spot=noritake-garden');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { __geo: Geo }).__geo.ready()),
    )
    .toBe(true);
  await page.evaluate(() =>
    (window as unknown as { __geo: Geo }).__geo.first(34.95, 137.17),
  );
  await expect(page.getByRole('img', { name: '現在地' })).toBeAttached();
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as { __geo: Geo }).__geo.watching(),
      ),
    )
    .toBe(true);
  await page.evaluate(() =>
    (window as unknown as { __geo: Geo }).__geo.update(34.9512, 137.1712),
  );
  // 描き直しを待ってから確かめる
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expect(closeButton(page)).toBeVisible();
  expect(pathOf(page)).toBe('/?spot=noritake-garden');
});

test.describe('sharing with a current location far from the spot', () => {
  test.use({
    geolocation: { latitude: 34.95, longitude: 137.17 },
    permissions: ['geolocation'],
  });

  test('shares and requests nothing that contains the current location', async ({
    page,
    baseURL,
  }) => {
    await page.addInitScript(() => {
      const shared: unknown[] = [];
      Object.defineProperty(window, '__shared', { value: shared });
      Object.defineProperty(navigator, 'share', {
        value: (payload: unknown) => {
          shared.push(payload);
          return Promise.resolve();
        },
        configurable: true,
      });
    });
    const requested: string[] = [];
    page.on('request', (request) => {
      requested.push(`${request.url()} ${request.postData() ?? ''}`);
    });
    await page.goto('/?spot=noritake-garden');
    await expect(heading(page, 'ノリタケの森')).toBeVisible();
    await expect(page.getByRole('img', { name: '現在地' })).toBeAttached();
    await page.getByRole('button', { name: '共有', exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as { __shared: unknown[] }).__shared,
        ),
      )
      .toEqual([
        {
          title: 'ノリタケの森',
          url: `${new URL(baseURL!).origin}/?spot=noritake-garden`,
        },
      ]);
    const stored = await page.evaluate(() =>
      JSON.stringify([
        location.href,
        { ...localStorage },
        { ...sessionStorage },
        (window as unknown as { __shared: unknown[] }).__shared,
      ]),
    );
    for (const value of ['34.95', '137.17', 'token', 'Bearer'])
      expect(stored).not.toContain(value);
    // URLに書くのは spot だけ
    expect([...new URL(page.url()).searchParams.keys()]).toEqual(['spot']);
    // 通信にも現在地を載せない
    for (const line of requested) {
      expect(line).not.toContain('34.95');
      expect(line).not.toContain('137.17');
    }
  });
});

test.describe('with a current location far from the spot', () => {
  // スポットから3kmより遠い、スポットの範囲内の座標
  test.use({
    geolocation: { latitude: 34.95, longitude: 137.17 },
    permissions: ['geolocation'],
  });

  test('keeps the linked details open and writes no coordinates', async ({
    page,
    context,
  }) => {
    // ブラウザの位置情報はそのまま使い、更新（watchPosition）が画面へ届いたことだけを数える。
    // 固定の時間で待たず、届いた緯度を見てから確かめる（値はメモリだけに持つ）
    await page.addInitScript(() => {
      const watched: number[] = [];
      Object.defineProperty(window, '__watchedLatitudes', { value: watched });
      const geolocation = navigator.geolocation;
      const original = geolocation.watchPosition.bind(geolocation);
      geolocation.watchPosition = (success, error, options) =>
        original(
          (position) => {
            watched.push(position.coords.latitude);
            success(position);
          },
          error,
          options,
        );
    });
    await page.goto('/?spot=noritake-garden');
    await expect(heading(page, 'ノリタケの森')).toBeVisible();
    // 現在地が取れた（現在地の印が地図に出る）後も、詳細は出たまま
    await expect(page.getByRole('img', { name: '現在地' })).toBeAttached();
    await expect(heading(page, 'ノリタケの森')).toBeVisible();
    await expect(page.getByText(/徒歩約\d+分/).first()).toBeVisible();

    // 現在地が更新された後も出たまま
    await context.setGeolocation({ latitude: 34.9512, longitude: 137.1712 });
    await expect
      .poll(() =>
        page.evaluate(() =>
          (
            window as unknown as { __watchedLatitudes: number[] }
          ).__watchedLatitudes.includes(34.9512),
        ),
      )
      .toBe(true);
    // 描き直しを待ってから確かめる
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );
    await expect(heading(page, 'ノリタケの森')).toBeVisible();
    expect(pathOf(page)).toBe('/?spot=noritake-garden');

    // URLとストレージに現在地の数値を書かない
    const stored = await page.evaluate(() =>
      JSON.stringify([
        location.href,
        { ...localStorage },
        { ...sessionStorage },
      ]),
    );
    for (const value of ['34.95', '137.17'])
      expect(stored).not.toContain(value);
  });
});

// ---- ここから下はテスト役の追加分（指摘対応の再検証：スキップリンクの後の操作、絞り込み中の「戻る」、二度押し） ----

/** 「地図へスキップ」を Enter で押す */
async function pressSkipLink(page: Page) {
  await page.getByRole('link', { name: '地図へスキップ' }).focus();
  await page.keyboard.press('Enter');
}

test('closes and switches spots normally after the skip link is activated', async ({
  page,
}) => {
  await page.goto('/');
  await expect(
    page.getByRole('button', { name: /スポット一覧を開く（\d+件）/ }),
  ).toBeVisible();
  await openFromPin(page, 'tsuruma-park');
  await expect(heading(page, '鶴舞公園')).toBeVisible();
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click();
  await expect.poll(() => pathOf(page)).toBe('/?spot=tsuruma-park');
  await pressSkipLink(page);
  await expect.poll(() => pathOf(page)).toBe('/?spot=tsuruma-park#spot-map');
  await nextFrames(page);
  const afterSkip = await page.evaluate(() => history.length);

  // × で閉じると spot だけが消え、ハッシュは残る
  await closeButton(page).click();
  await expect(closeButton(page)).toHaveCount(0);
  await expect.poll(() => pathOf(page)).toBe('/#spot-map');

  // 別のスポットを開くと、そのIDになる。peek で開く
  await openFromPin(page, 'noritake-garden');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expect.poll(() => pathOf(page)).toBe('/?spot=noritake-garden#spot-map');
  await expect(
    page.getByRole('button', { name: '詳細を見る', exact: true }),
  ).toHaveAttribute('aria-expanded', 'false');

  // Escape で閉じても消える。スキップリンクの後の開閉では履歴が増えない
  await closeButton(page).focus();
  await page.keyboard.press('Escape');
  await expect(closeButton(page)).toHaveCount(0);
  await expect.poll(() => pathOf(page)).toBe('/#spot-map');
  expect(await page.evaluate(() => history.length)).toBe(afterSkip);
});

test('does not open a spot hidden by the search on back, and opens it once the search is cleared', async ({
  page,
}) => {
  await page.goto('/');
  await expect(
    page.getByRole('button', { name: /スポット一覧を開く（\d+件）/ }),
  ).toBeVisible();
  // 履歴1：鶴舞公園を開いたURL。スキップリンクで履歴2へ
  await openFromPin(page, 'tsuruma-park');
  await expect(heading(page, '鶴舞公園')).toBeVisible();
  await expect.poll(() => pathOf(page)).toBe('/?spot=tsuruma-park');
  await pressSkipLink(page);
  await expect.poll(() => pathOf(page)).toBe('/?spot=tsuruma-park#spot-map');

  // 鶴舞公園が結果から外れる絞り込み（詳細は閉じる）
  const search = page.getByLabel('スポット名・場所');
  await search.fill('ノリタケ');
  await expect(closeButton(page)).toHaveCount(0);
  await expect.poll(() => pathOf(page)).toBe('/#spot-map');
  await expect(page.locator('button[data-spot-id="tsuruma-park"]')).toHaveCount(
    0,
  );

  // 戻る：履歴1のスポットは絞り込みで結果に無いので開かず、spot を外す
  await page.goBack();
  await expect.poll(() => pathOf(page)).toBe('/');
  await nextFrames(page);
  await expect(closeButton(page)).toHaveCount(0);
  await expect(search).toHaveValue('ノリタケ');
  await expect(page.getByText(NOT_FOUND)).toHaveCount(0);
  expect(pathOf(page)).toBe('/');

  // 絞り込みを外すと、同じスポットをピンから普通に開ける
  await search.fill('');
  await openFromPin(page, 'tsuruma-park');
  await expect(heading(page, '鶴舞公園')).toBeVisible();
  await expect.poll(() => pathOf(page)).toBe('/?spot=tsuruma-park');
});

test('keeps the expanded linked details open across location updates after the skip link', async ({
  page,
}) => {
  // 現在地を届ける時点をテストで決める
  await page.addInitScript(() => {
    type Success = (position: unknown) => void;
    const handlers: { located: Success | null; watched: Success | null } = {
      located: null,
      watched: null,
    };
    const at = (latitude: number, longitude: number) => ({
      coords: { latitude, longitude, accuracy: 20 },
      timestamp: 0,
    });
    Object.defineProperty(window, '__geo', {
      value: {
        ready: () => handlers.located !== null,
        watching: () => handlers.watched !== null,
        first: (lat: number, lon: number) => handlers.located?.(at(lat, lon)),
        update: (lat: number, lon: number) => handlers.watched?.(at(lat, lon)),
      },
    });
    Object.defineProperty(navigator, 'geolocation', {
      value: {
        getCurrentPosition: (success: Success) => {
          handlers.located = success;
        },
        watchPosition: (success: Success) => {
          handlers.watched = success;
          return 1;
        },
        clearWatch: () => undefined,
      },
      configurable: true,
    });
  });
  type Geo = {
    ready: () => boolean;
    watching: () => boolean;
    first: (lat: number, lon: number) => void;
    update: (lat: number, lon: number) => void;
  };
  await page.goto('/?spot=noritake-garden');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click();
  const toggle = page.getByRole('button', {
    name: '詳細を閉じる',
    exact: true,
  });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await pressSkipLink(page);
  await expect.poll(() => pathOf(page)).toBe('/?spot=noritake-garden#spot-map');
  await nextFrames(page);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');

  // スポットから3kmより遠い現在地が届き、その後に更新される
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { __geo: Geo }).__geo.ready()),
    )
    .toBe(true);
  await page.evaluate(() =>
    (window as unknown as { __geo: Geo }).__geo.first(34.95, 137.17),
  );
  await expect(page.getByRole('img', { name: '現在地' })).toBeAttached();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as { __geo: Geo }).__geo.watching(),
      ),
    )
    .toBe(true);
  await page.evaluate(() =>
    (window as unknown as { __geo: Geo }).__geo.update(34.9512, 137.1712),
  );
  await nextFrames(page);
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(pathOf(page)).toBe('/?spot=noritake-garden#spot-map');
  const stored = await page.evaluate(() =>
    JSON.stringify([location.href, { ...localStorage }, { ...sessionStorage }]),
  );
  for (const value of ['34.95', '137.17']) expect(stored).not.toContain(value);
});

test('shows nothing when the share button is pressed again while the share sheet is open', async ({
  page,
}) => {
  // 1回目の共有シートは開いたまま。開いている間の2回目は InvalidStateError になる
  await page.addInitScript(() => {
    const log = { calls: 0, copied: [] as string[] };
    Object.defineProperty(window, '__share', { value: log });
    Object.defineProperty(navigator, 'share', {
      value: () => {
        log.calls += 1;
        return log.calls === 1
          ? new Promise(() => undefined)
          : Promise.reject(new DOMException('busy', 'InvalidStateError'));
      },
      configurable: true,
    });
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: (text: string) => {
          log.copied.push(text);
          return Promise.resolve();
        },
      },
      configurable: true,
    });
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/?spot=noritake-garden');
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  const share = page.getByRole('button', { name: '共有', exact: true });
  await share.click();
  await share.click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { __share: { calls: number } }).__share,
      ),
    )
    .toEqual({ calls: 2, copied: [] });
  await nextFrames(page);
  // シートの裏でコピーせず、知らせも出さない
  await expect(page.getByText(/リンクをコピー/)).toHaveCount(0);
  expect(
    await page.evaluate(
      () => (window as unknown as { __share: { copied: string[] } }).__share,
    ),
  ).toEqual({ calls: 2, copied: [] });
  await expect(heading(page, 'ノリタケの森')).toBeVisible();
  expect(pathOf(page)).toBe('/?spot=noritake-garden');
  expect(errors).toEqual([]);
});
