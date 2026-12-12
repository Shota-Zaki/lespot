import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

// スマホ幅で、知らせ（トースト）がシートの上端の帯（つまみ・見出し・×）をふさがない（2026-12-12）。
// 置き場所は上から順に：パネルの上 → 既定の位置（帯に重ならないとき）→ 帯のすぐ下
// → パネルの上（地図の中心に重なってもよい）→ 帯のすぐ下（下の間を 0 まで縮める）→ 既定の位置。
// PC の幅は変えない。
// 位置情報は未許可のまま起動し、40字の知らせ「位置情報が許可されていません。…」で確かめる。
// 知らせは8秒で消えるので、確かめる前に毎回「通知を閉じる」にフォーカスを置いて止める
// （フォーカスで置き場所は変わらない。notices.spec.ts と同じ止め方）。
// API は Cloudflare Worker にしか無いので、ここでは応答を差し替える。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};
/** 40字。8秒で自分で消える */
const DENIED =
  '位置情報が許可されていません。ブラウザの設定で許可すると、現在地から探せます。';
type Size = { width: number; height: number };
type State = 'half' | 'peek' | 'full' | 'place' | 'expanded';
type Box = { x: number; y: number; width: number; height: number };

const SIZES: Size[] = [
  { width: 390, height: 600 },
  { width: 320, height: 568 },
  { width: 390, height: 664 },
  { width: 664, height: 390 },
  { width: 740, height: 360 },
  { width: 320, height: 740 },
  { width: 390, height: 844 },
];

test.beforeEach(async ({ page }) => {
  // スポットの確認期限（validUntil）が実行日で変わらないよう、日付を固定する
  await page.clock.setFixedTime(new Date('2026-12-05T03:00:00Z'));
  await page.route('https://tiles.openfreemap.org/**', (r) => r.abort());
  await page.route('**/api/spots', (r) => r.fulfill({ json: data }));
  await page.route('**/api/submissions', (r) =>
    r.fulfill({ json: { submissions: [] } }),
  );
});

const bar = (page: Page) => page.locator('[data-notice-bar]');
const closeNotice = (page: Page) =>
  page.getByRole('button', { name: '通知を閉じる' });
const listButton = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/ });
const results = (page: Page) => page.locator('#results');
const resultsGrip = (page: Page) =>
  results(page).getByRole('button', { name: 'シートを拡大または縮小' });
const placeSheet = (page: Page) =>
  page.locator('section[aria-labelledby="selected-place-title"]');

/** 知らせが出ていて、8秒で消えないよう「通知を閉じる」にフォーカスを置く */
async function holdNotice(page: Page) {
  await expect(bar(page)).toContainText(DENIED);
  await closeNotice(page).focus();
  await expect(closeNotice(page)).toBeFocused();
}

async function sheetHeight(page: Page) {
  return results(page).evaluate((el) => (el as HTMLElement).offsetHeight);
}

