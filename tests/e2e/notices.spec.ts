import { readFileSync } from 'node:fs';
import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// 画面の知らせ（トースト）の置き場所と消え方（2026-12-08）。
// 知らせは下に出す：PC は下のドックの上、スマホ幅は画面の下から 146px（パネルの上に置けるときは、その上）。
// API は Cloudflare Worker にしか無いので、ここでは応答を差し替える。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};
const UNFILTERED = '絞り込みを外して表示しました';
const NOT_FOUND = '共有されたスポットが見つかりませんでした';
/** 35字。「通知を閉じる」を押すまで残る */
const COPY_FAILED =
  'リンクをコピーできませんでした。アドレスバーのURLを共有してください';
/** 40字。8秒で自分で消える */
const DENIED =
  '位置情報が許可されていません。ブラウザの設定で許可すると、現在地から探せます。';
const NOW = new Date('2026-12-05T03:00:00Z');
/** スマホ幅の既定の位置：知らせの下端は、画面の下からこの高さ */
const PHONE_BOTTOM = 146;

type Box = { x: number; y: number; width: number; height: number };

const bar = (page: Page) => page.locator('[data-notice-bar]');
const closeNotice = (page: Page) =>
  page.getByRole('button', { name: '通知を閉じる' });
const heading = (page: Page, name: string | RegExp) =>
  page.getByRole('heading', { name, level: 2 });
const listButton = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/ });
const locateButton = (page: Page) => page.getByTitle('現在地に戻る');
const placeSheet = (page: Page) =>
  page.locator('section[aria-labelledby="selected-place-title"]');
const chargeChip = (page: Page) =>
  page
    .getByRole('group', { name: 'ワンタップ絞り込み' })
    .getByRole('button', { name: '充電' });
const isPhone = (name: string) => name !== 'desktop';

/** 検索の入れ物の中身（検索欄とワンタップの行、開いた検索条件） */
const searchParts = (page: Page) =>
  page.locator('section[aria-label="スポット検索"] > *');
const topRight = (page: Page) => [
  page.getByRole('button', { name: 'アカウント', exact: true }),
  page.getByRole('button', { name: '使い方・情報', exact: true }),
  listButton(page),
];
const pinNames = (page: Page) =>
  page.getByRole('button', { name: /^ピンの名前：/ });
/** 地図の警告（タイルは止めてあるので、地図を作れる環境では出る） */
const mapWarning = (page: Page) =>
  page
    .getByRole('status')
    .filter({ hasText: '地図を読み込めません' })
    .locator('..');
const zoomControl = (page: Page) => page.getByTestId('slide-zoom-control');
const attribution = (page: Page) => page.locator('.maplibregl-ctrl-attrib');
const dock = (page: Page) =>
  page.getByRole('navigation', { name: 'メインアクション' });

