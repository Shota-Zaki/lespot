import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import {
  type Box,
  bar,
  closeNotice,
  listButton,
  results,
  hasWebGl,
  intersects,
} from './helpers';

// 画面の知らせ（トースト）の追加の確認（2026-12-08、テスト役）。tests/e2e/notices.spec.ts に無い操作。
// 画面の大きさをテストごとに決めるので、desktop のプロジェクトだけで動かす。
// 1周目に見つけた不具合（「投稿の続きを書く」との重なり、モーダルの中でのフォーカス、再取得の成功）の確認を含む。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};
const NOW = new Date('2026-12-05T03:00:00Z');
const NOT_FOUND = '共有されたスポットが見つかりませんでした';
const COPIED = 'リンクをコピーしました';
const SUCCESS = '現在地を中心に表示しました。';
const UNAVAILABLE =
  '現在地を取得できませんでした。もう一度試すか、地域を選んでください。';

const heading = (page: Page, name: string | RegExp) =>
  page.getByRole('heading', { name, level: 2 });
const share = (page: Page) =>
  page.getByRole('button', { name: '共有', exact: true });

async function settle(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}
async function ready(page: Page) {
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
}
/**
 * 起動時の知らせが動き終わるまで待つ。地図は遅れて読み込み、地図が出た後（0〜150ms）に知らせが
 * 詳細のシートの上へ動く（390×664 で y 463 → 235）。負荷が高いと ready の後に動くことがあり、
 * 押す位置が地図の canvas になる（2026-12-13 の測定、D1）。地図を作れる環境では地図の部品を待ち、
 * そのあと 250ms あけて2回続けて同じ箱になるのを待つ。PC 幅（800px 以上）では知らせは持ち上がらないが、
 * 同じ待ちを入れている。
 * 起動時の知らせは自動で消える（時計を差し替えても実時間で8秒）ので、待ちは合計で約4秒以内に収める
 */
async function noticeSettled(page: Page) {
  await expect(closeNotice(page)).toBeVisible({ timeout: 1000 });
  if (await hasWebGl(page))
    await expect(page.getByTestId('slide-zoom-control')).toBeVisible({
      timeout: 1500,
    });
  let previous: string | undefined;
  await expect
    .poll(
      async () => {
        // 要素を待たずに、いまの箱を読む（無ければ空）
        const boxes = await bar(page).evaluateAll((items) =>
          items.map((item) => {
            const { x, y, width, height } = item.getBoundingClientRect();
            return `${x},${y},${width},${height}`;
          }),
        );
        if (boxes.length === 0)
          return '知らせが先に消えた（待ちの間に自動で消えた）';
        const box = boxes.join(' ');
        const same = box === previous;
        previous = box;
        return same ? 'settled' : 'moving';
      },
      // 250ms：地図の部品が出てから知らせが動くまでの最大（測定96回で 150ms）より長い間隔
      { intervals: [250], timeout: 1500 },
    )
    .toBe('settled');
}
/** 共有シートが無く、クリップボードへ書けるブラウザにする（「共有」で、自動で消える知らせが出る） */
async function withClipboard(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {
      value: undefined,
      configurable: true,
    });
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async () => undefined },
      configurable: true,
    });
  });
}

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop',
    '画面の大きさをテストごとに決めるので、1つのプロジェクトだけで動かす',
  );
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
});

