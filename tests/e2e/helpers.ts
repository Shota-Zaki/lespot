// 2つ以上の spec で中身が同じだったヘルパー（改善案 D3）。
// ファイル名が *.spec.ts / *.test.ts ではないので、Playwright・vitest のテストとしては走らない。
import { expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

export type Box = { x: number; y: number; width: number; height: number };

export const listButton = (page: Page) =>
  page.getByRole('button', { name: /スポット一覧を開く/ });
export const results = (page: Page) => page.locator('#results');
export const resultsGrip = (page: Page) =>
  results(page).getByRole('button', { name: 'シートを拡大または縮小' });
export const placeSheet = (page: Page) =>
  page.locator('section[aria-labelledby="selected-place-title"]');
export const bar = (page: Page) => page.locator('[data-notice-bar]');
export const closeNotice = (page: Page) =>
  page.getByRole('button', { name: '通知を閉じる' });

export async function sheetHeight(page: Page) {
  return results(page).evaluate((el) => (el as HTMLElement).offsetHeight);
}

/**
 * 一覧の小さい表示（peek）の高さ（px）。App.module.css の .sheetPeek の
 * clamp(170px, 50dvh - 25px, 206px) と同じ決まりで、画面の高さから求める（2026-12-20）。
 * offsetHeight と比べるので、0.5px の端数は切り上げて整数にする。
 */
export function peekHeight(page: Page) {
  const half = page.viewportSize()!.height / 2;
  return Math.ceil(Math.min(206, Math.max(170, half - 25)));
}

export async function hasWebGl(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
}

/**
 * read の値（JSON にして比べる）が2回続けて同じになるまで待つ（改善案 D5）。
 * 地図・シート・ピンの動きが落ち着くのを、固定の時間ではなく値で待つ。
 * intervals は読む間隔（ミリ秒）。省略すると expect.poll の既定（100・250・500・1000…）。
 */
export async function waitUntilSteady(
  read: () => Promise<unknown>,
  message: string,
  intervals?: number[],
) {
  let last: string | undefined;
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await read());
        const same = now === last;
        last = now;
        return same;
      },
      { message, intervals },
    )
    .toBe(true);
}

/** 2つの箱が重なるか（接するだけは重ならない） */
export function intersects(a: Box, b: Box) {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

/** axe の違反が無く、横にはみ出さない */
export async function expectAccessible(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

/** axe の違反が無い（横のはみ出しは確かめない） */
export async function expectNoAxeViolations(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}