/** 2つの箱が重なるか（接するだけは重ならない） */
function intersects(a: Box, b: Box) {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

async function barBox(page: Page): Promise<Box> {
  return (await bar(page).boundingBox())!;
}

async function hasWebGl(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
}

/** 地図を作れる環境では、地図の部品（名前のボタン・警告・ズームのつまみ）が出るまで待つ */
async function waitForMapParts(page: Page): Promise<boolean> {
  const withMap = await hasWebGl(page);
  if (withMap) {
    await expect(pinNames(page)).toBeVisible();
    await expect(zoomControl(page)).toBeVisible();
    await expect(mapWarning(page)).toBeVisible();
  }
  return withMap;
}

/**
 * 知らせの箱が、渡した部品のどの箱とも重ならないこと。画面に無い部品は飛ばす。
 * 比べた数を返す。
 */
async function expectClearOf(page: Page, label: string, others: Locator[]) {
  const notice = await barBox(page);
  let compared = 0;
  for (const other of others) {
    for (const item of await other.all()) {
      if (!(await item.isVisible())) continue;
      const box = await item.boundingBox();
      if (!box) continue;
      compared += 1;
      expect(
        intersects(notice, box),
        `${label}：知らせ ${JSON.stringify(notice)} が ${item} ${JSON.stringify(box)} に重ならないこと`,
      ).toBe(false);
    }
  }
  return compared;
}

/**
 * 検索欄、「検索条件を開く／閉じる」、見えているワンタップ、右上の3ボタンの中心で、
 * いちばん上の要素が知らせの中の要素でないこと（知らせが、これらを押せなくしていない）。
 */
async function expectControlsNotCovered(page: Page, label: string) {
  const controls = [
    page.getByLabel('スポット名・場所'),
    page.getByRole('button', { name: /^検索条件を(開く|閉じる)/ }),
    page.getByRole('group', { name: 'ワンタップ絞り込み' }).getByRole('button'),
    ...topRight(page),
  ];
  let checked = 0;
  for (const control of controls) {
    for (const item of await control.all()) {
      if (!(await item.isVisible())) continue;
      const box = await item.boundingBox();
      if (!box) continue;
      checked += 1;
      const covered = await page.evaluate(
        ([x, y]) =>
          !!document.elementFromPoint(x!, y!)?.closest('[data-notice-bar]'),
        [box.x + box.width / 2, box.y + box.height / 2],
      );
      expect(covered, `${label}：${item} の中心が知らせの下にないこと`).toBe(
        false,
      );
    }
  }
  // 検索欄・検索条件のボタン・右上の3つは必ず確かめている
  expect(checked, label).toBeGreaterThanOrEqual(5);
}

async function expectAccessible(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

/** 共有シートもクリップボードも無いブラウザにする（「共有」で、残る知らせが出る） */
async function withoutClipboard(page: Page) {
  await page.addInitScript(() => {
    for (const name of ['share', 'clipboard'])
      Object.defineProperty(navigator, name, {
        value: undefined,
        configurable: true,
      });
  });
}

/** スポットの詳細（小さい表示）を開き、「共有」で35字の知らせ（残る）を出す */
async function openPlaceWithNotice(page: Page, id: string, name: RegExp) {
  await page.goto(`/?spot=${id}`);
  await expect(heading(page, name)).toBeVisible();
  await page.getByRole('button', { name: '共有', exact: true }).click();
  await expect(bar(page)).toContainText(COPY_FAILED);
}

/** スマホ幅の既定の位置にある（左端 12px 以上、右端は画面の右から 56px 以上、下端は画面の下から 146px） */
async function expectPhoneDefault(page: Page, label: string) {
  const viewport = page.viewportSize()!;
  await expect
    .poll(
      async () => {
        const box = await barBox(page);
        return Math.abs(box.y + box.height - (viewport.height - PHONE_BOTTOM));
      },
      { message: `${label}：知らせの下端が画面の下から 146px にあること` },
    )
    .toBeLessThanOrEqual(1);
  const box = await barBox(page);
  expect(box.x, label).toBeGreaterThanOrEqual(12);
  expect(box.x + box.width, label).toBeLessThanOrEqual(viewport.width - 56);
}

test.beforeEach(async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
});

test.describe('where the notice sits', () => {
  test.beforeEach(async ({ page }) => {
    // スポットの確認期限（validUntil）が実行日で変わらないよう、日付を固定する
    await page.clock.setFixedTime(NOW);
  });

  test('on PC widths the notice sits above the bottom dock in every state, clear of every control', async ({
    page,
  }, testInfo) => {
    test.skip(isPhone(testInfo.project.name), 'PC の幅だけの確認');
    await withoutClipboard(page);
    await openPlaceWithNotice(page, 'noritake-garden', /ノリタケの森/);
    const withMap = await waitForMapParts(page);

    const check = async (label: string, panel: Locator | null) => {
      if (panel) await expect(panel, label).toBeVisible();
      const dockBox = (await dock(page).boundingBox())!;
      const box = await barBox(page);
      expect(box.x, label).toBeGreaterThanOrEqual(496);
      expect(box.width, label).toBeLessThanOrEqual(288);
      expect(dockBox.y - (box.y + box.height), label).toBeGreaterThanOrEqual(8);
      const compared = await expectClearOf(page, label, [
        searchParts(page),
        ...topRight(page),
        ...(panel ? [panel] : []),
        dock(page),
        locateButton(page),
        pinNames(page),
        attribution(page),
        zoomControl(page),
        mapWarning(page),
      ]);
      // 検索の入れ物・右上の3つ・ドック・現在地ボタンは必ず比べている。
      // 地図を作れる環境では、名前のボタン・出典表示・ズームのつまみ・警告も比べている
      expect(compared, label).toBeGreaterThanOrEqual(
        (withMap ? 10 : 6) + (panel ? 1 : 0),
      );
      await expectControlsNotCovered(page, label);
    };

    await check('詳細（小さい表示）', placeSheet(page));
    await expectAccessible(page);

    await page.getByRole('button', { name: '詳細を見る', exact: true }).click();
    await expect(page.getByText('出典・確認日')).toBeVisible();
    await check('詳細を見る', placeSheet(page));

    await page.getByRole('button', { name: 'スポット詳細を閉じる' }).click();
    await expect(placeSheet(page)).toHaveCount(0);
    await check('シートなし', null);
    await expectAccessible(page);

    await listButton(page).click();
    await check('一覧', page.locator('#results'));

    await page
      .getByRole('button', { name: '使い方・情報', exact: true })
      .click();
    await check(
      '情報パネル',
      page.locator('aside[aria-labelledby="info-title"]'),
    );
    await page.getByRole('button', { name: '情報を閉じる' }).click();

    await page.getByRole('button', { name: /^検索条件を開く/ }).click();
    await check(
      '検索条件',
      page.getByRole('region', { name: 'こだわり条件メニュー' }),
    );

    // 知らせは残る種類なので、最後まで出ている
    await expect(bar(page)).toContainText(COPY_FAILED);
  });

  test('on phone widths without a sheet the notice sits 146px above the bottom, clear of every control', async ({
    page,
  }, testInfo) => {
    test.skip(!isPhone(testInfo.project.name), 'スマホ幅だけの動き');
    await page.goto('/');
    await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
    // 起動時に位置情報が断られて、40字の知らせが出る。8秒で消えるので、× にフォーカスを置いて止める
    await expect(bar(page)).toContainText(DENIED);
    await closeNotice(page).focus();
    const withMap = await waitForMapParts(page);
    await expect(closeNotice(page)).toBeFocused();

    const others = [
      searchParts(page),
      ...topRight(page),
      mapWarning(page),
      pinNames(page),
      zoomControl(page),
      attribution(page),
      dock(page),
      locateButton(page),
    ];
    await expectPhoneDefault(page, 'シートなし');
    const compared = await expectClearOf(page, 'シートなし', others);
    expect(compared).toBeGreaterThanOrEqual(withMap ? 10 : 6);
    await expectControlsNotCovered(page, 'シートなし');
    // 知らせが出ている間、現在地ボタンの吹き出しは描かない
    await expect(page.getByText(DENIED)).toHaveCount(1);
    await expectAccessible(page);

    // 出典表示を押して開いた状態でも重ならない
    if (withMap) {
      const closed = (await attribution(page).boundingBox())!;
      await page.locator('.maplibregl-ctrl-attrib-button').click();
      await closeNotice(page).focus();
      await expect
        .poll(async () => (await attribution(page).boundingBox())!.width)
        .toBeGreaterThan(closed.width);
      await expectPhoneDefault(page, '出典表示を開いた状態');
      expect(
        await expectClearOf(page, '出典表示を開いた状態', others),
      ).toBeGreaterThanOrEqual(10);
    }
    await expect(bar(page)).toContainText(DENIED);
  });

  test('on phone widths the notice sits above the lifted locate button while the place sheet is in peek size', async ({
    page,
  }, testInfo) => {
    test.skip(!isPhone(testInfo.project.name), 'スマホ幅だけの動き');
    await withoutClipboard(page);
    await openPlaceWithNotice(page, 'noritake-garden', /ノリタケの森/);
    const withMap = await waitForMapParts(page);

    // 知らせの下端は、持ち上げた現在地ボタンの上端より 8px 以上 上
    await expect
      .poll(async () => {
        const notice = await barBox(page);
        const button = (await locateButton(page).boundingBox())!;
        const sheet = (await placeSheet(page).boundingBox())!;
        // 現在地ボタンがシートの上へ持ち上がってから比べる
        if (button.y + button.height > sheet.y) return -1;
        return button.y - (notice.y + notice.height);
      })
      .toBeGreaterThanOrEqual(8);
    const viewport = page.viewportSize()!;
    const box = await barBox(page);
    expect(box.x).toBeGreaterThanOrEqual(12);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width - 56);

    const compared = await expectClearOf(page, '詳細（小さい表示）', [
      placeSheet(page),
      locateButton(page),
      searchParts(page),
      ...topRight(page),
      mapWarning(page),
      pinNames(page),
      zoomControl(page),
    ]);
    expect(compared).toBeGreaterThanOrEqual(withMap ? 9 : 6);
    await expectControlsNotCovered(page, '詳細（小さい表示）');

    // 現在地ボタンの中心のいちばん上の要素は、現在地ボタンのまま
    const button = (await locateButton(page).boundingBox())!;
    expect(
      await page.evaluate(
        ([x, y]) =>
          !!document.elementFromPoint(x!, y!)?.closest('[data-locate-button]'),
        [button.x + button.width / 2, button.y + button.height / 2],
      ),
    ).toBe(true);
    await expectAccessible(page);

    // × で閉じると知らせは無くなり、フォーカスは body に落ちない
    await closeNotice(page).click();
    await expect(bar(page)).toHaveCount(0);
    expect(
      await page.evaluate(() => document.activeElement !== document.body),
    ).toBe(true);
  });

  test('on phone widths the notice falls back to the default place when it cannot sit above the sheet', async ({
    page,
  }, testInfo) => {
    test.skip(!isPhone(testInfo.project.name), 'スマホ幅だけの動き');
    await withoutClipboard(page);
    await openPlaceWithNotice(page, 'noritake-garden', /ノリタケの森/);
    await waitForMapParts(page);
    const topParts = [
      searchParts(page),
      ...topRight(page),
      mapWarning(page),
      pinNames(page),
    ];

    // 「詳細を見る」で開いたシートは背が高く、その上には置けない
    await page.getByRole('button', { name: '詳細を見る', exact: true }).click();
    await expect(page.getByText('出典・確認日')).toBeVisible();
    await expectPhoneDefault(page, '詳細を見る');
    expect(
      await expectClearOf(page, '詳細を見る', topParts),
    ).toBeGreaterThanOrEqual(4);
    await expectControlsNotCovered(page, '詳細を見る');

    // 一覧（既定の高さ）
    await page.getByRole('button', { name: 'スポット詳細を閉じる' }).click();
    await listButton(page).click();
    await expect(page.locator('#results')).toBeVisible();
    await expectPhoneDefault(page, '一覧');
    expect(await expectClearOf(page, '一覧', topParts)).toBeGreaterThanOrEqual(
      4,
    );
    await expectControlsNotCovered(page, '一覧');

    // 情報パネル
    await page
      .getByRole('button', { name: '使い方・情報', exact: true })
      .click();
    await expect(
      page.locator('aside[aria-labelledby="info-title"]'),
    ).toBeVisible();
    await expectPhoneDefault(page, '情報パネル');
    await expectControlsNotCovered(page, '情報パネル');
    await page.getByRole('button', { name: '情報を閉じる' }).click();

    // 検索条件を開いた状態（シートなし）
    await page.getByRole('button', { name: /^検索条件を開く/ }).click();
    await expect(
      page.getByRole('region', { name: 'こだわり条件メニュー' }),
    ).toBeVisible();
    await expectPhoneDefault(page, '検索条件');
    await expectControlsNotCovered(page, '検索条件');
  });

  test('on phone widths the notice falls back to the default place over a tall place sheet', async ({
    page,
  }, testInfo) => {
    test.skip(!isPhone(testInfo.project.name), 'スマホ幅だけの動き');
    // tests/e2e/chosen-spot-and-locate-button-extra.spec.ts の e2e-tall と同じ作りのスポット
    const tall = {
      ...data.spots[0]!,
      id: 'e2e-tall',
      name: '検証専用のとても長い名前のスポット（地下一階の東側通路の奥にある休憩コーナーと屋外テラスの両方）',
      accessNote:
        '検証専用の行き方の説明。地下鉄の改札を出て右へ進み、二つ目の角を左に曲がって、階段を上がった先の広場の奥にあります。',
      facilities: [
        '屋根あり',
        '電源あり',
        'トイレあり',
        '机あり',
        '自販機あり',
        'Wi-Fiあり',
        '喫煙所あり',
        '冷暖房あり',
      ],
      lat: 35.1709,
      lon: 136.9084,
    };
    await page.unroute('**/api/spots');
    await page.route('**/api/spots', (r) =>
      r.fulfill({ json: { ...data, spots: [tall, ...data.spots] } }),
    );
    await withoutClipboard(page);
    await openPlaceWithNotice(page, 'e2e-tall', /検証専用のとても長い名前/);
    await waitForMapParts(page);

    await expectPhoneDefault(page, '背の高い詳細');
    expect(
      await expectClearOf(page, '背の高い詳細', [
        searchParts(page),
        ...topRight(page),
        mapWarning(page),
        pinNames(page),
      ]),
    ).toBeGreaterThanOrEqual(4);
    await expectControlsNotCovered(page, '背の高い詳細');
  });

  test('on phone widths the notice stays clear of 「投稿の続きを書く」 and 「このエリアを検索」', async ({
    page,
  }, testInfo) => {
    test.skip(!isPhone(testInfo.project.name), 'スマホ幅だけの動き');
    // ログイン中にする（投稿の書きかけを作るため）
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
    // 無いスポットの共有URLで開くと、残る知らせが出る
    await page.goto('/?spot=does-not-exist');
    await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
    await expect(bar(page)).toContainText(NOT_FOUND);
    test.skip(
      !(await waitForMapParts(page)),
      '地図を作れない環境では、地図の中心が分からず「投稿の続きを書く」が出ない',
    );

    // 書きかけの投稿を作って、シートを閉じる
    await page.getByRole('button', { name: '投稿', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'スポットを投稿' });
    await sheet
      .getByRole('textbox', { name: '名前' })
      .fill('架空テスト用の書きかけ');
    await sheet.getByRole('button', { name: 'スポットの投稿を閉じる' }).click();
    const resume = page.getByRole('button', { name: '投稿の続きを書く' });
    await expect(resume).toBeVisible();
    await expect(bar(page)).toContainText(NOT_FOUND);

    await expectPhoneDefault(page, '書きかけ・シートなし');
    expect(await expectClearOf(page, '書きかけ・シートなし', [resume])).toBe(1);

    // 地図を手で動かして「このエリアを検索」を出す
    const viewport = page.viewportSize()!;
    const cx = viewport.width / 2;
    const cy = viewport.height * 0.45;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 30, cy + 20, { steps: 8 });
    await page.mouse.up();
    const searchHere = page.getByRole('button', { name: 'このエリアを検索' });
    await expect(searchHere).toBeVisible();
    await expect(resume).toBeVisible();
    expect(
      await expectClearOf(page, '「このエリアを検索」・シートなし', [
        searchHere,
        resume,
      ]),
    ).toBe(2);
    await expectControlsNotCovered(page, '「このエリアを検索」・シートなし');

    // 詳細（小さい表示）を開く。知らせはその上へ移る
    await page.getByLabel('スポット名・場所').fill('ノリタケ');
    await page.getByRole('option', { name: /ノリタケの森/ }).click();
    await expect(heading(page, 'ノリタケの森')).toBeVisible();
    await expect(resume).toBeVisible();
    await expect(bar(page)).toContainText(NOT_FOUND);
    await expect
      .poll(async () => {
        const notice = await barBox(page);
        const place = (await placeSheet(page).boundingBox())!;
        return place.y - (notice.y + notice.height);
      })
      .toBeGreaterThanOrEqual(12);
    expect(
      await expectClearOf(page, '書きかけ・詳細（小さい表示）', [
        resume,
        placeSheet(page),
        locateButton(page),
        searchParts(page),
        ...topRight(page),
        mapWarning(page),
        pinNames(page),
        page.getByRole('button', { name: 'このエリアを検索' }),
      ]),
    ).toBeGreaterThanOrEqual(9);
    await expectControlsNotCovered(page, '書きかけ・詳細（小さい表示）');
  });
});

