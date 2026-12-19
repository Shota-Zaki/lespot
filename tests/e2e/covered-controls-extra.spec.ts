import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import {
  listButton,
  results,
  resultsGrip,
  placeSheet,
  sheetHeight,
  hasWebGl,
  waitUntilSteady,
} from './helpers';

// covered-controls.spec.ts の追加確認（テスト役。2026-12-12）。
// シートに完全に覆われた部品を描かず・フォーカスさせない仕組みが、素早い開け閉め・画面の回転・
// シートの出し入れの直後・知らせ・書きかけの投稿・現在地の許可・一覧から詳細への切り替え・モーダル・
// 地図の読み込みの失敗・フォーカスの移動・地図の操作中の測り直しの回数で崩れないかを確かめる。
// 判定の規則は covered-controls.spec.ts と同じ（箱がシートの内側 ±1px で、層がシートより後ろなら隠れる）。
// 部品は名前（aria-label・文字）で探し、アプリが付ける印には頼らない（印の外し忘れの確認だけ印を数える）。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};

type Size = { width: number; height: number };

/** 候補の部品（css で選び、text があればボタンの文字も合わせる） */
const CANDIDATES: { key: string; css: string; text?: string }[] = [
  { key: 'アカウント', css: 'button[aria-label="アカウント"]' },
  { key: '使い方・情報', css: 'button[aria-label="使い方・情報"]' },
  { key: '一覧ボタン', css: 'button[aria-label^="スポット一覧を開く"]' },
  { key: 'このエリアを検索', css: 'button', text: 'このエリアを検索' },
  {
    key: '投稿',
    css: 'nav[aria-label="メインアクション"] button[aria-label="投稿"]',
  },
  {
    key: '保存済みの場所',
    css: 'nav[aria-label="メインアクション"] button[aria-label^="保存済みの場所"]',
  },
  { key: '現在地', css: 'button[aria-label="現在地から探す"]' },
  { key: '地図を再読み込み', css: 'button', text: '地図を再読み込み' },
  { key: 'ズーム', css: '[role="slider"]' },
];

const SHEET =
  '#results, section[aria-labelledby="selected-place-title"], section[aria-labelledby="selected-submission-title"], aside[aria-labelledby="info-title"]';

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop',
    '画面の大きさを決めて確かめるので、1つのプロジェクトだけで動かす',
  );
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
});

/** タイルを取れないようにする（地図の警告「地図を再読み込み」が出る） */
async function failTiles(page: Page) {
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
}

async function dismissNotice(page: Page) {
  const close = page.getByRole('button', { name: '通知を閉じる' });
  await close.click({ timeout: 1000 }).catch(() => undefined);
  await expect(close).toHaveCount(0);
}

async function start(page: Page, path: string, keepNotice = false) {
  await page.goto(path);
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  if (!keepNotice) await dismissNotice(page);
}

async function waitForWarning(page: Page) {
  if (await hasWebGl(page))
    await expect(
      page.getByRole('button', {
        name: '地図を再読み込み',
        includeHidden: true,
      }),
    ).toHaveCount(1);
}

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

async function dragGrip(page: Page, dy: number) {
  const box = (await resultsGrip(page).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy, { steps: 5 });
  await page.mouse.up();
}

/**
 * 判定の規則に合わない部品を文で返す（無ければ空）。シートが無いときは、候補がすべて見えていること
 * （現在地ボタンは既存の仕組みで隠れることがあるので除く）と、隠す印が残っていないこと。
 * existing：既存の仕組み（一覧 full の coveredByFullSheet、現在地の locateCovered・locateOverPin）で
 * 隠れることがある部品。覆われていないのに隠れていても違反にしない。
 */
