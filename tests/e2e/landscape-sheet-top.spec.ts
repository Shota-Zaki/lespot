import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

// スマホの作り（幅 799px 以下）の横向きで、一覧・詳細・投稿のシートのつまみ・見出し・× が
// 右上の列（アカウント・使い方・情報・一覧ボタン）に覆われず、× がその列と重ならない（2026-12-12）。
// 横向きだけ、シートの見出しの帯の右に右上の列の幅（右端 12＋ボタン 46＋間 8＝66px）の余白を取る。
// z-index・シートの高さは変えない。縦向きと PC の作りは変えない。
// 文字の幅で箱が変わるので、箱は固定の値で書かず、規則（重ならない・右端が幅−66 以下・余白を戻した時との差）で確かめる。
// API は Cloudflare Worker にしか無いので、ここでは応答を差し替える。

const data = JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')) as {
  schemaVersion: number;
  spots: { id: string; name: string }[];
};

/** 利用者の投稿（架空。chosen-spot-and-locate-button-extra.spec.ts と同じ）。2件目は名前が長い */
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
type Box = { x: number; y: number; width: number; height: number };
type State =
  'place' | 'expanded' | 'peek' | 'half' | 'full' | 'postShort' | 'postLong';
type Parts = { sheet: string; title: string; close: string; grip: boolean };

const LANDSCAPE: Size[] = [
  { width: 664, height: 390 },
  { width: 740, height: 360 },
  { width: 667, height: 375 },
  { width: 568, height: 320 },
];
const PORTRAIT: Size[] = [
  { width: 390, height: 844 },
  { width: 390, height: 664 },
  { width: 320, height: 740 },
  { width: 390, height: 600 },
];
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
];
/** 右上の列の右端 12px ＋ ボタン 46px ＋ 間 8px */
const RAIL_CLEARANCE = 66;
/** 右上の列のボタン（App.tsx の aria-label） */
const RAIL = [
  'button[aria-label="アカウント"]',
  'button[aria-label="使い方・情報"]',
  'button[aria-label^="スポット一覧を開く"]',
];
/** 見出しの帯の右の余白を変更前（スマホの作りの 16px）に戻す */
const RESTORE_PADDING = `#results > header,
  section[aria-labelledby="selected-place-title"] > header,
  section[aria-labelledby="selected-submission-title"] > header {
  padding-right: 16px !important;
}`;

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

async function start(page: Page, path: string) {
  await page.goto(path);
  await expect(listButton(page)).toHaveAttribute('aria-label', /（\d+件）/);
  await dismissNotice(page);
}

async function hasWebGl(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
}

const PLACE: Parts = {
  sheet: 'section[aria-labelledby="selected-place-title"]',
  title: '#selected-place-title',
  close: 'button[aria-label="スポット詳細を閉じる"]',
  grip: true,
};
const LIST: Parts = {
  sheet: '#results',
  title: '#results-title',
  close: 'button[aria-label="結果一覧を閉じる"]',
  grip: true,
};
const POST: Parts = {
  sheet: 'section[aria-labelledby="selected-submission-title"]',
  title: '#selected-submission-title',
  close: 'button[aria-label="投稿の詳細を閉じる"]',
  grip: false,
};

/** 状態を作り、確かめる部品を返す。投稿のピンが出ない環境では skip する */
async function enter(page: Page, state: State): Promise<Parts> {
  if (state === 'place' || state === 'expanded') {
    await start(page, '/?spot=noritake-garden');
    await expect(page.locator(PLACE.sheet)).toBeVisible();
    if (state === 'expanded') {
      await page
        .getByRole('button', { name: '詳細を見る', exact: true })
        .click();
      await expect(
        page.getByRole('button', { name: '詳細を閉じる', exact: true }),
      ).toBeVisible();
    }
    return PLACE;
  }
  if (state === 'postShort' || state === 'postLong') {
    await start(page, '/');
    test.skip(
      !(await hasWebGl(page)),
      'この Chromium では WebGL が使えず、投稿のピンが出ないため',
    );
    const item = SUBMISSIONS[state === 'postShort' ? 0 : 1]!;
    const pin = page.locator(`button[data-submission-id="${item.id}"]`);
    await expect(pin).toHaveCount(1);
    // ピンが画面の外（背の低い横向き）でも開けるよう、クリックのイベントを直接送る
    await pin.dispatchEvent('click');
    await expect(page.locator(POST.title)).toHaveText(item.name);
    return POST;
  }
  await start(page, '/');
  await listButton(page).click();
  await expect(results(page)).toBeVisible();
  await settleList(page);
  if (state === 'full') {
    // 背の低い横向き（740×360）では half と full が同じ高さなので、full で隠れる一覧ボタンで確かめる
    const before = await sheetHeight(page);
    await resultsGrip(page).click();
    await expect(listButton(page)).toBeHidden();
    await expect.poll(() => sheetHeight(page)).toBeGreaterThanOrEqual(before);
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
  }
  return LIST;
}

