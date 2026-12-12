import { expect, it } from 'vitest';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  clampZoom,
  computeContinuousZoomRate,
  computeNextZoom,
  computeSlideZoomDelta,
  computeThumbOffset,
  isDoubleTapWindow,
} from '../src/lib/slideZoom';

it('sliding UP (negative deltaY) zooms IN, sliding DOWN (positive deltaY) zooms OUT', () => {
  const upDelta = computeSlideZoomDelta(-40);
  const downDelta = computeSlideZoomDelta(40);
  expect(
    upDelta,
    `expected positive zoom delta on slide up, got ${upDelta}`,
  ).toBeGreaterThan(0);
  expect(
    downDelta,
    `expected negative zoom delta on slide down, got ${downDelta}`,
  ).toBeLessThan(0);
  expect(upDelta).toBe(-downDelta);
});

it('small movements within deadzone produce zero zoom delta', () => {
  expect(computeSlideZoomDelta(0)).toBe(0);
  expect(computeSlideZoomDelta(3)).toBe(0);
  expect(computeSlideZoomDelta(-4)).toBe(0);
});

it('computeNextZoom clamps within MIN_ZOOM and MAX_ZOOM', () => {
  expect(computeNextZoom(18.5, -400)).toBe(MAX_ZOOM);
  expect(computeNextZoom(3.5, 400)).toBe(MIN_ZOOM);
  expect(clampZoom(Number.NaN)).toBe(14);
});

it('computeThumbOffset stays within track travel bounds', () => {
  expect(computeThumbOffset(-100, 48)).toBe(-48);
  expect(computeThumbOffset(100, 48)).toBe(48);
  expect(computeThumbOffset(12, 48)).toBe(12);
});

it('continuous zoom rate is positive when pulled up, negative when pulled down, zero in center deadzone', () => {
  expect(computeContinuousZoomRate(0, 48)).toBe(0);
  expect(computeContinuousZoomRate(2, 48)).toBe(0);
  expect(computeContinuousZoomRate(-48, 48)).toBeGreaterThan(2.5);
  expect(computeContinuousZoomRate(48, 48)).toBeLessThan(-2.5);
});

it('isDoubleTapWindow detects quick nearby second tap and rejects distant or slow taps', () => {
  expect(
    isDoubleTapWindow(1000, 1220, { x: 200, y: 300 }, { x: 210, y: 315 }),
  ).toBe(true);
  expect(
    isDoubleTapWindow(1000, 1500, { x: 200, y: 300 }, { x: 205, y: 305 }),
  ).toBe(false);
  expect(
    isDoubleTapWindow(1000, 1150, { x: 200, y: 300 }, { x: 300, y: 300 }),
  ).toBe(false);
});
