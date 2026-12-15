import { describe, expect, it } from 'vitest';
import { boxInside, boxesOverlap } from '../src/lib/boxOverlap';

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

describe('boxInside', () => {
  const sheet = box(0, 200, 400, 300);

  it('returns true when the inner box is inside', () => {
    expect(boxInside(sheet, box(20, 250, 58, 44))).toBe(true);
  });

  it('returns true when the inner box touches the edges', () => {
    expect(boxInside(sheet, box(0, 200, 400, 300))).toBe(true);
    expect(boxInside(sheet, box(342, 456, 58, 44))).toBe(true);
  });

  it('allows up to 1px outside by default', () => {
    expect(boxInside(sheet, box(-1, 199, 402, 302))).toBe(true);
    expect(boxInside(sheet, box(-0.5, 250, 58, 44))).toBe(true);
  });

  it('returns false when the inner box sticks out by more than the tolerance', () => {
    expect(boxInside(sheet, box(20, 198, 58, 44))).toBe(false);
    expect(boxInside(sheet, box(343.5, 250, 58, 44))).toBe(false);
    expect(boxInside(sheet, box(20, 457.5, 58, 44))).toBe(false);
    expect(boxInside(sheet, box(-1.5, 250, 58, 44))).toBe(false);
  });

  it('uses the given tolerance', () => {
    expect(boxInside(sheet, box(20, 198, 58, 44), 0)).toBe(false);
    expect(boxInside(sheet, box(20, 199.5, 58, 44), 0)).toBe(false);
    expect(boxInside(sheet, box(20, 197, 58, 44), 3)).toBe(true);
  });

  it('returns false when the boxes do not overlap', () => {
    expect(boxInside(sheet, box(500, 250, 58, 44))).toBe(false);
    expect(boxInside(sheet, box(20, 0, 58, 44))).toBe(false);
  });
});