async function ruleViolations(page: Page, existing: string[] = ['現在地']) {
  return page.evaluate(
    ({ sheetSelector, candidates, existing }) => {
      const problems: string[] = [];
      const sheet = document.querySelector<HTMLElement>(sheetSelector);
      const leftover = document.querySelectorAll('[data-sheet-covered]').length;
      const found: { key: string; element: Element }[] = [];
      for (const candidate of candidates)
        for (const element of Array.from(
          document.querySelectorAll(candidate.css),
        ))
          if (
            (!sheet || !sheet.contains(element)) &&
            (!candidate.text || element.textContent?.trim() === candidate.text)
          )
            found.push({ key: candidate.key, element });
      if (!sheet) {
        if (leftover > 0) problems.push(`シートが無いのに印が ${leftover} 件`);
        for (const { key, element } of found)
          if (
            !existing.includes(key) &&
            !element.checkVisibility({ visibilityProperty: true })
          )
            problems.push(`シートが無いのに隠れている：${key}`);
        return problems;
      }
      const shell = sheet.parentElement!;
      const layer = (element: Element) => {
        let node: Element = element;
        while (node.parentElement && node.parentElement !== shell)
          node = node.parentElement;
        const z = Number.parseInt(getComputedStyle(node).zIndex, 10);
        return { top: node, z: Number.isNaN(z) ? 0 : z };
      };
      const sheetLayer = layer(sheet);
      const s = sheet.getBoundingClientRect();
      for (const { key, element } of found) {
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
        const covered = inside && behind;
        const visible = element.checkVisibility({ visibilityProperty: true });
        if (covered && visible)
          problems.push(`覆われているのに描いている：${key}`);
        if (!covered && !visible && !existing.includes(key))
          problems.push(`覆われていないのに隠した：${key}`);
      }
      return problems;
    },
    {
      sheetSelector: SHEET,
      candidates: CANDIDATES,
      existing,
    },
  );
}

/** 規則に合うまで待つ（測り直しは同じ描画か、少なくともすぐ後で済むこと） */
async function expectRuleSoon(page: Page, label: string, existing?: string[]) {
  await expect
    .poll(() => ruleViolations(page, existing), {
      message: label,
      timeout: 2000,
    })
    .toEqual([]);
}

/** 規則に「いま」合う（待たない） */
async function expectRuleNow(page: Page, label: string, existing?: string[]) {
  expect(await ruleViolations(page, existing), label).toEqual([]);
}

async function activeIsVisible(page: Page) {
  return page.evaluate(() => {
    const active = document.activeElement;
    return (
      !!active &&
      active !== document.body &&
      active.checkVisibility({ visibilityProperty: true })
    );
  });
}

async function openExpanded(page: Page) {
  await expect(placeSheet(page)).toBeVisible();
  await page.getByRole('button', { name: '詳細を見る', exact: true }).click();
  await expect(
    page.getByRole('button', { name: '詳細を閉じる', exact: true }),
  ).toBeVisible();
}

test.describe('rapid open and close leaves nothing hidden', () => {
  test.use({ viewport: { width: 740, height: 360 } });

  test('740×360: toggling the details quickly, then closing, keeps the rule and leaves no hidden control', async ({
    page,
  }) => {
    await failTiles(page);
    await start(page, '/?spot=noritake-garden');
    await waitForWarning(page);
    await expect(placeSheet(page)).toBeVisible();
    // 「詳細を見る」と「詳細を閉じる」を待たずに 9 回押す（最後は「詳細を見る」の状態）
    await page.evaluate(() => {
      for (let i = 0; i < 9; i += 1) {
        const button = Array.from(
          document.querySelectorAll<HTMLButtonElement>('button'),
        ).find((b) =>
          ['詳細を見る', '詳細を閉じる'].includes(
            b.getAttribute('aria-label') ?? b.textContent?.trim() ?? '',
          ),
        );
        button?.click();
      }
    });
    await expectRuleSoon(page, '素早く切り替えた後');
    await expect(listButton(page)).toHaveCount(0);
    await page
      .getByRole('button', { name: 'スポット詳細を閉じる', exact: true })
      .click();
    await expect(placeSheet(page)).toHaveCount(0);
    await expectRuleNow(page, '閉じた直後');
    await expect(listButton(page)).toBeVisible();
  });

  test('740×360: opening and closing the list with the keyboard without waiting leaves nothing hidden', async ({
    page,
  }) => {
    await failTiles(page);
    await start(page, '/');
    await waitForWarning(page);
    await listButton(page).focus();
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Enter');
      await page.keyboard.press('Escape');
    }
    await expect(results(page)).toHaveCount(0);
    await expectRuleNow(page, '開け閉めを繰り返した後');
    await expect(listButton(page)).toBeFocused();
  });

  test('390×664: going list → details → closed three times keeps the rule right after each step', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await failTiles(page);
    await start(page, '/');
    await waitForWarning(page);
    // 一覧から詳細、詳細から一覧を素早く繰り返す
    await listButton(page).click();
    await expect(results(page)).toBeVisible();
    for (let i = 0; i < 3; i += 1) {
      await results(page).locator('article h2 > button').nth(i).click();
      await expect(placeSheet(page)).toBeVisible();
      await expectRuleNow(page, `一覧→詳細 ${i + 1} 回目`);
      await page
        .getByRole('button', { name: 'スポット詳細を閉じる', exact: true })
        .click();
      await expectRuleNow(page, `詳細を閉じた ${i + 1} 回目`);
      if ((await results(page).count()) === 0) {
        await listButton(page).click();
        await expect(results(page)).toBeVisible();
      }
    }
    await expectRuleSoon(page, '最後');
  });
});