/** 一覧ボタンで一覧を開き、高さが落ち着くまで待つ */
async function openList(page: Page) {
  await listButton(page).click();
  await expect(results(page)).toBeVisible();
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

/** つまみの中心から 80px 下へ引く（full-sheet-top.spec.ts の reduce と同じ） */
async function dragGripDown(page: Page) {
  const box = (await resultsGrip(page).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 80, { steps: 5 });
  await page.mouse.up();
}

/** 起動して、知らせと一覧ボタンの件数が出るまで待つ */
async function start(page: Page, path: string) {
  await page.goto(path);
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  await expect(bar(page)).toContainText(DENIED);
}

/** 状態を作る。シートの入れ物と、見出し・× の名前を返す */
async function enter(page: Page, state: State) {
  if (state === 'place' || state === 'expanded') {
    await start(page, '/?spot=noritake-garden');
    await expect(placeSheet(page)).toBeVisible();
    if (state === 'expanded')
      await page
        .getByRole('button', { name: '詳細を見る', exact: true })
        .click();
    return {
      sheet: 'section[aria-labelledby="selected-place-title"]',
      title: '#selected-place-title',
      close: 'button[aria-label="スポット詳細を閉じる"]',
    };
  }
  await start(page, '/');
  await openList(page);
  if (state === 'full') {
    // 背の低い横向き（740×360）では half と full が同じ高さなので、full で隠れる一覧ボタンで確かめる
    const before = await sheetHeight(page);
    await resultsGrip(page).click();
    await expect(listButton(page)).toBeHidden();
    await expect.poll(() => sheetHeight(page)).toBeGreaterThanOrEqual(before);
  }
  if (state === 'peek') {
    const before = await sheetHeight(page);
    await dragGripDown(page);
    await expect.poll(() => sheetHeight(page)).toBeLessThan(before);
  }
  return {
    sheet: '#results',
    title: '#results-title',
    close: 'button[aria-label="結果一覧を閉じる"]',
  };
}

/**
 * 知らせとシートの上端の帯を調べ、問題を文で返す（無ければ空）。
 * - つまみ・見出し・× の中心が、知らせの中を返さない（selfOnTop の部品は、自身かその子孫を返す）
 * - 知らせの箱が、シートの上端から見出しと × の下端のうち下の方までの帯と重ならない（接するだけは可）
 * - 知らせの箱が画面の中（上端 ≥ 0、下端 ≤ 高さ、左端 ≥ 12、右端 ≤ 幅 − 56）にあり、
 *   検索の入れ物と重ならず、見えている右上の列のボタンの中心をふさがない
 */
async function sheetTopProblems(
  page: Page,
  parts: { sheet: string; title: string; close: string },
  selfOnTop: { grip: boolean; title: boolean; close: boolean },
) {
  return page.evaluate(
    ({ parts, selfOnTop }) => {
      const problems: string[] = [];
      const notice = document.querySelector('[data-notice-bar]');
      const sheet = document.querySelector(parts.sheet);
      if (!notice || !sheet) return ['知らせかシートが無い'];
      const box = notice.getBoundingClientRect();
      const targets: [string, Element | null, boolean][] = [
        ['つまみ', sheet.querySelector('.sheetGrip'), selfOnTop.grip],
        ['見出し', document.querySelector(parts.title), selfOnTop.title],
        ['×', document.querySelector(parts.close), selfOnTop.close],
      ];
      for (const [name, element, self] of targets) {
        if (!element) {
          problems.push(`${name} が無い`);
          continue;
        }
        const rect = element.getBoundingClientRect();
        const top = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2,
        );
        if (top?.closest('[data-notice-bar]'))
          problems.push(`${name} の中心が知らせの下`);
        else if (self && !(top && element.contains(top)))
          problems.push(
            `${name} の中心に別の要素：${top?.outerHTML.slice(0, 120) ?? '(なし)'}`,
          );
      }
      const sheetTop = sheet.getBoundingClientRect().top;
      const bandBottom = Math.max(
        ...[parts.title, parts.close].map(
          (selector) =>
            document.querySelector(selector)?.getBoundingClientRect().bottom ??
            0,
        ),
      );
      if (box.top < bandBottom && sheetTop < box.bottom)
        problems.push(
          `知らせ（${Math.round(box.top)}〜${Math.round(box.bottom)}）が帯（${Math.round(sheetTop)}〜${Math.round(bandBottom)}）に重なる`,
        );
      if (
        box.top < 0 ||
        box.bottom > innerHeight ||
        box.left < 12 ||
        box.right > innerWidth - 56
      )
        problems.push(`知らせが画面の決まった範囲の外：${JSON.stringify(box)}`);
      const search = document
        .querySelector('section[aria-label="スポット検索"]')
        ?.getBoundingClientRect();
      if (
        search &&
        box.left < search.right &&
        search.left < box.right &&
        box.top < search.bottom &&
        search.top < box.bottom
      )
        problems.push('知らせが検索の入れ物に重なる');
      for (const button of document.querySelectorAll<HTMLElement>(
        'button[aria-label="アカウント"], button[aria-label="使い方・情報"], button[aria-label^="スポット一覧を開く"]',
      )) {
        const rect = button.getBoundingClientRect();
        if (
          rect.width === 0 ||
          getComputedStyle(button).visibility === 'hidden'
        )
          continue;
        const top = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2,
        );
        if (top?.closest('[data-notice-bar]'))
          problems.push(
            `${button.getAttribute('aria-label')} の中心が知らせの下`,
          );
      }
      return problems;
    },
    { parts, selfOnTop },
  );
}

