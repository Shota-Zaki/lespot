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

export async function hasWebGl(page: Page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  });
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