test.describe('rotating the screen', () => {
  test('390×844 → 844×390 → 740×360 → 360×740 → 667×375 with the details expanded', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await failTiles(page);
    await start(page, '/?spot=noritake-garden');
    await waitForWarning(page);
    await openExpanded(page);
    await expectRuleSoon(page, '390×844');
    // PC の作りへ：隠す印がすべて外れる
    await page.setViewportSize({ width: 844, height: 390 });
    await expect
      .poll(() =>
        page.evaluate(
          () => document.querySelectorAll('[data-sheet-covered]').length,
        ),
      )
      .toBe(0);
    for (const size of [
      { width: 740, height: 360 },
      { width: 360, height: 740 },
      { width: 667, height: 375 },
    ]) {
      await page.setViewportSize(size);
      await expectRuleSoon(page, `${size.width}×${size.height}`);
    }
    // 667×375 の「詳細を見る」は一覧ボタンが隠れる（固定の期待）
    await expect(listButton(page)).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await expectRuleSoon(page, '390×844 に戻した');
  });

  test('the list half sheet while rotating 390×664 ↔ 664×390 ↔ 360×380', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await failTiles(page);
    await start(page, '/');
    await waitForWarning(page);
    await listButton(page).click();
    await expect(results(page)).toBeVisible();
    await settleList(page);
    for (const size of [
      { width: 664, height: 390 },
      { width: 360, height: 380 },
      { width: 390, height: 664 },
      { width: 1280, height: 800 },
      { width: 390, height: 664 },
    ]) {
      await page.setViewportSize(size);
      await expectRuleSoon(page, `${size.width}×${size.height}`);
    }
  });
});

test.describe('moving the list sheet with the grip', () => {
  for (const size of [
    { width: 390, height: 664 },
    { width: 360, height: 380 },
    { width: 320, height: 740 },
  ] as Size[]) {
    const name = `${size.width}×${size.height}`;
    test(`${name}: half → full → half → peek → closed keeps the rule right after each move`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await failTiles(page);
      await start(page, '/');
      await waitForWarning(page);
      await listButton(page).click();
      await expect(results(page)).toBeVisible();
      await expectRuleNow(page, 'half（開いた直後）');
      await settleList(page);
      await expectRuleNow(page, 'half');
      await resultsGrip(page).click();
      await expect(listButton(page)).toBeHidden();
      // full では一覧ボタンと「このエリアを検索」は既存の coveredByFullSheet で隠れる
      const full = ['現在地', '一覧ボタン', 'このエリアを検索'];
      await expectRuleNow(page, 'full（直後）', full);
      await settleList(page);
      await expectRuleNow(page, 'full', full);
      await dragGrip(page, 80);
      await expectRuleNow(page, 'full→half（直後）');
      await settleList(page);
      await expectRuleNow(page, 'half に戻した');
      await dragGrip(page, 80);
      await expectRuleNow(page, 'half→peek（直後）');
      await settleList(page);
      await expectRuleNow(page, 'peek');
      await dragGrip(page, 80);
      await expect(results(page)).toHaveCount(0);
      await expectRuleNow(page, '閉じた直後');
    });
  }
});

