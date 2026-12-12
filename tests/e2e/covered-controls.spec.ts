import { readFileSync } from 'node:fs';
import { test, expect, type Locator, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// スマホの作り（幅 799px 以下）で、一覧・詳細・投稿の詳細・情報のシートに完全に覆われた部品
// （右上の列、「このエリアを検索」、下のバー、現在地ボタン、ズーム、「地図を再読み込み」）を描かず、
// フォーカスもさせない（2026-12-12。WCAG 2.4.11）。部分的に見えている部品と PC の作りは変えない。
// 文字の幅（Linux の CI と Windows で違う）で箱が変わるので、隠れるかどうかは、その場でシートと部品の
// 箱・層（z-index）を測って決める（判定の規則）。固定の期待は、シートの高さが CSS の上限で決まる状態
// （背の低い画面の「詳細を見る」）と、z-index の比較（664×390 と 740×360 の「詳細を見る」）だけに使う。
// 部品は role と名前（aria-label・文字）で探し、アプリが付ける印には頼らない。
// API は Cloudflare Worker にしか無いので、ここでは応答を差し替える。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};

/** 利用者の投稿（架空。landscape-sheet-top.spec.ts と同じ）。2件目は名前が長い */
const SUBMISSIONS = [
  {
    id: '33333333-3333-4333-8333-333333333333',
    name: '架空テスト用の公開中ベンチ',
    category: 'rest',
    lat: 35.1702,
    lon: 136.9092,
    cost: 'unknown',
    note: '',
    authorName: 'テスト花子',
    publishedBy: 'users',
  },
  {
    id: '44444444-4444-4444-8444-444444444444',
    name: '架空テスト用のとても長い名前の投稿（広場の奥の屋根のある休憩コーナーの横のベンチ）',
    category: 'rest',
    lat: 35.1716,
    lon: 136.9076,
    cost: 'free',
    note: '検証専用の長いメモ。屋根があり、雨の日でも座れます。近くに自販機とトイレがあります。夜は照明が少ないので注意してください。週末は混み合います。',
    authorName: 'テスト花子',
    publishedBy: 'admin',
  },
];

type Size = { width: number; height: number };
type State =
  | 'place'
  | 'expanded'
  | 'peek'
  | 'half'
  | 'full'
  | 'postShort'
  | 'postLong'
  | 'info';

const PHONE: Size[] = [
  { width: 664, height: 390 },
  { width: 740, height: 360 },
  { width: 667, height: 375 },
  { width: 568, height: 320 },
  { width: 360, height: 380 },
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 390, height: 664 },
  { width: 320, height: 740 },
  { width: 390, height: 600 },
];
const LANDSCAPE: Size[] = PHONE.slice(0, 4);
const PC: Size[] = [
  { width: 1280, height: 800 },
  { width: 844, height: 390 },
];
const STATES: State[] = [
  'place',
  'expanded',
  'peek',
  'half',
  'full',
  'postShort',
  'postLong',
  'info',
];

/**
 * 隠れる候補の部品。css は名前（aria-label）で選ぶ。text は、ボタンの文字で選ぶもの。
 * role は getByRole で探すときの名前。
 */
type Candidate = {
  key: string;
  css: string;
  text?: string;
  locate: (page: Page) => Locator;
};
const dock = (page: Page) =>
  page.getByRole('navigation', { name: 'メインアクション' });