// ---- ここから下は、画面の大きさを決めて確かめる（desktop のプロジェクトだけで動かす） ----

/** ログイン中にする（投稿の書きかけを作るため） */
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

// 背の高いスマホでは、詳細の上（持ち上げた現在地ボタンの上）が地図の中心に来る。
// そこには選んだスポットのピンがあるので、知らせを置かない（既定の位置に出す）。
for (const [width, height] of [
  [375, 812],
  [412, 783],
  [360, 780],
  [390, 750],
  [390, 844],
  [393, 852],
] as const) {
  test.describe(`a tall phone (${width}×${height})`, () => {
    test.use({ viewport: { width, height } });

    test('the notice does not cover the pin of the chosen spot at the centre of the map', async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== 'desktop',
        '画面の大きさを決めて確かめるので、1つのプロジェクトだけで動かす',
      );
      await page.clock.setFixedTime(NOW);
      await withoutClipboard(page);
      await openPlaceWithNotice(page, 'noritake-garden', /ノリタケの森/);
      test.skip(
        !(await waitForMapParts(page)),
        '地図を作れない環境では、ピンが出ない',
      );
      const pin = page.locator('[data-spot-id="noritake-garden"]');
      await expect(pin).toBeVisible();
      // ピンが地図の中心に来ていて、知らせの箱と重ならない
      await expect
        .poll(async () => {
          const box = (await pin.boundingBox())!;
          const notice = await barBox(page);
          const centred =
            Math.abs(box.y + box.height / 2 - height / 2) <= 24 &&
            Math.abs(box.x + box.width / 2 - width / 2) <= 24;
          return centred && !intersects(notice, box);
        })
        .toBe(true);
      const box = (await pin.boundingBox())!;
      expect(
        await page.evaluate(
          ([x, y]) =>
            !!document.elementFromPoint(x!, y!)?.closest('[data-notice-bar]'),
          [box.x + box.width / 2, box.y + box.height / 2],
        ),
      ).toBe(false);
      // 置き場所は既定の位置。検索欄などはふさがない
      await expectPhoneDefault(page, `${width}×${height}`);
      await expectControlsNotCovered(page, `${width}×${height}`);
    });
  });
}