test.describe('while a notice is shown', () => {
  test.use({ viewport: { width: 740, height: 360 } });
  test('740×360: the notice does not keep the covered list button drawn, and the notice itself stays usable', async ({
    page,
  }) => {
    await failTiles(page);
    await start(page, '/?spot=noritake-garden', true);
    const close = page.getByRole('button', { name: '通知を閉じる' });
    test.skip(
      (await close.count()) === 0,
      '起動時の知らせが出なかった（この環境では確かめられない）',
    );
    await openExpanded(page);
    await expectRuleNow(page, '知らせが出ている');
    await expect(listButton(page)).toHaveCount(0);
    if ((await close.count()) > 0) {
      await expect(close).toBeVisible();
      await close.focus();
      await expect(close).toBeFocused();
    }
  });
});

test.describe('a draft post is waiting', () => {
  test.use({ viewport: { width: 390, height: 600 } });
  test('390×600: 「投稿の続きを書く」 is not left drawn-but-covered or hidden-but-visible', async ({
    page,
  }) => {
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
    await failTiles(page);
    await start(page, '/');
    test.skip(
      !(await hasWebGl(page)),
      '地図を作れない環境では「投稿の続きを書く」が出ない',
    );
    await waitForWarning(page);
    await page.getByRole('button', { name: '投稿', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'スポットを投稿' });
    await dialog
      .getByRole('textbox', { name: '名前' })
      .fill('架空テスト用の書きかけ');
    await dialog
      .getByRole('button', { name: 'スポットの投稿を閉じる' })
      .click();
    // 隠れた後も箱と見え方を測るので、アクセシビリティツリーに出ない間も探せるようにする
    const resume = page.getByRole('button', {
      name: '投稿の続きを書く',
      includeHidden: true,
    });
    await expect(resume).toBeVisible();

    /** 「投稿の続きを書く」がシートに完全に覆われているのに、見えていて Tab で止まれるか */
    const resumeCoveredButFocusable = () =>
      resume.evaluate((el, sheetSelector) => {
        const sheet = document.querySelector(sheetSelector);
        if (!sheet) return '';
        const b = el.getBoundingClientRect();
        const s = sheet.getBoundingClientRect();
        let any = false;
        for (let i = 0; i < 5; i += 1)
          for (let j = 0; j < 5; j += 1) {
            const top = document.elementFromPoint(
              b.left + ((i + 0.5) * b.width) / 5,
              b.top + ((j + 0.5) * b.height) / 5,
            );
            if (top && el.contains(top)) any = true;
          }
        const r = (x: DOMRect) =>
          [x.left, x.top, x.right, x.bottom].map(Math.round).join(',');
        return !any && el.checkVisibility({ visibilityProperty: true })
          ? `覆われているのに描いていて Tab で止まれる（ボタン ${r(b)}、シート ${r(s)}）`
          : '';
      }, SHEET);

    await listButton(page).click();
    await expect(results(page)).toBeVisible();
    await settleList(page);
    await expectRuleNow(page, 'half');
    expect.soft(await resumeCoveredButFocusable(), 'half').toBe('');
    await resultsGrip(page).click();
    await settleList(page);
    await expectRuleNow(page, 'full', [
      '現在地',
      '一覧ボタン',
      'このエリアを検索',
    ]);
    expect.soft(await resumeCoveredButFocusable(), 'full').toBe('');
    await dragGrip(page, 80);
    await settleList(page);
    await dragGrip(page, 80);
    await settleList(page);
    await expectRuleNow(page, 'peek');
    expect.soft(await resumeCoveredButFocusable(), 'peek').toBe('');
    await dragGrip(page, 80);
    await expect(results(page)).toHaveCount(0);
    await expectRuleNow(page, '閉じた');
    await expect(resume).toBeVisible();
  });
});