const CANDIDATES: Candidate[] = [
  {
    key: 'アカウント',
    css: 'button[aria-label="アカウント"]',
    locate: (page) =>
      page.getByRole('button', { name: 'アカウント', exact: true }),
  },
  {
    key: '使い方・情報',
    css: 'button[aria-label="使い方・情報"]',
    locate: (page) =>
      page.getByRole('button', { name: '使い方・情報', exact: true }),
  },
  {
    key: '一覧ボタン',
    css: 'button[aria-label^="スポット一覧を開く"]',
    locate: (page) => page.getByRole('button', { name: /スポット一覧を開く/ }),
  },
  {
    key: 'このエリアを検索',
    css: 'button',
    text: 'このエリアを検索',
    locate: (page) =>
      page.getByRole('button', { name: 'このエリアを検索', exact: true }),
  },
  {
    key: '投稿',
    css: 'nav[aria-label="メインアクション"] button[aria-label="投稿"]',
    locate: (page) =>
      dock(page).getByRole('button', { name: '投稿', exact: true }),
  },
  {
    key: '保存済みの場所',
    css: 'nav[aria-label="メインアクション"] button[aria-label^="保存済みの場所"]',
    locate: (page) =>
      dock(page).getByRole('button', { name: /^保存済みの場所/ }),
  },
  {
    key: '現在地',
    css: 'button[aria-label="現在地から探す"]',
    locate: (page) =>
      page.getByRole('button', { name: '現在地から探す', exact: true }),
  },
  {
    key: '地図を再読み込み',
    css: 'button',
    text: '地図を再読み込み',
    locate: (page) =>
      page.getByRole('button', { name: '地図を再読み込み', exact: true }),
  },
  {
    key: 'ズーム',
    css: '[role="slider"]',
    locate: (page) => page.getByRole('slider'),
  },
  {
    key: '投稿の続きを書く',
    css: 'button',
    text: '投稿の続きを書く',
    locate: (page) =>
      page.getByRole('button', { name: '投稿の続きを書く', exact: true }),
  },
];

/** 描いているパネル（一覧・詳細・投稿の詳細・情報） */
const SHEET =
  '#results, section[aria-labelledby="selected-place-title"], section[aria-labelledby="selected-submission-title"], aside[aria-labelledby="info-title"]';

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop',
    '画面の大きさを決めて確かめるので、1つのプロジェクトだけで動かす',
  );
  // スポットの確認期限（validUntil）が実行日で変わらないよう、日付を固定する
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: SUBMISSIONS } }),
  );
});

const listButton = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/ });
const results = (page: Page) => page.locator('#results');
const resultsGrip = (page: Page) =>
  results(page).getByRole('button', { name: 'シートを拡大または縮小' });

/** 出ている知らせを閉じる（自分で消えることがある。押す前に消えたら、そのまま進む） */
async function dismissNotice(page: Page) {
  const close = page.getByRole('button', { name: '通知を閉じる' });
  await close.click({ timeout: 1000 }).catch(() => undefined);
  await expect(close).toHaveCount(0);
}

async function sheetHeight(page: Page) {
  return results(page).evaluate((el) => (el as HTMLElement).offsetHeight);
}

/** 一覧の高さが落ち着くまで待つ */
async function settleList(page: Page) {
  let last = -1;
  await expect
    .poll(async () => {
      const now = await sheetHeight(page);
      const settled = now === last;
      last = now;
      return settled;
    })
    .toBe(true);
}

async function hasWebGl(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
}

async function start(page: Page, path: string) {
  await page.goto(path);
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  await dismissNotice(page);
  // タイルを取れないと地図の警告（「地図を再読み込み」）が出る。出てから状態を作る
  if (await hasWebGl(page))
    await expect(
      page.getByRole('button', {
        name: '地図を再読み込み',
        includeHidden: true,
      }),
    ).toHaveCount(1);
}

/**
 * 地図を動かして「このエリアを検索」を出す（シートを開く前）。背の低い画面はピンと地図の警告で
 * 引ける場所が無いので、地図（MapLibre の canvas）のキーボード操作で縮小する
 * （矢印キーの移動は dragstart・zoomstart が来ず、利用者の移動として扱われない）
 */
async function showSearchHere(page: Page) {
  await expect(page.locator('[data-map-state="loaded"]')).toBeAttached();
  await page.locator('#spot-map .maplibregl-canvas[tabindex="0"]').focus();
  await page.keyboard.press('Minus');
  await expect(
    page.getByRole('button', { name: 'このエリアを検索', exact: true }),
  ).toBeVisible();
}

async function openPost(page: Page, index: 0 | 1) {
  test.skip(
    !(await hasWebGl(page)),
    'この Chromium では WebGL が使えず、投稿のピンが出ないため',
  );
  const item = SUBMISSIONS[index]!;
  const pin = page.locator(`button[data-submission-id="${item.id}"]`);
  await expect(pin).toHaveCount(1);
  // ピンが画面の外（背の低い横向き）でも開けるよう、クリックのイベントを直接送る
  await pin.dispatchEvent('click');
  await expect(page.locator('#selected-submission-title')).toHaveText(
    item.name,
  );
}

