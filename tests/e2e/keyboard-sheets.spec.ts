import { readFileSync } from 'node:fs';
import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// シート（モーダル）とパネル（非モーダル）を、キーボードだけで開いて閉じる。
// モーダルは開くと見出しへフォーカスし、Tab はシートの中で折り返し、Escape で閉じて開いた元へ戻る。
// パネルは地図を操作しながら見るので閉じ込めず、Escape で閉じて開いた元へ戻る。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8'));

async function expectNoAxeViolations(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

/** いまのフォーカスが、その要素の中にあるか */
async function focusIsInside(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) =>
    element.contains(document.activeElement),
  );
}

async function expectModalKeyboard(
  page: Page,
  opener: Locator,
  dialogName: string,
) {
  await expect(opener).toBeVisible();
  await opener.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: dialogName });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: dialogName })).toBeFocused();
  await expectNoAxeViolations(page);

  // 止まった要素を数える。2つ以上に止まり、× と最後の要素の両方に止まること
  // （閉じ込めても、1か所に止まり続けるだけでは使えない）
  const stops = new Set<number>();
  let closeStopped = false;
  let lastStopped = false;
  const record = async () => {
    const stop = await dialog.evaluate((element) => {
      const active = document.activeElement as HTMLElement | null;
      const items = Array.from(
        element.querySelectorAll<HTMLElement>(
          'a[href], button, input, select, textarea, summary',
        ),
      ).filter(
        (item) =>
          !item.matches(':disabled') &&
          item.checkVisibility({ visibilityProperty: true }),
      );
      return {
        inside: element.contains(active),
        index: active ? items.indexOf(active) : -1,
        count: items.length,
        isClose: /を閉じる$/.test(active?.getAttribute('aria-label') ?? ''),
      };
    });
    expect(stop.inside).toBe(true);
    stops.add(stop.index);
    if (stop.isClose) closeStopped = true;
    if (stop.index === stop.count - 1) lastStopped = true;
  };
  for (let i = 0; i < 15; i += 1) {
    await page.keyboard.press('Tab');
    await record();
  }
  for (let i = 0; i < 15; i += 1) {
    await page.keyboard.press('Shift+Tab');
    await record();
  }
  expect(stops.size).toBeGreaterThanOrEqual(2);
  expect(stops.has(-1)).toBe(false);
  expect(closeStopped).toBe(true);
  expect(lastStopped).toBe(true);

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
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

test('the saved places sheet keeps the focus inside and returns it on Escape', async ({
  page,
}) => {
  // 端末内に保存した場所を2件入れておく（シートに × 以外の止まる先を作る）
  const ids = (data.spots as { id: string }[]).slice(0, 2).map((s) => s.id);
  await page.addInitScript((saved) => {
    window.localStorage.setItem('lespot.favorites.v1', JSON.stringify(saved));
  }, ids);
  await page.goto('/');
  const opener = page.getByRole('button', { name: /^保存済みの場所/ });
  await expectModalKeyboard(page, opener, '保存済みの場所');

  // 「保存をやめる」を押すと、その行が消えるので次の行の「保存をやめる」へ移る
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: '保存済みの場所' });
  const removes = dialog.getByRole('button', { name: /の保存をやめる$/ });
  await expect(removes).toHaveCount(2);
  await removes.first().focus();
  await page.keyboard.press('Enter');
  await expect(removes).toHaveCount(1);
  await expect(removes.first()).toBeFocused();
  // 最後の1件では見出しへ
  await page.keyboard.press('Enter');
  await expect(removes).toHaveCount(0);
  await expect(
    dialog.getByRole('heading', { name: '保存済みの場所' }),
  ).toBeFocused();
});

test('the account sheet keeps the focus inside and returns it on Escape', async ({
  page,
}) => {
  await page.route('**/api/auth-providers', (r) =>
    r.fulfill({ status: 404, body: '' }),
  );
  await page.goto('/');
  const opener = page.getByRole('button', { name: 'アカウント' });
  await expect(opener).toBeVisible();
  await opener.focus();
  await page.keyboard.press('Enter');
  await expect(
    page
      .getByRole('dialog', { name: 'アカウント' })
      .getByText(/ログインは準備中です/),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'アカウント' })).toHaveCount(0);
  await expectModalKeyboard(page, opener, 'アカウント');
});