/**
 * 完了条件6：変更前の決まりで置ける状態では、変更前と同じ置き場所にある。
 * 変更前の決まり（notices.spec.ts の 2026-12-08 の決まり）を、いま画面にある知らせの高さで、ここで計算する
 * （文字の幅で知らせの行数が変わる環境（CI の Linux など）でも、同じ意味で確かめるため）。
 * - パネルの上（パネルの上端の 12px 上。持ち上げた現在地ボタンがあれば、その上端の 8px 上の低い方）に置け、
 *   上の部品（検索の入れ物とその中身、地図の警告、「このエリアを検索」、一覧ボタン）の下端から 8px 以上あき、
 *   「投稿の続きを書く」と地図の中心のまわり（上下左右 24px）に重ならない：そこ（置き場所1）
 * - そうでなく、既定の位置（下端が画面の下から 146px）が帯に重ならない：既定の位置（置き場所2）
 * - どちらでもない：新しい置き場所（3 以降）。ここでは確かめない（帯をふさがないことは上で確かめる）
 * 返す値は「期待する下端との差」。確かめない状態は 0。
 */
async function distanceFromOldRule(page: Page, sheetSelector: string) {
  return page.evaluate((sheetSelector) => {
    const notice = document.querySelector('[data-notice-bar]');
    const sheet = document.querySelector(sheetSelector);
    if (!notice || !sheet) return Number.POSITIVE_INFINITY;
    const box = notice.getBoundingClientRect();
    const height = box.height;
    const sheetTop = sheet.getBoundingClientRect().top;
    let bottomEdge = sheetTop - 12;
    const locate = document
      .querySelector('[data-locate-button]')
      ?.getBoundingClientRect();
    // 持ち上げた現在地ボタンは、シートの上端の 12px 上にある
    if (locate && locate.height > 0 && locate.bottom <= sheetTop - 11)
      bottomEdge = Math.min(bottomEdge, locate.top - 8);
    const search = document.querySelector('section[aria-label="スポット検索"]');
    const map = document.getElementById('spot-map');
    const blockers: (Element | null | undefined)[] = [
      search,
      ...(search ? Array.from(search.children) : []),
      map?.querySelector('[role="status"]')?.parentElement,
      ...Array.from(document.querySelectorAll('button')).filter(
        (button) =>
          button.textContent?.trim() === 'このエリアを検索' ||
          (button.getAttribute('aria-label') ?? '').startsWith(
            'スポット一覧を開く',
          ),
      ),
    ];
    const limit = Math.max(
      0,
      ...blockers.map((item) => item?.getBoundingClientRect().bottom ?? 0),
    );
    const top = bottomEdge - height;
    const covers = (other: DOMRect | undefined) =>
      !!other &&
      box.left < other.right &&
      other.left < box.right &&
      top < other.bottom &&
      other.top < bottomEdge;
    const mapRect = map?.getBoundingClientRect();
    const centre = mapRect
      ? new DOMRect(
          mapRect.left + mapRect.width / 2 - 24,
          mapRect.top + mapRect.height / 2 - 24,
          48,
          48,
        )
      : undefined;
    const resume = document
      .querySelector('[data-submit-resume]')
      ?.getBoundingClientRect();
    if (top >= limit + 8 && !covers(resume) && !covers(centre))
      return Math.abs(box.bottom - bottomEdge);
    const defaultBottom = innerHeight - 146;
    const bandBottom = Math.max(
      ...Array.from(
        sheet.querySelectorAll(
          ':scope > .sheetGrip, :scope > header h2, :scope > header > button',
        ),
        (part) => part.getBoundingClientRect().bottom,
      ),
    );
    const defaultClear =
      defaultBottom <= sheetTop || defaultBottom - height >= bandBottom;
    return defaultClear ? Math.abs(box.bottom - defaultBottom) : 0;
  }, sheetSelector);
}