/** 状態を作る（landscape-sheet-top.spec.ts の enter と同じ作り方）。投稿のピンが出ない環境では skip する */
async function enter(page: Page, state: State, before?: () => Promise<void>) {
  if (state === 'place' || state === 'expanded') {
    await start(page, '/?spot=noritake-garden');
    await expect(
      page.locator('section[aria-labelledby="selected-place-title"]'),
    ).toBeVisible();
    if (state === 'expanded') {
      await page
        .getByRole('button', { name: '詳細を見る', exact: true })
        .click();
      await expect(
        page.getByRole('button', { name: '詳細を閉じる', exact: true }),
      ).toBeVisible();
    }
    return;
  }
  await start(page, '/');
  await before?.();
  if (state === 'postShort' || state === 'postLong') {
    await openPost(page, state === 'postShort' ? 0 : 1);
    return;
  }
  if (state === 'info') {
    await page
      .getByRole('button', { name: '使い方・情報', exact: true })
      .click();
    await expect(
      page.locator('aside[aria-labelledby="info-title"]'),
    ).toBeVisible();
    return;
  }
  await listButton(page).click();
  await expect(results(page)).toBeVisible();
  await settleList(page);
  if (state === 'full') {
    const before = await sheetHeight(page);
    await resultsGrip(page).click();
    await expect(listButton(page)).toBeHidden();
    await expect.poll(() => sheetHeight(page)).toBeGreaterThanOrEqual(before);
    await settleList(page);
  }
  if (state === 'peek') {
    const before = await sheetHeight(page);
    const box = (await resultsGrip(page).boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 80, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => sheetHeight(page)).toBeLessThan(before);
    await settleList(page);
  }
}

type Judged = {
  key: string;
  /** 箱がシートの箱の内側（±1px）に収まり、層がシートより後ろ */
  covered: boolean;
  /** checkVisibility({ visibilityProperty: true }) */
  visible: boolean;
  /**
   * 箱の四隅から 2px 内側の4点と中心で elementFromPoint を呼び、シートの中の要素が返らなかった点
   * （空なら全点でシートが一番上。箱と層の比べ方とは別のやり方で、覆われていることを確かめる）
   */
  pointMisses: string[];
  /**
   * 既存の仕組みで隠す印が付いているか（一覧 full の coveredByFullSheet、現在地ボタンの
   * locateCovered。locateOverPin も同じ印を使う）。CSS Modules のクラス名に元の名前が残るので、それで見る
   */
  hiddenByExisting: boolean;
};