test('the post sheet keeps the focus inside and returns it on Escape', async ({
  page,
}) => {
  await page.route('**/api/auth-providers', (r) =>
    r.fulfill({ json: { google: true, line: true } }),
  );
  await page.route('**/api/auth/get-session', (r) => r.fulfill({ json: null }));
  await page.goto('/');
  const opener = page.getByRole('button', { name: '投稿', exact: true });
  await expect(opener).toBeVisible();
  await opener.focus();
  await page.keyboard.press('Enter');
  // 未ログインの案内が出てから確かめる（読み込み中の表示と入れ替わるため）
  await expect(
    page
      .getByRole('dialog', { name: 'スポットを投稿' })
      .getByRole('button', { name: 'ログインして投稿する' }),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('dialog', { name: 'スポットを投稿' }),
  ).toHaveCount(0);
  await expectModalKeyboard(page, opener, 'スポットを投稿');
});

test('the result list does not trap the focus and closes on Escape', async ({
  page,
}) => {
  await page.goto('/');
  const opener = page.getByRole('button', { name: /スポット一覧を開く/ });
  await expect(opener).toHaveAccessibleName(/件/);
  await opener.focus();
  await page.keyboard.press('Enter');
  const panel = page.locator('#results');
  await expect(panel.getByRole('article').first()).toBeVisible();
  // 開いてもフォーカスは一覧ボタンのまま（地図を操作しながら見る）
  await expect(opener).toBeFocused();
  await expect(page.locator('[inert]')).toHaveCount(0);

  /** パネルの中で操作できる（見えていて押せる）最初か最後の要素へフォーカスする */
  const focusEdge = (edge: 'first' | 'last') =>
    panel.evaluate((element, which) => {
      const items = Array.from(
        element.querySelectorAll<HTMLElement>('a[href], button, summary'),
      ).filter(
        (item) =>
          !(item as HTMLButtonElement).disabled &&
          item.checkVisibility({ visibilityProperty: true }),
      );
      (which === 'first' ? items[0] : items[items.length - 1])?.focus();
    }, edge);
  // パネルの最後から Tab、先頭から Shift+Tab で、パネルの外へ出られる（閉じ込めない）
  await focusEdge('last');
  expect(await focusIsInside(panel)).toBe(true);
  await page.keyboard.press('Tab');
  expect(await focusIsInside(panel)).toBe(false);
  await focusEdge('first');
  expect(await focusIsInside(panel)).toBe(true);
  await page.keyboard.press('Shift+Tab');
  expect(await focusIsInside(panel)).toBe(false);

  // パネルへ戻って Escape で閉じ、一覧ボタンへ戻る
  await panel.getByRole('button', { name: '結果一覧を閉じる' }).focus();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(opener).toBeFocused();
});

/** 投稿・アカウントを未ログインで開けるようにする */
async function routeSignedOut(page: Page) {
  await page.route('**/api/auth-providers', (r) =>
    r.fulfill({ json: { google: true, line: true } }),
  );
  await page.route('**/api/auth/get-session', (r) => r.fulfill({ json: null }));
}

const noritake = (data.spots as { id: string; name: string }[]).find(
  (spot) => spot.id === 'noritake-garden',
)!;

test('closing a sheet with the mouse leaves the page usable', async ({
  page,
}) => {
  await routeSignedOut(page);
  await page.goto('/');
  for (const [opener, name] of [
    ['保存済みの場所', '保存済みの場所'],
    ['アカウント', 'アカウント'],
    ['投稿', 'スポットを投稿'],
  ] as const) {
    await page
      .getByRole('button', { name: opener, exact: opener === '投稿' })
      .first()
      .click();
    const dialog = page.getByRole('dialog', { name });
    await expect(dialog).toBeVisible();
    await expect(page.locator('[inert]')).not.toHaveCount(0);
    await dialog
      .getByRole('button', { name: /閉じる/ })
      .first()
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('[inert]')).toHaveCount(0);
  }
  // 閉じた後は背景（一覧ボタン・地図のピン）をそのまま押せる
  await page.getByRole('button', { name: /スポット一覧を開く/ }).click();
  await expect(
    page.locator('#results').getByRole('article').first(),
  ).toBeVisible();
  await page.getByRole('button', { name: '結果一覧を閉じる' }).click();
  await page.getByLabel('スポット名・場所').fill('ノリタケ');
  await page.getByRole('option', { name: /ノリタケの森/ }).click();
  const close = page.getByRole('button', { name: 'スポット詳細を閉じる' });
  await close.click();
  await expect(close).toHaveCount(0);
  // 地図の中心に来たピンを、マウスで押す（inert が残っていると押せない）
  const pin = page.getByRole('button', { name: `${noritake.name}を選択` });
  const box = (await pin.locator('svg').first().boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(close).toBeVisible();
});