test('the pointer on the notice keeps it, also across a replacement, and the same text shown again counts eight seconds again', async ({
  page,
}) => {
  await withClipboard(page);
  await page.clock.install({ time: NOW });
  await page.goto('/?spot=noritake-garden');
  await expect(heading(page, /ノリタケの森/)).toBeVisible();
  await ready(page);
  // 起動時の位置情報の知らせを閉じておく
  await noticeSettled(page);
  await closeNotice(page).click();
  await expect(bar(page)).toHaveCount(0);

  await share(page).click();
  await expect(bar(page)).toContainText(COPIED);
  const box = (await bar(page).boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.clock.fastForward(20000);
  await settle(page);
  await expect(bar(page)).toContainText(COPIED);

  // ポインターを載せたまま、キーボードでもう一度出す（同じ文）。載せている間は消えない
  await share(page).focus();
  await page.keyboard.press('Enter');
  await page.clock.fastForward(20000);
  await settle(page);
  await expect(bar(page)).toContainText(COPIED);

  // 外してから8秒
  await page.mouse.move(100, 300);
  await page.clock.fastForward(7000);
  await settle(page);
  await expect(bar(page)).toContainText(COPIED);
  await page.clock.fastForward(1000);
  await expect(bar(page)).toHaveCount(0);

  // 同じ文を5秒あけて2回出すと、2回目から8秒を数え直す
  await share(page).click();
  await expect(bar(page)).toContainText(COPIED);
  await page.mouse.move(100, 300);
  await page.clock.fastForward(5000);
  await share(page).click();
  await page.mouse.move(100, 300);
  await page.clock.fastForward(5000);
  await settle(page);
  await expect(bar(page)).toContainText(COPIED);
  await page.clock.fastForward(3000);
  await expect(bar(page)).toHaveCount(0);
});

test.describe('a touch screen', () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true });

  test('tapping the text of a notice that dismisses itself does not keep it forever', async ({
    page,
  }) => {
    await withClipboard(page);
    await page.clock.install({ time: NOW });
    await page.goto('/?spot=noritake-garden');
    await expect(heading(page, /ノリタケの森/)).toBeVisible();
    await ready(page);
    await noticeSettled(page);
    await closeNotice(page).tap();
    await expect(bar(page)).toHaveCount(0);
    await share(page).tap();
    await expect(bar(page)).toContainText(COPIED);
    const box = (await bar(page).boundingBox())!;
    await page.touchscreen.tap(box.x + 40, box.y + box.height / 2);
    // タップの後の pointerleave で8秒の数え直しが始まる。描画と effect が済む前に時計を進めると、
    // 新しい8秒が進めた後から数えられて消えないことがある（CI でまれに失敗していた）
    await settle(page);
    await page.clock.fastForward(8000);
    await expect(bar(page)).toHaveCount(0);
  });
});