/** 描いているシートと候補の部品の箱・層を測る（判定の規則） */
async function judge(page: Page): Promise<Judged[]> {
  await dismissNotice(page);
  return page.evaluate(
    ({ sheetSelector, candidates }) => {
      const sheet = document.querySelector<HTMLElement>(sheetSelector);
      if (!sheet) throw new Error('シートが無い');
      const shell = sheet.parentElement!;
      /** shell の直下の祖先の z-index（auto は 0）と、その祖先 */
      const layer = (element: Element) => {
        let node: Element = element;
        while (node.parentElement && node.parentElement !== shell)
          node = node.parentElement;
        const z = Number.parseInt(getComputedStyle(node).zIndex, 10);
        return { top: node, z: Number.isNaN(z) ? 0 : z };
      };
      const sheetLayer = layer(sheet);
      const s = sheet.getBoundingClientRect();
      const found: { key: string; element: Element }[] = [];
      for (const candidate of candidates) {
        const elements = Array.from(
          document.querySelectorAll(candidate.css),
        ).filter(
          (element) =>
            !sheet.contains(element) &&
            (!candidate.text || element.textContent?.trim() === candidate.text),
        );
        for (const element of elements)
          found.push({ key: candidate.key, element });
      }
      return found.map(({ key, element }) => {
        const b = element.getBoundingClientRect();
        const inside =
          b.width > 0 &&
          b.height > 0 &&
          b.left >= s.left - 1 &&
          b.top >= s.top - 1 &&
          b.right <= s.right + 1 &&
          b.bottom <= s.bottom + 1;
        const own = layer(element);
        const behind =
          own.z < sheetLayer.z ||
          (own.z === sheetLayer.z &&
            !!(
              own.top.compareDocumentPosition(sheetLayer.top) &
              Node.DOCUMENT_POSITION_FOLLOWING
            ));
        const points = [
          [b.left + 2, b.top + 2],
          [b.right - 2, b.top + 2],
          [b.left + 2, b.bottom - 2],
          [b.right - 2, b.bottom - 2],
          [b.left + b.width / 2, b.top + b.height / 2],
        ] as const;
        // シートの角は丸い（border-radius）。角の透けた所に入った点はシートの上に無いので数えない
        // （計画のリスク：角の透けた所に部品の端があっても「内側」とみなして隠す）
        const radius = (value: string) => Number.parseFloat(value) || 0;
        const style = getComputedStyle(sheet);
        const corners = [
          [s.left, s.top, 1, 1, radius(style.borderTopLeftRadius)],
          [s.right, s.top, -1, 1, radius(style.borderTopRightRadius)],
          [s.left, s.bottom, 1, -1, radius(style.borderBottomLeftRadius)],
          [s.right, s.bottom, -1, -1, radius(style.borderBottomRightRadius)],
        ] as const;
        const inCutCorner = (x: number, y: number) =>
          corners.some(([cx, cy, sx, sy, r]) => {
            if (r === 0) return false;
            // 角の円の中心
            const ox = cx + sx * r;
            const oy = cy + sy * r;
            const inCornerSquare = (x - ox) * sx < 0 && (y - oy) * sy < 0;
            return inCornerSquare && Math.hypot(x - ox, y - oy) > r;
          });
        // シートが一番上でない点（x,y と、そこで一番上にある要素）
        const pointMisses = points.flatMap(([x, y]) => {
          if (inCutCorner(x, y)) return [];
          const top = document.elementFromPoint(x, y);
          if (top && sheet.contains(top)) return [];
          const name =
            top instanceof HTMLElement || top instanceof SVGElement
              ? `${top.tagName}.${String(top.getAttribute('class') ?? '')}`
              : String(top);
          return [`${Math.round(x)},${Math.round(y)} ${name}`];
        });
        const className =
          element instanceof HTMLElement ? element.className : '';
        return {
          key,
          covered: inside && behind,
          visible: element.checkVisibility({ visibilityProperty: true }),
          pointMisses,
          hiddenByExisting: /coveredByFullSheet|locateCovered/.test(className),
        };
      });
    },
    {
      sheetSelector: SHEET,
      candidates: CANDIDATES.map(({ key, css, text }) => ({ key, css, text })),
    },
  );
}

/**
 * 判定の規則：覆われた部品は描かず、名前で探しても出ない。それ以外は見えている
 * （既存の仕組みの印が付いた部品は、覆われていなくても隠れていてよい）。
 * 覆われたと判定した部品は、箱の5点でシートが一番上にあることも確かめる
 */
async function expectRule(page: Page) {
  const judged = await judge(page);
  // 食い違った部品をまとめて出す（変更前のビルドで、どの部品が落ちるかを一度に見られるように）
  const coveredButDrawn = judged
    .filter((item) => item.covered && item.visible)
    .map(({ key }) => key);
  const clearButHidden = judged
    .filter((item) => !item.covered && !item.visible && !item.hiddenByExisting)
    .map(({ key }) => key);
  const coveredButNotUnderSheet = judged
    .filter((item) => item.covered && item.pointMisses.length > 0)
    .map(({ key, pointMisses }) => `${key}: ${pointMisses.join(' / ')}`);
  expect(coveredButDrawn, '覆われているのに描いている部品').toEqual([]);
  expect(clearButHidden, '覆われていないのに隠した部品').toEqual([]);
  expect(
    coveredButNotUnderSheet,
    '覆われたと判定したのに、四隅と中心のどこかでシートが一番上でない部品',
  ).toEqual([]);
  for (const item of judged.filter(({ covered }) => covered)) {
    const candidate = CANDIDATES.find(({ key }) => key === item.key)!;
    await expect(
      candidate.locate(page),
      `${item.key} は名前で探しても出ない`,
    ).toHaveCount(0);
  }
  return judged;
}