test('switching from the post sheet to the account sheet moves the focus and the inert', async ({
  page,
}) => {
  await routeSignedOut(page);
  await page.goto('/');
  const opener = page.getByRole('button', { name: '投稿', exact: true });
  await opener.focus();
  await page.keyboard.press('Enter');
  const post = page.getByRole('dialog', { name: 'スポットを投稿' });
  const login = post.getByRole('button', { name: 'ログインして投稿する' });
  await expect(login).toBeVisible();
  await login.focus();
  await page.keyboard.press('Enter');

  const account = page.getByRole('dialog', { name: 'アカウント' });
  await expect(account).toBeVisible();
  await expect(post).toHaveCount(0);
  await expect(
    account.getByRole('heading', { name: 'アカウント' }),
  ).toBeFocused();
  expect(await account.evaluate((e) => e.closest('[inert]') === null)).toBe(
    true,
  );
  for (let i = 0; i < 10; i += 1) {
    await page.keyboard.press('Tab');
    expect(await focusIsInside(account)).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(account).toHaveCount(0);
  await expect(page.locator('[inert]')).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('a toast shown while a sheet is open can be read and closed', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('スポット名・場所').click();
  const door = page.getByRole('button', { name: /マイリスト/ });
  await door.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', {
    name: 'この機能は近日公開予定です',
  });
  await expect(dialog.getByRole('heading')).toBeFocused();
  await dialog
    .getByRole('button', { name: /LINE公式アカウントを友だち追加/ })
    .click();
  const toast = page
    .getByRole('status')
    .filter({ hasText: 'LINE公式アカウントURL準備中' });
  await expect(toast).toBeVisible();
  // 通知は inert にしない（読み上げる）。Tab はシートの中から出ない
  expect(await toast.evaluate((e) => e.closest('[inert]') === null)).toBe(true);
  for (let i = 0; i < 8; i += 1) {
    await page.keyboard.press('Tab');
    expect(await focusIsInside(dialog)).toBe(true);
  }
  await toast.getByRole('button', { name: '通知を閉じる' }).click();
  await expect(toast).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[inert]')).toHaveCount(0);
});

test('spot details opened from a pin return the focus to the pin', async ({
  page,
}) => {
  await page.goto('/');
  const pin = page.getByRole('button', { name: `${noritake.name}を選択` });
  await pin.focus();
  await page.keyboard.press('Enter');
  const close = page.getByRole('button', { name: 'スポット詳細を閉じる' });
  await expect(close).toBeVisible();
  // 開いてもフォーカスはピンのまま（閉じ込めない）
  await expect(pin).toBeFocused();
  await expect(page.locator('[inert]')).toHaveCount(0);

  await close.focus();
  await page.keyboard.press('Escape');
  await expect(close).toHaveCount(0);
  await expect(pin).toBeFocused();

  await page.keyboard.press('Enter');
  await close.focus();
  await page.keyboard.press('Enter');
  await expect(close).toHaveCount(0);
  await expect(pin).toBeFocused();
});

test('a sheet opened from the spot details returns the focus into the details', async ({
  page,
}) => {
  await routeSignedOut(page);
  await page.route('**/api/reviews?**', (r) =>
    r.fulfill({ json: { reviews: [] } }),
  );
  await page.goto('/');
  const pin = page.getByRole('button', { name: `${noritake.name}を選択` });
  await pin.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click();
  await page.getByRole('button', { name: '口コミを見る' }).click();
  const login = page.getByRole('button', { name: 'ログインして書く' });
  await login.focus();
  await page.keyboard.press('Enter');
  const account = page.getByRole('dialog', { name: 'アカウント' });
  await expect(
    account.getByRole('heading', { name: 'アカウント' }),
  ).toBeFocused();
  // 1回目の Escape はシートだけを閉じ、詳細の中の元のボタンへ戻る
  await page.keyboard.press('Escape');
  await expect(account).toHaveCount(0);
  await expect(login).toBeFocused();
  await expect(page.locator('[inert]')).toHaveCount(0);
  // 2回目で詳細を閉じ、ピンへ戻る
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('button', { name: 'スポット詳細を閉じる' }),
  ).toHaveCount(0);
  await expect(pin).toBeFocused();
});

