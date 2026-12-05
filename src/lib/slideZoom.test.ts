import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  clampZoom,
  computeContinuousZoomRate,
  computeNextZoom,
  computeSlideZoomDelta,
  computeThumbOffset,
  isDoubleTapWindow,
} from './slideZoom';

test('sliding UP (negative deltaY) zooms IN, sliding DOWN (positive deltaY) zooms OUT', () => {
  const upDelta = computeSlideZoomDelta(-40);
  const downDelta = computeSlideZoomDelta(40);
  assert.ok(
    upDelta > 0,
    `expected positive zoom delta on slide up, got ${upDelta}`,
  );
  assert.ok(
    downDelta < 0,
    `expected negative zoom delta on slide down, got ${downDelta}`,
  );
  assert.equal(upDelta, -downDelta);
});

test('small movements within deadzone produce zero zoom delta', () => {
  assert.equal(computeSlideZoomDelta(0), 0);
  assert.equal(computeSlideZoomDelta(3), 0);
  assert.equal(computeSlideZoomDelta(-4), 0);
});

test('computeNextZoom clamps within MIN_ZOOM and MAX_ZOOM', () => {
  assert.equal(computeNextZoom(18.5, -400), MAX_ZOOM);
  assert.equal(computeNextZoom(3.5, 400), MIN_ZOOM);
  assert.equal(clampZoom(Number.NaN), 14);
});

test('computeThumbOffset stays within track travel bounds', () => {
  assert.equal(computeThumbOffset(-100, 48), -48);
  assert.equal(computeThumbOffset(100, 48), 48);
  assert.equal(computeThumbOffset(12, 48), 12);
});

test('continuous zoom rate is positive when pulled up, negative when pulled down, zero in center deadzone', () => {
  assert.equal(computeContinuousZoomRate(0, 48), 0);
  assert.equal(computeContinuousZoomRate(2, 48), 0);
  assert.ok(computeContinuousZoomRate(-48, 48) > 2.5);
  assert.ok(computeContinuousZoomRate(48, 48) < -2.5);
});

test('isDoubleTapWindow detects quick nearby second tap and rejects distant or slow taps', () => {
  assert.equal(
    isDoubleTapWindow(1000, 1220, { x: 200, y: 300 }, { x: 210, y: 315 }),
    true,
  );
  assert.equal(
    isDoubleTapWindow(1000, 1500, { x: 200, y: 300 }, { x: 205, y: 305 }),
    false,
  );
  assert.equal(
    isDoubleTapWindow(1000, 1150, { x: 200, y: 300 }, { x: 300, y: 300 }),
    false,
  );
});