async function expectNoAxeViolations(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

async function expectNoHorizontalScroll(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}

test.describe('E1 phone layout: controls fully covered by the sheet are hidden', () => {
  for (const size of PHONE) {
    const name = `${size.width}×${size.height}`;
    test.describe(name, () => {
      test.use({ viewport: size });
      for (const state of STATES) {
        test(`${name} ${state}`, async ({ page }) => {
          await enter(page, state);
          await expectRule(page);
        });
      }
    });
  }
});

test.describe('E2 “search this area” under the list', () => {
  test.describe('360×380', () => {
    test.use({ viewport: { width: 360, height: 380 } });
    test('360×380 half: hidden', async ({ page }) => {
      await start(page, '/');
      test.skip(!(await hasWebGl(page)), 'WebGL が使えず、地図を動かせない');
      await showSearchHere(page);
      await listButton(page).click();
      await expect(results(page)).toBeVisible();
      await settleList(page);
      const judged = await expectRule(page);
      expect(
        judged.find(({ key }) => key === 'このエリアを検索')?.covered,
      ).toBe(true);
      await expect(
        page.getByRole('button', { name: 'このエリアを検索', exact: true }),
      ).toHaveCount(0);
    });
  });
  for (const size of LANDSCAPE) {
    const name = `${size.width}×${size.height}`;
    test.describe(name, () => {
      test.use({ viewport: size });
      test(`${name} half: partly visible, so it stays`, async ({ page }) => {
        // 完了条件4（後半）
        await start(page, '/');
        test.skip(!(await hasWebGl(page)), 'WebGL が使えず、地図を動かせない');
        await showSearchHere(page);
        await listButton(page).click();
        await expect(results(page)).toBeVisible();
        await settleList(page);
        await expectRule(page);
        await expect(
          page.getByRole('button', { name: 'このエリアを検索', exact: true }),
        ).toBeVisible();
      });
    });
  }
});

/** 「詳細を見る」で一覧ボタンが隠れる大きさ（z 1110 のシートが右上の列を覆う） */
const LIST_HIDDEN_WHEN_EXPANDED: Size[] = [
  { width: 740, height: 360 },
  { width: 667, height: 375 },
  { width: 568, height: 320 },
  { width: 360, height: 380 },
];

test.describe('E3 the list button under the expanded details', () => {
  for (const size of LIST_HIDDEN_WHEN_EXPANDED) {
    const name = `${size.width}×${size.height}`;
    test.describe(name, () => {
      test.use({ viewport: size });
      test(`${name}: hidden while expanded, shown again after closing the details`, async ({
        page,
      }) => {
        // 完了条件1・2
        await enter(page, 'expanded');
        await expect(listButton(page)).toHaveCount(0);
        await page
          .getByRole('button', { name: '詳細を閉じる', exact: true })
          .click();
        await expect(listButton(page)).toHaveCount(1);
        expect(
          await listButton(page).evaluate((element) => {
            const r = element.getBoundingClientRect();
            const top = document.elementFromPoint(
              r.left + r.width / 2,
              r.top + r.height / 2,
            );
            return !!top && element.contains(top);
          }),
        ).toBe(true);
      });
    });
  }
  test.describe('664×390', () => {
    test.use({ viewport: { width: 664, height: 390 } });
    test('664×390: stays visible (the sheet is behind the button column)', async ({
      page,
    }) => {
      await enter(page, 'expanded');
      await expect(listButton(page)).toHaveCount(1);
      await expect(listButton(page)).toBeVisible();
    });
  });
});

test.describe('E4 partly visible controls stay', () => {
  test.use({ viewport: { width: 568, height: 320 } });
  test('568×320 expanded: the info button is visible', async ({ page }) => {
    // 完了条件4（前半）
    await enter(page, 'expanded');
    const info = page.getByRole('button', {
      name: '使い方・情報',
      exact: true,
    });
    await expect(info).toHaveCount(1);
    await expect(info).toBeVisible();
  });
});

/** Tab で進む間、隠れた部品・見えない要素に止まらず、body に落ちない（ページの最後の後を除く） */
async function expectTabSkipsCovered(page: Page) {
  const judged = await judge(page);
  const covered = judged.filter((item) => item.covered).map(({ key }) => key);
  expect(covered.length, '覆われた部品がある状態で確かめる').toBeGreaterThan(0);
  await page.locator(SHEET).locator('h2[tabindex="-1"]').focus();
  let previousWasLast = false;
  let bodyStops = 0;
  for (let i = 0; i < 100; i += 1) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(
      ({ candidates, isFirst }) => {
        const active = document.activeElement;
        const body = !active || active === document.body;
        // ページの最後の Tab の止まり先（見えていて、無効・inert でないもの）
        const tabbable = Array.from(
          document.querySelectorAll<HTMLElement>(
            'button, a[href], input, select, textarea, summary, [tabindex]',
          ),
        ).filter(
          (element) =>
            element.tabIndex >= 0 &&
            !element.matches(':disabled') &&
            !element.closest('[inert]') &&
            element.checkVisibility({ visibilityProperty: true }),
        );
        const keys = candidates
          .filter(({ css, text }) =>
            Array.from(document.querySelectorAll(css)).some(
              (element) =>
                element === active &&
                (!text || element.textContent?.trim() === text),
            ),
          )
          .map(({ key }) => key);
        const back =
          active instanceof HTMLElement && 'tabStart' in active.dataset;
        // 最初に止まった要素に印を付け、そこへ戻ったら一回りしたとみなす
        if (isFirst && active instanceof HTMLElement && !body)
          active.dataset.tabStart = '';
        return {
          body,
          visible:
            !body &&
            !!active &&
            active.checkVisibility({ visibilityProperty: true }),
          back,
          keys,
          isLast: !body && tabbable.at(-1) === active,
        };
      },
      {
        candidates: CANDIDATES.map(({ key, css, text }) => ({
          key,
          css,
          text,
        })),
        isFirst: i === 0,
      },
    );
    if (stop.body) {
      // ページの最後の要素の後だけ、ブラウザの外へ出て body になる（次の Tab でページの先頭へ戻る）
      expect(previousWasLast, `${i + 1} 回目の Tab：body に落ちない`).toBe(
        true,
      );
      bodyStops += 1;
      previousWasLast = false;
      continue;
    }
    expect(stop.visible, `${i + 1} 回目の Tab：見えている要素`).toBe(true);
    for (const key of stop.keys)
      expect(covered, `${i + 1} 回目の Tab：${key}`).not.toContain(key);
    previousWasLast = stop.isLast;
    if (stop.back) break;
  }
  expect(bodyStops).toBeLessThanOrEqual(1);
}