async function expectOldRuleKept(page: Page, label: string, sheet: string) {
  await expect
    .poll(() => distanceFromOldRule(page, sheet), {
      message: `${label}：変更前の決まりで置ける状態では、変更前と同じ置き場所にある`,
    })
    .toBeLessThanOrEqual(1);
}

test.describe('on phone widths the notice keeps the top of the sheet pressable', () => {
  for (const size of SIZES) {
    const name = `${size.width}×${size.height}`;
    test.describe(name, () => {
      test.use({ viewport: size });

      for (const state of [
        'half',
        'peek',
        'full',
        'place',
        'expanded',
      ] as const) {
        test(`${name} ${state}: the grip, title and close button are not under the notice`, async ({
          page,
        }, testInfo) => {
          test.skip(
            testInfo.project.name !== 'desktop',
            '画面の大きさを決めて確かめるので、1つのプロジェクトだけで動かす',
          );
          const parts = await enter(page, state);
          // 664×390 の「詳細を見る」の × は、右上の列に覆われている（知らせとは別の既存の重なり）
          const railOverClose = name === '664×390' && state === 'expanded';
          await expect
            .poll(async () => {
              await holdNotice(page);
              return sheetTopProblems(page, parts, {
                grip: true,
                title: true,
                close: !railOverClose,
              });
            })
            .toEqual([]);
          await expectOldRuleKept(page, `${name} ${state}`, parts.sheet);
        });
      }
    });
  }
});

test.describe('390×600', () => {
  test.use({ viewport: { width: 390, height: 600 } });

  test('after reducing the list to peek, pulling the grip down again closes the list', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop',
      '画面の大きさを決めて確かめるので、1つのプロジェクトだけで動かす',
    );
    await enter(page, 'peek');
    await holdNotice(page);
    // つまみの中心が、知らせではなくつまみ自身を返す（変更前は知らせが返り、引いても閉じない）
    await expect
      .poll(() =>
        resultsGrip(page).evaluate((element) => {
          const rect = element.getBoundingClientRect();
          const top = document.elementFromPoint(
            rect.left + rect.width / 2,
            rect.top + rect.height / 2,
          );
          return top && element.contains(top)
            ? true
            : (top?.outerHTML.slice(0, 200) ?? '(なし)');
        }),
      )
      .toBe(true);
    await dragGripDown(page);
    await expect(results(page)).toHaveCount(0);
  });
});

test.describe('1280×800', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('on PC widths the notice stays above the bottom dock while the list and the details are open', async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop',
      '画面の大きさを決めて確かめるので、1つのプロジェクトだけで動かす',
    );
    const same = async (label: string, before: Box) => {
      await expect
        .poll(
          async () => {
            await holdNotice(page);
            const box = (await bar(page).boundingBox())!;
            return Math.max(
              Math.abs(box.x - before.x),
              Math.abs(box.y - before.y),
              Math.abs(box.width - before.width),
              Math.abs(box.height - before.height),
            );
          },
          { message: `${label}：知らせの箱がシートなしのときと同じ` },
        )
        .toBeLessThanOrEqual(1);
    };
    await start(page, '/?spot=noritake-garden');
    await expect(placeSheet(page)).toBeVisible();
    await holdNotice(page);
    // 詳細を閉じて、シートの無いときの箱を基準にする
    const viewport = page.viewportSize()!;
    const closed = await (async () => {
      await page.getByRole('button', { name: 'スポット詳細を閉じる' }).click();
      await expect(placeSheet(page)).toHaveCount(0);
      await holdNotice(page);
      return (await bar(page).boundingBox())!;
    })();
    // PC の既定の位置：横の中央、下のドックの上
    expect(
      Math.abs(closed.x + closed.width / 2 - viewport.width / 2),
    ).toBeLessThanOrEqual(1);

    await openList(page);
    await same('一覧', closed);
    await page.getByRole('button', { name: '結果一覧を閉じる' }).click();

    await page.getByLabel('スポット名・場所').fill('ノリタケ');
    await page.getByRole('option', { name: /ノリタケの森/ }).click();
    await expect(placeSheet(page)).toBeVisible();
    await same('詳細（小さい表示）', closed);
    await page.getByRole('button', { name: '詳細を見る', exact: true }).click();
    await same('詳細を見る', closed);
  });
});
