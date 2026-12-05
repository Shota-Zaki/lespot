// @vitest-environment node
import { beforeEach, expect, it } from 'vitest';
import { clearLimits, spend } from '../worker/limiter';

const HOUR = 60 * 60 * 1000;

beforeEach(() => clearLimits());

it('allows up to the limit within the window and counts each key separately', () => {
  expect(spend('a', 3, 5, HOUR, 0)).toBe(true);
  expect(spend('a', 2, 5, HOUR, 10)).toBe(true);
  // 超える分は記録しないので、収まる量ならまだ使える
  expect(spend('a', 1, 5, HOUR, 20)).toBe(false);
  expect(spend('b', 5, 5, HOUR, 20)).toBe(true);
});

it('starts over after the window has passed', () => {
  expect(spend('a', 5, 5, HOUR, 0)).toBe(true);
  expect(spend('a', 1, 5, HOUR, HOUR - 1)).toBe(false);
  expect(spend('a', 5, 5, HOUR, HOUR)).toBe(true);
});

it('drops expired keys instead of growing without bound', () => {
  for (let i = 0; i < 5000; i++) spend(`old-${i}`, 1, 1, HOUR, 0);
  expect(spend('old-0', 1, 1, HOUR, 1)).toBe(false);
  // 期限が切れた記録は、満杯になったときに捨てる
  expect(spend('new', 1, 1, HOUR, HOUR + 1)).toBe(true);
  expect(spend('new', 1, 1, HOUR, HOUR + 2)).toBe(false);
});