const TAB_CASES: { size: Size; state: State }[] = [
  { size: { width: 740, height: 360 }, state: 'expanded' },
  { size: { width: 390, height: 664 }, state: 'half' },
  { size: { width: 320, height: 568 }, state: 'expanded' },
  { size: { width: 390, height: 664 }, state: 'place' },
];

test.describe('E5 Tab skips covered controls', () => {
  for (const { size, state } of TAB_CASES) {
    const name = `${size.width}×${size.height}`;
    test.describe(`${name} ${state}`, () => {
      test.use({ viewport: size });
      test(`${name} ${state}: Tab never stops on a covered control`, async ({
        page,
      }) => {
        // 完了条件5
        await enter(page, state);
        await expectTabSkipsCovered(page);
      });
    });
  }
});

test.describe('E6–E7 focus when a control gets covered or the sheet closes', () => {
  test.describe('740×360', () => {
    test.use({ viewport: { width: 740, height: 360 } });

    test('740×360: focus on the list button moves to the sheet title when it gets covered', async ({
      page,
    }) => {
      // 完了条件6
      await enter(page, 'place');
      await listButton(page).focus();
      await expect(listButton(page)).toBeFocused();
      await page
        .getByRole('button', { name: '詳細を見る', exact: true })
        .evaluate((element) => (element as HTMLElement).click());
      await expect(page.locator('#selected-place-title')).toBeFocused();
      expect(
        await page.evaluate(() => document.activeElement !== document.body),
      ).toBe(true);
    });

    test('740×360: Escape returns focus to the list button after it was covered', async ({
      page,
    }) => {
      // 完了条件7（前半）：一覧ボタン → 一覧のスポット → 詳細 → 詳細を見る → Escape
      await start(page, '/');
      await listButton(page).focus();
      await page.keyboard.press('Enter');
      await expect(results(page)).toBeVisible();
      const card = results(page).locator('article h2 > button').first();
      await card.focus();
      await page.keyboard.press('Enter');
      const place = page.locator(
        'section[aria-labelledby="selected-place-title"]',
      );
      await expect(place).toBeVisible();
      await place
        .getByRole('button', { name: '詳細を見る', exact: true })
        .focus();
      await page.keyboard.press('Enter');
      await expect(listButton(page)).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(place).toHaveCount(0);
      await expect(listButton(page)).toBeFocused();
      await expect(listButton(page)).toBeVisible();
    });
  });

  test.describe('568×320', () => {
    test.use({ viewport: { width: 568, height: 320 } });
    test('568×320 long post: closing with × leaves focus on a visible control', async ({
      page,
    }) => {
      // 完了条件7（後半）
      await enter(page, 'postLong');
      await page
        .getByRole('button', { name: '投稿の詳細を閉じる', exact: true })
        .click();
      await expect(
        page.locator('section[aria-labelledby="selected-submission-title"]'),
      ).toHaveCount(0);
      expect(
        await page.evaluate(() => {
          const active = document.activeElement;
          return (
            !!active &&
            active !== document.body &&
            active.checkVisibility({ visibilityProperty: true })
          );
        }),
      ).toBe(true);
    });
  });
});