test('Escape in the search box closes only the suggestions, not the list', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: /スポット一覧を開く/ }).click();
  const panel = page.locator('#results');
  await expect(panel).toBeVisible();
  const box = page.getByRole('combobox', { name: 'スポット名・場所' });
  await box.fill('ノリタケ');
  const option = page.getByRole('option', { name: /ノリタケの森/ });
  await expect(option).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(option).toBeHidden();
  await expect(panel).toBeVisible();

  // 候補の中からの Escape も、候補だけを閉じて検索欄へ戻る
  await box.click();
  await box.fill('ノリタケ');
  await page.keyboard.press('ArrowDown');
  await expect(option).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(box).toBeFocused();
  await expect(panel).toBeVisible();
});

test('spot details opened from a search suggestion move the focus to the heading', async ({
  page,
}) => {
  await page.goto('/');
  const listButton = page.getByRole('button', { name: /スポット一覧を開く/ });
  await expect(listButton).toHaveAccessibleName(/件/);
  await page.getByLabel('スポット名・場所').fill('ノリタケ');
  const option = page.getByRole('option', { name: /ノリタケの森/ });
  await option.focus();
  await page.keyboard.press('Enter');
  // 候補は消えるので、詳細の見出しへ移す（body に落とさない）
  await expect(
    page.getByRole('heading', { name: 'ノリタケの森', level: 2 }),
  ).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(
    page.getByRole('button', { name: 'スポット詳細を閉じる' }),
  ).toHaveCount(0);
  // 開いた元が無いので、決まった戻り先（一覧ボタン）へ
  await expect(listButton).toBeFocused();
});

test('the "マイリスト" notice returns the focus to the saved places button', async ({
  page,
}, testInfo) => {
  // 検索欄の下の「マイリスト」は、PC・タブレットの幅で検索欄にフォーカスしたときに出る
  test.skip(testInfo.project.name !== 'desktop', 'PC の幅だけで出る');
  await page.goto('/');
  await page.getByLabel('スポット名・場所').focus();
  const myList = page.getByRole('button', { name: /マイリスト/ });
  await expect(myList).toBeVisible();
  await myList.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', {
    name: 'この機能は近日公開予定です',
  });
  await expect(dialog).toBeVisible();
  // 開いた元が残っていれば、そこへ戻す
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(myList).toBeFocused();

  // 開いている間に出た通知をマウスで閉じると、検索の画面ごと「マイリスト」が消える
  await page.keyboard.press('Enter');
  await dialog
    .getByRole('button', { name: /LINE公式アカウントを友だち追加/ })
    .click();
  await page.getByRole('button', { name: '通知を閉じる' }).click();
  await expect(myList).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  // body に落とさず、下の「保存済みの場所」へ戻す
  await expect(
    page.getByRole('button', { name: '保存済みの場所' }),
  ).toBeFocused();
});

test.describe('with the current location', () => {
  test.use({
    geolocation: { latitude: 35.1709, longitude: 136.9084 },
    permissions: ['geolocation'],
  });

  test('closing the details after the pins were rebuilt returns to the new pin', async ({
    page,
    context,
  }) => {
    await page.goto('/');
    // 起動時の現在地の取得が終わってから選ぶ（終わるとピンを作り直す）
    await expect(page.getByRole('img', { name: '現在地' })).toBeAttached();
    const id = await page
      .locator('[data-spot-id]')
      .first()
      .getAttribute('data-spot-id');
    const pin = page.locator(`[data-spot-id="${id}"]`);
    await pin.focus();
    await page.keyboard.press('Enter');
    const close = page.getByRole('button', { name: 'スポット詳細を閉じる' });
    await expect(close).toBeVisible();
    await expect(pin).toBeFocused();

    // 現在地が更新されると、全ピンを作り直す（開いた元のピンは DOM から消える）
    const old = await pin.elementHandle();
    await context.setGeolocation({ latitude: 35.171, longitude: 136.9085 });
    await expect
      .poll(() => old!.evaluate((element) => element.isConnected))
      .toBe(false);

    await close.focus();
    await page.keyboard.press('Escape');
    await expect(close).toHaveCount(0);
    await expect(pin).toBeFocused();
  });
});