test.describe('with the location allowed', () => {
  test.use({
    viewport: { width: 390, height: 664 },
    geolocation: { latitude: 35.1709, longitude: 136.8815 },
    permissions: ['geolocation'],
  });
  test('390×664: locating, then the list and the details keep the rule', async ({
    page,
  }) => {
    await failTiles(page);
    await start(page, '/');
    await waitForWarning(page);
    const locate = page.getByRole('button', {
      name: '現在地から探す',
      exact: true,
    });
    await locate.click();
    await expect(page.getByRole('img', { name: '現在地' })).toBeAttached();
    await dismissNotice(page);
    // 現在地ボタンを押すと、一覧が小さい表示（peek）で開く（2026-12-19）
    await expect(results(page)).toBeVisible();
    await settleList(page);
    await expectRuleNow(page, '一覧 peek');
    const peek = await sheetHeight(page);
    await resultsGrip(page).click();
    await expect.poll(() => sheetHeight(page)).toBeGreaterThan(peek);
    await settleList(page);
    await expectRuleNow(page, '一覧 half');
    await results(page).locator('article h2 > button').first().click();
    await expect(placeSheet(page)).toBeVisible();
    await expectRuleSoon(page, '詳細');
    await openExpanded(page);
    await expectRuleSoon(page, '詳細を見る');
    await page
      .getByRole('button', { name: 'スポット詳細を閉じる', exact: true })
      .click();
    await expectRuleSoon(page, '閉じた');
  });
});

test.describe('switching from the list to the details', () => {
  test.use({ viewport: { width: 740, height: 360 } });
  test('740×360: list → details → expanded → back keeps the rule at every step', async ({
    page,
  }) => {
    await failTiles(page);
    await start(page, '/');
    await waitForWarning(page);
    await listButton(page).click();
    await expect(results(page)).toBeVisible();
    await settleList(page);
    await expectRuleNow(page, '一覧');
    await results(page).locator('article h2 > button').first().click();
    await expect(placeSheet(page)).toBeVisible();
    await expectRuleNow(page, '詳細（直後）');
    await openExpanded(page);
    await expectRuleNow(page, '詳細を見る（直後）');
    await expect(listButton(page)).toHaveCount(0);
    await page
      .getByRole('button', { name: '詳細を閉じる', exact: true })
      .click();
    await expectRuleNow(page, '詳細を閉じた（直後）');
    await expect(listButton(page)).toBeVisible();
    await page
      .getByRole('button', { name: 'スポット詳細を閉じる', exact: true })
      .click();
    await expectRuleNow(page, 'パネルを閉じた（直後）');
  });
});

test.describe('modal sheets over a panel', () => {
  test.use({ viewport: { width: 740, height: 360 } });
  test('740×360: opening and closing the account sheet while the details are expanded', async ({
    page,
  }) => {
    await failTiles(page);
    await start(page, '/?spot=noritake-garden');
    await waitForWarning(page);
    await openExpanded(page);
    await expect(listButton(page)).toHaveCount(0);
    const account = page.getByRole('button', {
      name: 'アカウント',
      exact: true,
    });
    await account.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(account).toBeFocused();
    expect(await activeIsVisible(page)).toBe(true);
    await expectRuleSoon(page, 'モーダルを閉じた後');
  });

  test('390×664: the saved sheet opened with no panel, then a place, then the list', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await page.addInitScript(() =>
      localStorage.setItem(
        'lespot.favorites.v1',
        JSON.stringify(['noritake-garden']),
      ),
    );
    await failTiles(page);
    await start(page, '/');
    await waitForWarning(page);
    const saved = page
      .getByRole('navigation', { name: 'メインアクション' })
      .getByRole('button', { name: /^保存済みの場所/ });
    await saved.click();
    const dialog = page.getByRole('dialog', { name: '保存済みの場所' });
    await expect(dialog).toBeVisible();
    await expectRuleNow(page, 'モーダルだけ（パネル無し）');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(saved).toBeFocused();
    expect(await activeIsVisible(page)).toBe(true);
  });
});

test.describe('the map warning appears after the sheet is open', () => {
  test.use({ viewport: { width: 360, height: 380 } });
  test('360×380: 「地図を再読み込み」 appearing under the details is hidden at once', async ({
    page,
  }) => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('https://tiles.openfreemap.org/**', async (r) => {
      await held;
      await r.abort();
    });
    await start(page, '/?spot=noritake-garden');
    test.skip(!(await hasWebGl(page)), 'WebGL が無いと地図の警告が出ない');
    await openExpanded(page);
    await expect(
      page.getByRole('button', {
        name: '地図を再読み込み',
        includeHidden: true,
      }),
    ).toHaveCount(0);
    release();
    await expect(
      page.getByRole('button', {
        name: '地図を再読み込み',
        includeHidden: true,
      }),
    ).toHaveCount(1, { timeout: 20000 });
    await expectRuleSoon(page, '警告が出た後');
  });
});