type Measure = {
  sheet: Box;
  zIndex: string;
  close: Box;
  headerPaddingRight: string;
  /** つまみ・見出し・× のうち、中心が自身（かその子孫）でないもの */
  notOnTop: string[];
  /** 見えている右上の列のボタン（箱、中心が自身か） */
  rail: { selector: string; box: Box; onTop: boolean }[];
};

/** シートの scrollTop を 0 にして、箱と中心の要素を測る */
async function measure(page: Page, parts: Parts): Promise<Measure> {
  await dismissNotice(page);
  return page.evaluate(
    ({ parts, railSelectors }) => {
      const toBox = (r: DOMRect) => ({
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
      });
      const isOnTop = (element: Element) => {
        const r = element.getBoundingClientRect();
        const top = document.elementFromPoint(
          r.left + r.width / 2,
          r.top + r.height / 2,
        );
        return !!top && element.contains(top);
      };
      const sheet = document.querySelector<HTMLElement>(parts.sheet)!;
      sheet.scrollTop = 0;
      const close = document.querySelector(parts.close)!;
      const targets: [string, Element | null][] = [
        ['見出し', document.querySelector(parts.title)],
        ['×', close],
      ];
      if (parts.grip)
        targets.push(['つまみ', sheet.querySelector(':scope > .sheetGrip')]);
      const notOnTop = targets
        .filter(([, element]) => !element || !isOnTop(element))
        .map(([name]) => name);
      const rail = railSelectors.flatMap((selector) => {
        const button = document.querySelector(selector);
        if (!button || getComputedStyle(button).visibility !== 'visible')
          return [];
        return [
          {
            selector,
            box: toBox(button.getBoundingClientRect()),
            onTop: isOnTop(button),
          },
        ];
      });
      return {
        sheet: toBox(sheet.getBoundingClientRect()),
        zIndex: getComputedStyle(sheet).zIndex,
        close: toBox(close.getBoundingClientRect()),
        headerPaddingRight: getComputedStyle(
          sheet.querySelector(':scope > header')!,
        ).paddingRight,
        notOnTop,
        rail,
      };
    },
    { parts, railSelectors: RAIL },
  );
}

/** 見出しの帯の右の余白を変更前の 16px に戻して測る（測った後は元に戻す） */
async function measureWithOldPadding(page: Page, parts: Parts) {
  const style = await page.addStyleTag({ content: RESTORE_PADDING });
  const measured = await measure(page, parts);
  await style.evaluate((el) => (el as HTMLElement).remove());
  return measured;
}

