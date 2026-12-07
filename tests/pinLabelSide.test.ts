import { describe, expect, it } from 'vitest';
import {
  choosePinLabelSide,
  PIN_NAME_MODE_TEXT,
  nextPinNameMode,
  type PinLabelPositionInput,
} from '../src/lib/pinTheme';

const LABEL_WIDTH = 96;

function pin(id: string, x: number, y = 300): PinLabelPositionInput {
  return { id, x, y, labelWidth: LABEL_WIDTH };
}

describe.each([390, 1024])('choosePinLabelSide (viewport %ipx)', (width) => {
  const centre = width / 2;

  it('puts the label on the right for a single pin in the middle', () => {
    const p = pin('a', centre);
    expect(choosePinLabelSide(p, [p], width)).toBe('right');
  });

  it('puts the label on the left near the right edge', () => {
    const p = pin('a', width - 40);
    expect(choosePinLabelSide(p, [p], width)).toBe('left');
  });

  it('puts the label on the left when another pin is just to the right', () => {
    const p = pin('a', centre);
    const other = pin('b', centre + 51);
    expect(choosePinLabelSide(p, [p, other], width)).toBe('left');
  });

  it('hides the label of the middle pin of three pins about 51px apart', () => {
    const left = pin('l', centre - 51);
    const mid = pin('m', centre);
    const right = pin('r', centre + 51);
    expect(choosePinLabelSide(mid, [left, mid, right], width)).toBe('hidden');
  });

  it('hides the label near the left edge when another pin is to the right', () => {
    const p = pin('a', 40);
    const other = pin('b', 91);
    expect(choosePinLabelSide(p, [p, other], width)).toBe('hidden');
  });

  it('shows the label of the selected pin on the right even if it covers another pin', () => {
    const p = pin('a', 40);
    const other = pin('b', 91);
    expect(choosePinLabelSide(p, [p, other], width, { isActive: true })).toBe(
      'right',
    );
  });

  it('keeps the label on the right when the other pin is 50px below', () => {
    const p = pin('a', centre);
    const other = pin('b', centre + 51, 350);
    expect(choosePinLabelSide(p, [p, other], width)).toBe('right');
  });

  it('keeps the label on the right when the other pin is beyond the label', () => {
    const p = pin('a', 60);
    const other = pin('b', 60 + 22 + LABEL_WIDTH + 18);
    expect(choosePinLabelSide(p, [p, other], width)).toBe('right');
  });
});

it('puts the label on the right when the viewport width is unknown', () => {
  const p = pin('a', 400);
  const other = pin('b', 451);
  expect(choosePinLabelSide(p, [p, other], 0)).toBe('right');
});

describe('pin name modes', () => {
  it('cycles auto -> all -> none -> auto', () => {
    expect(nextPinNameMode('auto')).toBe('all');
    expect(nextPinNameMode('all')).toBe('none');
    expect(nextPinNameMode('none')).toBe('auto');
  });

  it('names the button with the visible text, the current mode and what pressing does', () => {
    for (const text of Object.values(PIN_NAME_MODE_TEXT)) {
      expect(text.label).toContain(text.short);
      expect(text.label).toMatch(/。押すと /);
    }
    expect(PIN_NAME_MODE_TEXT.auto.label).toContain('すべて表示');
  });

  const left = pin('l', 144);
  const mid = pin('m', 195);
  const right = pin('r', 246);
  const group = [left, mid, right];

  it('hides a covering name only in auto and none modes', () => {
    expect(choosePinLabelSide(mid, group, 390, { mode: 'auto' })).toBe(
      'hidden',
    );
    expect(choosePinLabelSide(mid, group, 390, { mode: 'none' })).toBe(
      'hidden',
    );
    expect(choosePinLabelSide(mid, group, 390, { mode: 'all' })).toBe('right');
  });

  it('never hides the selected pin name in none mode', () => {
    expect(
      choosePinLabelSide(mid, group, 390, { mode: 'none', isActive: true }),
    ).not.toBe('hidden');
  });

  it('shows a covering name in all mode on the left when the right does not fit', () => {
    const edgeLeft = pin('l', 300);
    const edgeMid = pin('m', 340);
    const edgeRight = pin('r', 380);
    expect(
      choosePinLabelSide(edgeMid, [edgeLeft, edgeMid, edgeRight], 390, {
        mode: 'all',
      }),
    ).toBe('left');
  });

  it('keeps the same side as auto when nothing is covered', () => {
    const single = pin('a', 195);
    for (const mode of ['auto', 'all', 'none'] as const) {
      expect(choosePinLabelSide(single, [single], 390, { mode })).toBe('right');
    }
  });
});

describe('obstacles without a label (user submission pins)', () => {
  const submissionAt = (x: number, y = 300) => ({
    x,
    y,
    halfWidth: 15,
    halfHeight: 15,
  });

  it('moves the label to the left when a submission pin is just to the right', () => {
    const p = pin('a', 195);
    expect(
      choosePinLabelSide(p, [p], 390, { obstacles: [submissionAt(260)] }),
    ).toBe('left');
  });

  it('hides the label when submission pins are on both sides', () => {
    const p = pin('a', 195);
    const obstacles = [submissionAt(130), submissionAt(260)];
    expect(choosePinLabelSide(p, [p], 390, { obstacles })).toBe('hidden');
    expect(choosePinLabelSide(p, [p], 390, { obstacles, mode: 'all' })).toBe(
      'right',
    );
  });

  it('ignores a submission pin that is well below the label', () => {
    const p = pin('a', 195);
    expect(
      choosePinLabelSide(p, [p], 390, { obstacles: [submissionAt(260, 340)] }),
    ).toBe('right');
  });
});