test.describe('focus on a control that becomes covered', () => {
  test.use({ viewport: { width: 390, height: 664 } });
  test('390×664: focus on 「保存済みの場所」 moves to the list title when the list covers it', async ({
    page,
  }) => {
    await failTiles(page);
    await start(page, '/');
    await waitForWarning(page);
    const saved = page
      .getByRole('navigation', { name: 'メインアクション' })
      .getByRole('button', { name: /^保存済みの場所/ });
    await saved.focus();
    await expect(saved).toBeFocused();
    await listButton(page).evaluate((el) => (el as HTMLElement).click());
    await expect(results(page)).toBeVisible();
    await expectRuleSoon(page, '一覧 half');
    expect(await activeIsVisible(page)).toBe(true);
    await expect(results(page).locator('h2[tabindex="-1"]')).toBeFocused();
  });

  test('390×844: focus on the zoom slider when the expanded details cover it', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await failTiles(page);
    await start(page, '/?spot=noritake-garden');
    await waitForWarning(page);
    await expect(placeSheet(page)).toBeVisible();
    const slider = page.getByRole('slider');
    await slider.focus();
    await page
      .getByRole('button', { name: '詳細を見る', exact: true })
      .evaluate((el) => (el as HTMLElement).click());
    await expectRuleSoon(page, '詳細を見る');
    expect(await activeIsVisible(page)).toBe(true);
  });
});

test.describe('re-measuring while the map moves', () => {
  test.use({ viewport: { width: 390, height: 664 } });
  test('390×664: dragging and zooming the map does not re-measure every frame', async ({
    page,
  }) => {
    // アカウントのボタンの箱を測った回数を数える（測り直し1回につき1回）
    await page.addInitScript(() => {
      const original = Element.prototype.getBoundingClientRect;
      (window as unknown as { __measures: number }).__measures = 0;
      Element.prototype.getBoundingClientRect = function (this: Element) {
        if (this.getAttribute('aria-label') === 'アカウント')
          (window as unknown as { __measures: number }).__measures += 1;
        return original.call(this);
      };
    });
    await failTiles(page);
    await start(page, '/?spot=noritake-garden');
    test.skip(!(await hasWebGl(page)), 'WebGL が無いと地図を動かせない');
    await waitForWarning(page);
    await expect(placeSheet(page)).toBeVisible();
    await page.evaluate(() => {
      (window as unknown as { __measures: number }).__measures = 0;
    });
    const map = page.locator('#spot-map .maplibregl-canvas');
    const box = (await map.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + 120;
    let frames = 0;
    for (let round = 0; round < 4; round += 1) {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 60, y + 40, { steps: 30 });
      await page.mouse.move(x - 60, y - 20, { steps: 30 });
      await page.mouse.up();
      frames += 60;
    }
    await page.locator('#spot-map .maplibregl-canvas[tabindex="0"]').focus();
    for (let i = 0; i < 4; i += 1) {
      await page.keyboard.press('Minus');
      await page.keyboard.press('Equal');
    }
    // ズームと測った回数が、間を 500ms 空けて2回続けて同じになるまで待つ
    // （拡大縮小の動きと、その後の測り直しが終わってから数える）
    await waitUntilSteady(
      () =>
        Promise.all([
          page.locator('[data-zoom]').getAttribute('data-zoom'),
          page.evaluate(
            () => (window as unknown as { __measures: number }).__measures,
          ),
        ]),
      'ズームと測った回数が止まる',
      [500],
    );
    const measures = await page.evaluate(
      () => (window as unknown as { __measures: number }).__measures,
    );
    test.info().annotations.push({
      type: 'measures',
      description: `${measures} 回（地図のドラッグ ${frames} 歩と拡大縮小 8 回の間）`,
    });
    // 地図の移動では測らない決まり（計画 決めたこと8）。ピンの出し入れなどで数回は許す
    expect(measures).toBeLessThanOrEqual(20);
  });
});
