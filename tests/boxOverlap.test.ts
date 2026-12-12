import { describe, expect, it } from 'vitest';
import { boxesOverlap } from '../src/lib/boxOverlap';

const box = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

describe('boxesOverlap', () => {
  const button = box(100, 100, 58, 68);

  it('returns true when the boxes overlap, in either order', () => {
    const pin = box(140, 150, 34, 40);
    expect(boxesOverlap(button, pin)).toBe(true);
    expect(boxesOverlap(pin, button)).toBe(true);
  });

  it('returns true when one box is inside the other', () => {
    expect(boxesOverlap(button, box(110, 110, 10, 10))).toBe(true);
  });

  it('returns false when the boxes only touch along an edge', () => {
    expect(boxesOverlap(button, box(158, 100, 34, 40))).toBe(false);
    expect(boxesOverlap(button, box(66, 100, 34, 40))).toBe(false);
    expect(boxesOverlap(button, box(100, 168, 34, 40))).toBe(false);
    expect(boxesOverlap(button, box(100, 60, 34, 40))).toBe(false);
  });

  it('returns false when the boxes are apart', () => {
    expect(boxesOverlap(button, box(300, 100, 34, 40))).toBe(false);
    expect(boxesOverlap(button, box(100, 300, 34, 40))).toBe(false);
  });
});
