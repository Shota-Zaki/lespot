import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ModalSheet } from '../src/components/sheets/ModalSheet';

function renderSheet(narrow?: boolean) {
  const ref = createRef<HTMLDivElement>();
  const onClose = vi.fn();
  const view = render(
    <ModalSheet
      dialogRef={ref}
      titleId="sample-title"
      title="見本のシート"
      closeLabel="見本のシートを閉じる"
      onClose={onClose}
      narrow={narrow}
    >
      <p>中身</p>
      <button type="button">中のボタン</button>
    </ModalSheet>,
  );
  return { ref, onClose, ...view };
}

it('draws the dialog, the card, the heading row and the children in order', () => {
  const { ref } = renderSheet();
  const dialog = screen.getByRole('dialog', { name: '見本のシート' });
  expect(dialog.tagName).toBe('DIV');
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  expect(dialog.getAttribute('aria-labelledby')).toBe('sample-title');
  expect(ref.current).toBe(dialog);

  // dialog > div（カード） > div（見出しの行） > h2 と button
  const heading = dialog.querySelector(':scope > div > div > h2');
  expect(heading).toBe(screen.getByRole('heading', { name: '見本のシート' }));
  expect(heading?.id).toBe('sample-title');
  expect(heading?.getAttribute('tabindex')).toBe('-1');
  const close = heading?.nextElementSibling;
  expect(close?.tagName).toBe('BUTTON');
  expect(close?.getAttribute('type')).toBe('button');
  expect(close?.getAttribute('aria-label')).toBe('見本のシートを閉じる');
  expect(close?.textContent).toBe('×');
  expect(close?.nextElementSibling).toBeNull();

  // 中身はカードの直下で、見出しの行の後ろ
  const card = dialog.firstElementChild;
  expect(dialog.children).toHaveLength(1);
  expect(Array.from(card?.children ?? []).map((el) => el.tagName)).toEqual([
    'DIV',
    'P',
    'BUTTON',
  ]);
});

it('calls onClose when the close button is pressed', async () => {
  const { onClose } = renderSheet();
  await userEvent.click(
    screen.getByRole('button', { name: '見本のシートを閉じる' }),
  );
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('adds one more class to the card only when narrow', () => {
  const wide = renderSheet();
  const wideCard = wide.getByRole('dialog').firstElementChild;
  expect(wideCard?.classList).toHaveLength(1);
  wide.unmount();

  const narrow = renderSheet(true);
  const narrowCard = narrow.getByRole('dialog').firstElementChild;
  expect(narrowCard?.classList).toHaveLength(2);
  expect(narrowCard?.classList.contains(wideCard?.classList[0] ?? '')).toBe(
    true,
  );
});