// 背の低い画面で書きかけの投稿があるとき、知らせは既定の位置のまま（出典表示に重ねない）。
// 「投稿の続きを書く」には重なることがある（背の低い画面の限界）。
for (const [width, height, long] of [
  [320, 480, false],
  [360, 560, true],
  [320, 568, true],
] as const) {
  test.describe(`a short phone (${width}×${height}) with a draft post`, () => {
    test.use({ viewport: { width, height } });

    test('the notice stays at the default place, clear of the attribution closed and open', async ({
      page,
    }, testInfo) => {
      test.skip(
        testInfo.project.name !== 'desktop',
        '画面の大きさを決めて確かめるので、1つのプロジェクトだけで動かす',
      );
      await page.clock.setFixedTime(NOW);
      await signIn(page);
      if (long) {
        // 35字の残る知らせを出してから、詳細を閉じる
        await withoutClipboard(page);
        await openPlaceWithNotice(page, 'noritake-garden', /ノリタケの森/);
        await page
          .getByRole('button', { name: 'スポット詳細を閉じる' })
          .click();
        await expect(placeSheet(page)).toHaveCount(0);
      } else {
        // 20字の残る知らせ
        await page.goto('/?spot=does-not-exist');
        await expect(bar(page)).toContainText(NOT_FOUND);
      }
      test.skip(
        !(await waitForMapParts(page)),
        '地図を作れない環境では「投稿の続きを書く」と出典表示が出ない',
      );
      await page.getByRole('button', { name: '投稿', exact: true }).click();
      const sheet = page.getByRole('dialog', { name: 'スポットを投稿' });
      await sheet
        .getByRole('textbox', { name: '名前' })
        .fill('架空テスト用の書きかけ');
      await sheet
        .getByRole('button', { name: 'スポットの投稿を閉じる' })
        .click();
      await expect(
        page.getByRole('button', { name: '投稿の続きを書く' }),
      ).toBeVisible();
      const label = `${width}×${height}`;

      await expectPhoneDefault(page, label);
      const others = [attribution(page), dock(page), locateButton(page)];
      expect(await expectClearOf(page, label, others)).toBe(3);
      await expectControlsNotCovered(page, label);

      // 出典表示を開いても重ならない
      const closed = (await attribution(page).boundingBox())!;
      await page.locator('.maplibregl-ctrl-attrib-button').click();
      await expect
        .poll(async () => (await attribution(page).boundingBox())!.width)
        .toBeGreaterThan(closed.width);
      await expectPhoneDefault(page, `${label}・出典表示を開いた状態`);
      expect(
        await expectClearOf(page, `${label}・出典表示を開いた状態`, [
          ...others,
          page.locator('.maplibregl-ctrl-attrib a'),
        ]),
      ).toBeGreaterThanOrEqual(6);
    });
  });
}