/** 2つの箱が重なるか（接するだけは重ならない） */
function intersects(a: Box, b: Box) {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

function expectSameBox(actual: Box, expected: Box, what: string) {
  for (const key of ['x', 'y', 'width', 'height'] as const)
    expect(
      Math.abs(actual[key] - expected[key]),
      `${what} の ${key}（${actual[key]} と ${expected[key]}）`,
    ).toBeLessThanOrEqual(1);
}

/** シートの z-index（App.module.css の決まり。文字の幅に依らない） */
function expectedZIndex(state: State, size: Size) {
  // 投稿の詳細と一覧の full は右上の列（1100）より前。「詳細を見る」は背の低い画面（380px 以下）だけ前
  if (state === 'postShort' || state === 'postLong' || state === 'full')
    return '1110';
  if (state === 'expanded' && size.height <= 380) return '1110';
  return '1050';
}

test.describe('landscape phone layout', () => {
  for (const size of LANDSCAPE) {
    const name = `${size.width}×${size.height}`;
    test.describe(name, () => {
      test.use({ viewport: size });

      for (const state of STATES) {
        test(`${name} ${state}: the grip, title and close button are clear of the top-right buttons`, async ({
          page,
        }) => {
          const parts = await enter(page, state);
          const after = await measure(page, parts);

          // 完了条件2：つまみ・見出し・× の中心が自身
          expect(after.notOnTop, 'つまみ・見出し・× の中心で押せる').toEqual(
            [],
          );
          // 完了条件3：× が見えている右上の列のボタンと重ならない
          for (const button of after.rail)
            expect(
              intersects(after.close, button.box),
              `× が ${button.selector} と重ならない`,
            ).toBe(false);
          // 完了条件4：× の右端が 幅 − 66px 以下
          expect(after.close.x + after.close.width).toBeLessThanOrEqual(
            size.width - RAIL_CLEARANCE + 1,
          );
          // 完了条件8：シートの下に入らない右上の列のボタン（シートが列より後ろか、箱が重ならない）は中心で押せる
          for (const button of after.rail)
            if (
              Number(after.zIndex) < 1100 ||
              !intersects(after.sheet, button.box)
            )
              expect(button.onTop, `${button.selector} の中心で押せる`).toBe(
                true,
              );

          // 完了条件5：シートの箱と z-index は、余白を変更前に戻したときと同じ
          expect(after.zIndex).toBe(expectedZIndex(state, size));
          const before = await measureWithOldPadding(page, parts);
          expect(before.headerPaddingRight).toBe('16px');
          expectSameBox(after.sheet, before.sheet, 'シート');
        });
      }

      test(`${name}: the expanded spot details close with ×`, async ({
        page,
      }) => {
        // 完了条件1：「詳細を見る」の × の中心がそのボタン自身で、押すとシートが閉じる
        const parts = await enter(page, 'expanded');
        const close = page.locator(parts.close);
        expect(
          await close.evaluate((element) => {
            const r = element.getBoundingClientRect();
            const top = document.elementFromPoint(
              r.left + r.width / 2,
              r.top + r.height / 2,
            );
            return !!top && element.contains(top);
          }),
        ).toBe(true);
        await close.click();
        await expect(page.locator(parts.sheet)).toHaveCount(0);
      });

      test(`${name}: the info panel stays as before`, async ({ page }) => {
        // 完了条件7：情報パネルは変えない（右 12px、上 180px、幅 min(360px, 100% − 24px)、高さの上限 100dvh − 196px）
        await start(page, '/');
        await page
          .getByRole('button', { name: '使い方・情報', exact: true })
          .click();
        const panel = page.locator('aside[aria-labelledby="info-title"]');
        await expect(panel).toBeVisible();
        const box = (await panel.boundingBox())!;
        const width = Math.min(360, size.width - 24);
        expectSameBox(
          { ...box, height: Math.min(box.height, size.height - 196) },
          {
            x: size.width - 12 - width,
            y: 180,
            width,
            height: size.height - 196,
          },
          '情報パネル',
        );
        const measured = await page.evaluate(() => {
          const isOnTop = (element: Element | null) => {
            if (!element) return false;
            const r = element.getBoundingClientRect();
            const top = document.elementFromPoint(
              r.left + r.width / 2,
              r.top + r.height / 2,
            );
            return !!top && element.contains(top);
          };
          const header = document.querySelector(
            'aside[aria-labelledby="info-title"] > header',
          )!;
          return {
            title: isOnTop(document.querySelector('#info-title')),
            close: isOnTop(
              document.querySelector('button[aria-label="情報を閉じる"]'),
            ),
            paddingRight: getComputedStyle(header).paddingRight,
          };
        });
        expect(measured).toEqual({
          title: true,
          close: true,
          paddingRight: '16px',
        });
      });
    });
  }
});

test.describe('portrait phone and PC layouts stay as before', () => {
  // 完了条件6：見出しの帯の右の余白は変わらず（縦向き 16px、PC 18px）、× はその内側の右端にある。
  // 余白を足していないので、シートの箱は余白を戻したときと同じ
  for (const size of [...PORTRAIT, ...PC]) {
    const name = `${size.width}×${size.height}`;
    const padding = size.width >= 800 ? 18 : 16;
    test.describe(name, () => {
      test.use({ viewport: size });

      for (const state of STATES) {
        // PC の作りの一覧にはつまみが無く、peek・full が無い
        if (size.width >= 800 && (state === 'peek' || state === 'full'))
          continue;
        test(`${name} ${state}: the header padding and close button are unchanged`, async ({
          page,
        }) => {
          const parts = await enter(page, state);
          const after = await measure(page, parts);
          expect(after.headerPaddingRight).toBe(`${padding}px`);
          expect(
            Math.abs(
              after.close.x +
                after.close.width -
                (after.sheet.x + after.sheet.width - padding),
            ),
          ).toBeLessThanOrEqual(1);
          if (size.width < 800) {
            const before = await measureWithOldPadding(page, parts);
            expectSameBox(after.sheet, before.sheet, 'シート');
            expectSameBox(after.close, before.close, '×');
          }
        });
      }
    });
  }
});