test.describe('E8 opening a saved place', () => {
  test.use({ viewport: { width: 390, height: 664 } });
  test('390×664: focus stays on a visible control when the saved places button gets covered', async ({
    page,
  }) => {
    // 完了条件8
    await page.addInitScript(() =>
      localStorage.setItem(
        'lespot.favorites.v1',
        JSON.stringify(['noritake-garden']),
      ),
    );
    await start(page, '/');
    await dock(page)
      .getByRole('button', { name: /^保存済みの場所/ })
      .click();
    const saved = page.getByRole('dialog', { name: '保存済みの場所' });
    await expect(saved).toBeVisible();
    await saved
      .getByRole('button', { name: /^ノリタケの森(?!の保存をやめる)/ })
      .click();
    const place = page.locator(
      'section[aria-labelledby="selected-place-title"]',
    );
    await expect(place).toBeVisible();
    const focusIsOnVisible = () =>
      page.evaluate(() => {
        const active = document.activeElement;
        return (
          !!active &&
          active !== document.body &&
          active.checkVisibility({ visibilityProperty: true })
        );
      });
    await expect.poll(focusIsOnVisible).toBe(true);
    await expectRule(page);
    await place
      .getByRole('button', { name: 'スポット詳細を閉じる', exact: true })
      .click();
    await expect(place).toHaveCount(0);
    await expect.poll(focusIsOnVisible).toBe(true);
  });
});

const AXE_CASES: { size: Size; state: State }[] = [
  { size: { width: 740, height: 360 }, state: 'expanded' },
  { size: { width: 568, height: 320 }, state: 'postShort' },
  { size: { width: 360, height: 380 }, state: 'postLong' },
  { size: { width: 390, height: 664 }, state: 'half' },
  { size: { width: 320, height: 568 }, state: 'expanded' },
];

test.describe('E9 axe and horizontal scroll while controls are hidden', () => {
  for (const { size, state } of AXE_CASES) {
    const name = `${size.width}×${size.height}`;
    test.describe(`${name} ${state}`, () => {
      test.use({ viewport: size });
      test(`${name} ${state}: no axe violations, no horizontal scroll`, async ({
        page,
      }) => {
        // 完了条件9
        await enter(page, state);
        const judged = await expectRule(page);
        expect(judged.some(({ covered }) => covered)).toBe(true);
        await expectNoAxeViolations(page);
        await expectNoHorizontalScroll(page);
      });
    });
  }
});

test.describe('E9 PC layout stays as before', () => {
  // 完了条件10：PC の作りでは測らず隠さない。844×390 の「投稿」はシートに覆われても見えて、フォーカスできる
  for (const size of PC) {
    const name = `${size.width}×${size.height}`;
    test.describe(name, () => {
      test.use({ viewport: size });
      for (const state of STATES) {
        if (state === 'peek' || state === 'full') continue;
        test(`${name} ${state}: every control is still drawn`, async ({
          page,
        }) => {
          await enter(page, state);
          const judged = await judge(page);
          for (const item of judged)
            expect(item.visible, `${item.key} は見えている`).toBe(true);
          if (size.width === 844 && state !== 'info') {
            const post = CANDIDATES.find(({ key }) => key === '投稿')!;
            await expect(post.locate(page)).toHaveCount(1);
            await post.locate(page).focus();
            await expect(post.locate(page)).toBeFocused();
          }
        });
      }
    });
  }
});