test.describe('how the notice goes away', () => {
  /** 画面の更新を2回ぶん待つ（時計を進めた後の描き直しを待つ。固定の時間では待たない） */
  async function settle(page: Page) {
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  }
  /** 「充電」を入れて0件にしてから、検索候補の「ノリタケの森」を選ぶ（絞り込みを外した知らせが出る） */
  async function chooseHiddenSpot(page: Page) {
    await chargeChip(page).click();
    await expect(chargeChip(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(listButton(page)).toHaveAttribute(
      'aria-label',
      'スポット一覧を開く（0件）',
    );
    await page.getByLabel('スポット名・場所').fill('ノリタケ');
    await page.getByRole('option', { name: /ノリタケの森/ }).click();
    await expect(heading(page, 'ノリタケの森')).toBeVisible();
    await expect(bar(page)).toContainText(UNFILTERED);
  }

  test('a notice that dismisses itself goes away after eight seconds, but not while its close button has focus', async ({
    page,
  }) => {
    // 時計を差し替えて、8秒を待たずに進める
    await page.clock.install({ time: NOW });
    await page.goto('/');
    await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
    await chooseHiddenSpot(page);

    // 8秒より前は残り、8秒で無くなる
    await page.clock.fastForward(7000);
    await settle(page);
    await expect(bar(page)).toContainText(UNFILTERED);
    await page.clock.fastForward(1000);
    await expect(bar(page)).toHaveCount(0);
    // 詳細はそのまま
    await expect(heading(page, 'ノリタケの森')).toBeVisible();

    // もう一度出し、「通知を閉じる」にフォーカスを置いたまま8秒進めても残る
    await chooseHiddenSpot(page);
    await closeNotice(page).focus();
    await expect(closeNotice(page)).toBeFocused();
    await page.clock.fastForward(8000);
    await settle(page);
    await page.clock.fastForward(8000);
    await settle(page);
    await expect(bar(page)).toContainText(UNFILTERED);
    await expect(closeNotice(page)).toBeFocused();

    // フォーカスを外すと、そこから8秒で無くなる。外にあるフォーカスは動かさない
    await listButton(page).focus();
    await page.clock.fastForward(7000);
    await settle(page);
    await expect(bar(page)).toContainText(UNFILTERED);
    await page.clock.fastForward(1000);
    await expect(bar(page)).toHaveCount(0);
    await expect(listButton(page)).toBeFocused();

    // もう一度出して、キーボードで閉じる。フォーカスは body に落ちない
    await chooseHiddenSpot(page);
    await closeNotice(page).focus();
    await page.keyboard.press('Enter');
    await expect(bar(page)).toHaveCount(0);
    expect(
      await page.evaluate(() => {
        const active = document.activeElement;
        return active !== null && active !== document.body;
      }),
    ).toBe(true);
  });

  test('a notice that asks for the next step stays after eight seconds', async ({
    page,
  }) => {
    await page.clock.install({ time: NOW });
    await page.goto('/?spot=does-not-exist');
    await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
    await expect(bar(page)).toContainText(NOT_FOUND);
    await page.clock.fastForward(8000);
    await settle(page);
    await page.clock.fastForward(8000);
    await settle(page);
    await expect(bar(page)).toContainText(NOT_FOUND);

    // キーボードだけで閉じる。フォーカスは「スポット一覧を開く」へ移る
    await closeNotice(page).focus();
    await page.keyboard.press('Space');
    await expect(bar(page)).toHaveCount(0);
    expect(
      await page.evaluate(() => document.activeElement !== document.body),
    ).toBe(true);
  });
});