test.describe('a modal sheet on a phone width', () => {
  test.use({ viewport: { width: 390, height: 664 } });

  for (const [label, name] of [
    ['アカウント', /^アカウント$/],
    ['投稿', /^投稿$/],
    ['保存済みの場所', /^保存済みの場所/],
  ] as const) {
    test(`closing the notice over the ${label} sheet returns focus into the sheet`, async ({
      page,
    }) => {
      await page.goto('/?spot=does-not-exist');
      await ready(page);
      await expect(bar(page)).toContainText(NOT_FOUND);
      await page.getByRole('button', { name }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('heading').first()).toBeFocused();
      // 知らせは inert にならず、シートの上でも押せる
      await closeNotice(page).click();
      await expect(bar(page)).toHaveCount(0);
      expect(
        await page.evaluate(
          () => !!document.activeElement?.closest('[role="dialog"]'),
        ),
      ).toBe(true);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('[inert]')).toHaveCount(0);
    });
  }

  // シートを開いている間、「スポット一覧を開く」は inert でフォーカスを受けられない（1周目の指摘）。
  // 決定：戻り先が無いときは、いちばん手前のシートの見出しへ移す
  test('closing the notice over a modal sheet does not leave focus on the body when focus came from the body', async ({
    page,
  }) => {
    await page.goto('/?spot=does-not-exist');
    await ready(page);
    await expect(bar(page)).toContainText(NOT_FOUND);
    await page.getByRole('button', { name: /^アカウント$/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading').first()).toBeFocused();
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await closeNotice(page).click();
    await expect(bar(page)).toHaveCount(0);
    await expect(dialog.getByRole('heading').first()).toBeFocused();
  });

  test('a notice that dismisses itself over a modal sheet leaves focus in the sheet', async ({
    page,
  }) => {
    await page.clock.install({ time: NOW });
    await page.goto('/');
    await ready(page);
    await expect(bar(page)).toBeVisible();
    await page.getByRole('button', { name: /^アカウント$/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading').first()).toBeFocused();
    await page.clock.fastForward(8000);
    await expect(bar(page)).toHaveCount(0);
    await expect(dialog.getByRole('heading').first()).toBeFocused();
  });
});

test.describe('a tall phone (412×915)', () => {
  test.use({ viewport: { width: 412, height: 915 } });

  // 詳細の小さい表示の上へ持ち上げた知らせが「投稿の続きを書く」を覆っていた（1周目の指摘）。
  // 決定：重なるときはシートの上へ持ち上げず、既定の位置に置く
  // （412×915 で、知らせ 12,486,344,55・「投稿の続きを書く」140,492,132,40）。
  // 計画の完了条件16は 390×664・320×740 だけを対象にしている。
  test('the notice stays clear of 「投稿の続きを書く」 while the place sheet is in peek size', async ({
    page,
  }) => {
    await page.clock.setFixedTime(NOW);
    await page.addInitScript(() => {
      localStorage.setItem('lespot.signedInHint', '1');
    });
    await page.route('**/api/auth-providers', (r) =>
      r.fulfill({ json: { google: true, line: true } }),
    );
    await page.route('**/api/auth/get-session', (r) =>
      r.fulfill({ json: { user: { id: 'test-user-1', name: 'テスト太郎' } } }),
    );
    await page.route('**/api/favorites', (r) =>
      r.fulfill({ json: { spotIds: [] } }),
    );
    await page.route('**/api/submissions/pending', (r) =>
      r.fulfill({ json: { submissions: [] } }),
    );
    await page.goto('/?spot=does-not-exist');
    await ready(page);
    await expect(bar(page)).toContainText(NOT_FOUND);
    test.skip(
      !(await hasWebGl(page)),
      '地図を作れない環境では「投稿の続きを書く」が出ない',
    );
    // 地図の部品が出るまで待つ（地図は遅れて読み込む）
    await expect(page.getByTestId('slide-zoom-control')).toBeVisible();

    await page.getByRole('button', { name: '投稿', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'スポットを投稿' });
    await sheet
      .getByRole('textbox', { name: '名前' })
      .fill('架空テスト用の書きかけ');
    await sheet.getByRole('button', { name: 'スポットの投稿を閉じる' }).click();
    const resume = page.getByRole('button', { name: '投稿の続きを書く' });
    await expect(resume).toBeVisible();

    await page.getByLabel('スポット名・場所').fill('ノリタケ');
    await page.getByRole('option', { name: /ノリタケの森/ }).click();
    await expect(heading(page, 'ノリタケの森')).toBeVisible();
    await expect(resume).toBeVisible();
    // 知らせと「投稿の続きを書く」の箱が重ならなくなるのを待つ
    await expect
      .poll(async () =>
        intersects(
          (await bar(page).boundingBox())!,
          (await resume.boundingBox())!,
        ),
      )
      .toBe(false);
    await expect(bar(page)).toContainText(NOT_FOUND);

    const notice = (await bar(page).boundingBox())!;
    const button = (await resume.boundingBox())!;
    expect(
      intersects(notice, button),
      `知らせ ${JSON.stringify(notice)} が「投稿の続きを書く」 ${JSON.stringify(button)} に重ならないこと`,
    ).toBe(false);
    // 知らせは画面の中にあり、右のズームのつまみの帯（56px）を空けている
    const viewport = page.viewportSize()!;
    expect(notice.x).toBeGreaterThanOrEqual(12);
    expect(notice.x + notice.width).toBeLessThanOrEqual(viewport.width - 56);
    expect(notice.y).toBeGreaterThanOrEqual(0);
    expect(notice.y + notice.height).toBeLessThanOrEqual(viewport.height);

    // 「投稿の続きを書く」、検索欄、ワンタップ、右上の列、現在地ボタンの中心が、知らせにふさがれていない
    const controls = [
      resume,
      page.getByLabel('スポット名・場所'),
      page.getByRole('button', { name: /^検索条件を(開く|閉じる)/ }),
      page
        .getByRole('group', { name: 'ワンタップ絞り込み' })
        .getByRole('button'),
      page.getByRole('button', { name: 'アカウント', exact: true }),
      page.getByRole('button', { name: '使い方・情報', exact: true }),
      listButton(page),
      page.locator('[data-locate-button]'),
    ];
    let checked = 0;
    for (const control of controls) {
      for (const item of await control.all()) {
        if (!(await item.isVisible())) continue;
        const box = (await item.boundingBox())!;
        checked += 1;
        expect(
          await page.evaluate(
            ([x, y]) =>
              !!document.elementFromPoint(x!, y!)?.closest('[data-notice-bar]'),
            [box.x + box.width / 2, box.y + box.height / 2],
          ),
          `${item} の中心が知らせの下にないこと`,
        ).toBe(false);
        // 現在地ボタンと右上の列は、箱も重ならない
        if (control === controls[7] || control === controls[6])
          expect(intersects(notice, box), `${item}`).toBe(false);
      }
    }
    expect(checked).toBeGreaterThanOrEqual(7);
    // 「投稿の続きを書く」は、中心のいちばん上の要素がそのボタン自身（押せる）
    expect(
      await page.evaluate(
        ([x, y]) =>
          !!document.elementFromPoint(x!, y!)?.closest('[data-submit-resume]'),
        [button.x + button.width / 2, button.y + button.height / 2],
      ),
    ).toBe(true);
  });
});

/** ログイン中にして、書きかけの投稿を作れるようにする */
async function signIn(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('lespot.signedInHint', '1');
  });
  await page.route('**/api/auth-providers', (r) =>
    r.fulfill({ json: { google: true, line: true } }),
  );
  await page.route('**/api/auth/get-session', (r) =>
    r.fulfill({ json: { user: { id: 'test-user-1', name: 'テスト太郎' } } }),
  );
  await page.route('**/api/favorites', (r) =>
    r.fulfill({ json: { spotIds: [] } }),
  );
  await page.route('**/api/submissions/pending', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
}

test.describe('a phone whose map center falls where the notice would sit above the place sheet (375×812)', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  // シートの上に置いた知らせが、名前で選んだスポットのピン（地図の中心）を覆っていた（2周目の指摘）。
  // 決定：地図の中心のまわり（上下左右 24px）に重なるときは、シートの上に置かず、既定の位置に置く
  test('the notice does not cover the pin of the chosen spot at the center of the map', async ({
    page,
  }) => {
    await page.clock.setFixedTime(NOW);
    await page.goto('/?spot=does-not-exist');
    await ready(page);
    await expect(bar(page)).toContainText(NOT_FOUND);
    test.skip(!(await hasWebGl(page)), '地図を作れない環境ではピンが出ない');
    await page.getByLabel('スポット名・場所').fill('ノリタケ');
    await page.getByRole('option', { name: /ノリタケの森/ }).click();
    await expect(heading(page, 'ノリタケの森')).toBeVisible();
    const pin = page.getByRole('button', { name: 'ノリタケの森を選択' });
    await expect(pin).toBeVisible();
    const viewport = page.viewportSize()!;
    const center: Box = {
      x: viewport.width / 2 - 24,
      y: viewport.height / 2 - 24,
      width: 48,
      height: 48,
    };
    // ピンが地図の中心に来て、知らせがそこから外れるのを待つ
    await expect
      .poll(async () => {
        const pinBox = (await pin.boundingBox())!;
        const notice = (await bar(page).boundingBox())!;
        return (
          intersects(pinBox, center) &&
          !intersects(notice, pinBox) &&
          !intersects(notice, center)
        );
      })
      .toBe(true);
    await expect(bar(page)).toContainText(NOT_FOUND);

    // 知らせは既定の位置（画面の下から 146px）にあり、現在地ボタンとシートの主なボタンをふさがない
    const notice = (await bar(page).boundingBox())!;
    expect(
      Math.abs(notice.y + notice.height - (viewport.height - 146)),
    ).toBeLessThanOrEqual(1);
    const place = page.locator(
      'section[aria-labelledby="selected-place-title"]',
    );
    const controls = [
      pin,
      page.locator('[data-locate-button]'),
      place.getByRole('button', { name: 'スポット詳細を閉じる' }),
      place.getByRole('button', { name: '詳細を見る', exact: true }),
      place.getByRole('button', { name: '保存', exact: true }),
      place.getByRole('button', { name: '共有', exact: true }),
    ];
    for (const control of controls) {
      await expect(control).toBeVisible();
      const box = (await control.boundingBox())!;
      expect(
        await page.evaluate(
          ([x, y]) =>
            !!document.elementFromPoint(x!, y!)?.closest('[data-notice-bar]'),
          [box.x + box.width / 2, box.y + box.height / 2],
        ),
        `${control} の中心が知らせの下にないこと`,
      ).toBe(false);
    }
  });
});

test.describe('a short phone (320×480)', () => {
  test.use({ viewport: { width: 320, height: 480 } });

  // 「投稿の続きを書く」の下へ動かした知らせが、出典表示を覆っていた（2周目の指摘）。
  // 決定：動かさず、既定の位置のまま（この高さでは「投稿の続きを書く」に重なる。記録済み）
  test('the notice stays at the default place, clear of the attribution, when a draft is waiting', async ({
    page,
  }) => {
    await page.clock.setFixedTime(NOW);
    await signIn(page);
    await page.goto('/?spot=does-not-exist');
    await ready(page);
    await expect(bar(page)).toContainText(NOT_FOUND);
    test.skip(
      !(await hasWebGl(page)),
      '地図を作れない環境では「投稿の続きを書く」と出典表示が出ない',
    );
    await page.getByRole('button', { name: '投稿', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'スポットを投稿' });
    await sheet
      .getByRole('textbox', { name: '名前' })
      .fill('架空テスト用の書きかけ');
    await sheet.getByRole('button', { name: 'スポットの投稿を閉じる' }).click();
    await expect(
      page.getByRole('button', { name: '投稿の続きを書く' }),
    ).toBeVisible();
    await expect(bar(page)).toContainText(NOT_FOUND);

    const viewport = page.viewportSize()!;
    const attribution = page.locator('.maplibregl-ctrl-attrib');
    const dock = page.getByRole('navigation', { name: 'メインアクション' });
    const check = async (label: string) => {
      await expect
        .poll(async () => {
          const box = (await bar(page).boundingBox())!;
          return Math.abs(box.y + box.height - (viewport.height - 146));
        }, label)
        .toBeLessThanOrEqual(1);
      const notice = (await bar(page).boundingBox())!;
      for (const other of [
        attribution,
        dock,
        page.locator('[data-locate-button]'),
      ]) {
        const box = (await other.boundingBox())!;
        expect(
          intersects(notice, box),
          `${label}：知らせ ${JSON.stringify(notice)} が ${other} ${JSON.stringify(box)} に重ならないこと`,
        ).toBe(false);
      }
    };
    await check('出典表示を閉じた状態');
    const closed = (await attribution.boundingBox())!;
    await page.locator('.maplibregl-ctrl-attrib-button').click();
    await expect
      .poll(async () => (await attribution.boundingBox())!.width)
      .toBeGreaterThan(closed.width);
    await check('出典表示を開いた状態');
  });
});

test.describe('location', () => {
  test.use({ viewport: { width: 390, height: 664 } });

  // 決定：現在地を取得できたら、現在地の知らせ（失敗の知らせ）だけ消し、成功の吹き出しを見せる。
  // 現在地以外の知らせは消さない
  /** 最初は取得に失敗し、window.geoFails を false にすると成功する位置情報に差し替える */
  async function fakeGeolocation(page: Page) {
    await page.addInitScript(() => {
      const state = window as unknown as { geoFails: boolean };
      state.geoFails = true;
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition(
            ok: (position: unknown) => void,
            ng: (error: unknown) => void,
          ) {
            if (state.geoFails) ng({ code: 2, message: '' });
            else
              ok({
                coords: {
                  latitude: 35.1709,
                  longitude: 136.8815,
                  accuracy: 20,
                },
                timestamp: 0,
              });
          },
          watchPosition: () => 1,
          clearWatch: () => undefined,
        },
      });
    });
  }
  /**
   * 成功の文が role="status" に残り、近い順の一覧が開いている（2026-12-19）。
   * スマホ幅では一覧が開くと現在地ボタンが持ち上がり、吹き出しは描かず読み上げ用（1px 角）に残る
   */
  async function expectLocated(page: Page) {
    await expect(page.getByText(SUCCESS)).toHaveCount(1);
    await expect(page.getByText(SUCCESS)).toHaveAttribute('role', 'status');
    // PC 幅では、これまでどおり吹き出しが目に見える
    if (page.viewportSize()!.width >= 800)
      expect(
        (await page.getByText(SUCCESS).boundingBox())!.width,
      ).toBeGreaterThan(100);
    await expect(results(page)).toBeVisible();
    await expect(page.locator('#results header p')).toHaveText(
      '現在地から近い順 · 直線距離',
    );
  }
  async function retryWithSuccess(page: Page) {
    await page.evaluate(() => {
      (window as unknown as { geoFails: boolean }).geoFails = false;
    });
    await page.locator('[data-locate-button]').click();
    await expect(page.locator('[data-locate-button]')).toHaveAttribute(
      'aria-busy',
      'false',
    );
  }

  test('a retry that succeeds removes the failure notice and leaves the success message', async ({
    page,
  }) => {
    await fakeGeolocation(page);
    await page.clock.install({ time: NOW });
    await page.goto('/');
    await ready(page);
    await expect(bar(page)).toContainText(UNAVAILABLE);
    await expect(page.getByText(UNAVAILABLE)).toHaveCount(1);

    await retryWithSuccess(page);
    // 失敗の知らせは無くなり、成功の文に替わって一覧が開く。失敗の文はどこにも残らない
    await expect(bar(page)).toHaveCount(0);
    await expectLocated(page);
    await expect(page.getByText(UNAVAILABLE)).toHaveCount(0);
    // 前の知らせの8秒がたっても、何も起きない（成功の吹き出しは 3.5 秒で消える）
    await page.clock.fastForward(8000);
    await expect(bar(page)).toHaveCount(0);
    await expect(page.getByText(SUCCESS)).toHaveCount(0);
  });

  test('a retry that succeeds does not remove a notice that is not about the location', async ({
    page,
  }) => {
    await fakeGeolocation(page);
    await page.clock.install({ time: NOW });
    await page.goto('/?spot=does-not-exist');
    await ready(page);
    await expect(bar(page)).toContainText(NOT_FOUND);

    await retryWithSuccess(page);
    await expect(bar(page)).toHaveCount(1);
    await expect(bar(page)).toContainText(NOT_FOUND);
    // × で閉じると、成功の文が出る
    await closeNotice(page).click();
    await expect(bar(page)).toHaveCount(0);
    await expectLocated(page);
  });
});
