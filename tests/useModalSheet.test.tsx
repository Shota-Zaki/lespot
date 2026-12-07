import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { isPlainEscape, useModalSheet } from '../src/hooks/useModalSheet';

/** 見出し・ボタン3つ（1つは押せない）・入力欄だけを持つシート */
function Sheet({ onEscape }: { onEscape: () => void }) {
  const ref = useModalSheet(onEscape);
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="t">
      <h2 id="t" tabIndex={-1}>
        見出し
      </h2>
      <button type="button">はじめ</button>
      <button type="button" disabled>
        押せない
      </button>
      <input aria-label="名前" />
      <button type="button" hidden>
        隠れている
      </button>
      <fieldset disabled>
        <button type="button">枠ごと押せない</button>
      </fieldset>
      <details>
        <summary>くわしく</summary>
        <button type="button">閉じた中身</button>
      </details>
      <button type="button" onClick={onEscape}>
        おわり
      </button>
    </div>
  );
}

/** 開く元のボタン、背後のボタン、もともと inert の部分、シートを持つ画面 */
function Page({ onEscape }: { onEscape?: () => void }) {
  const [open, setOpen] = useState(false);
  const close = () => {
    onEscape?.();
    setOpen(false);
  };
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        開く
      </button>
      <button type="button">背後</button>
      <div data-testid="already" inert>
        もともと
      </div>
      {open && <Sheet onEscape={close} />}
    </>
  );
}

it('moves the focus to the heading and returns it to the opener', async () => {
  render(<Page />);
  const opener = screen.getByRole('button', { name: '開く' });
  await userEvent.click(opener);
  expect(screen.getByRole('heading', { name: '見出し' })).toHaveFocus();
  await userEvent.click(screen.getByRole('button', { name: 'おわり' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(opener).toHaveFocus();
});

it('closes on Escape but not on Escape while the IME is composing', async () => {
  const onEscape = vi.fn();
  render(<Page onEscape={onEscape} />);
  const opener = screen.getByRole('button', { name: '開く' });
  await userEvent.click(opener);

  fireEvent.keyDown(screen.getByRole('textbox', { name: '名前' }), {
    key: 'Escape',
    isComposing: true,
  });
  fireEvent.keyDown(screen.getByRole('textbox', { name: '名前' }), {
    key: 'Escape',
    keyCode: 229,
  });
  expect(onEscape).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog')).toBeInTheDocument();

  await userEvent.keyboard('{Escape}');
  expect(onEscape).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(opener).toHaveFocus();
});

it('keeps Tab and Shift+Tab inside the sheet and skips disabled and hidden controls', async () => {
  render(<Page />);
  await userEvent.click(screen.getByRole('button', { name: '開く' }));
  const first = screen.getByRole('button', { name: 'はじめ' });
  const input = screen.getByRole('textbox', { name: '名前' });
  const last = screen.getByRole('button', { name: 'おわり' });

  // 見出しから Shift+Tab は末尾へ
  await userEvent.tab({ shift: true });
  expect(last).toHaveFocus();
  // 末尾から Tab は先頭へ
  await userEvent.tab();
  expect(first).toHaveFocus();
  // 押せないボタンを飛ばす
  await userEvent.tab();
  expect(input).toHaveFocus();
  // 隠れているボタンと、disabled な fieldset の中を飛ばし、閉じた details は見出しだけに止まる
  await userEvent.tab();
  expect(screen.getByText('くわしく')).toHaveFocus();
  await userEvent.tab();
  expect(last).toHaveFocus();
  // 先頭から Shift+Tab は末尾へ
  first.focus();
  await userEvent.tab({ shift: true });
  expect(last).toHaveFocus();
});

it('makes the rest of the page inert while open and restores it on close', async () => {
  render(<Page />);
  const behind = screen.getByRole('button', { name: '背後' });
  const already = screen.getByTestId('already');
  await userEvent.click(screen.getByRole('button', { name: '開く' }));
  expect(behind).toHaveAttribute('inert');
  expect(
    screen.getByRole('button', { name: '開く', hidden: true }),
  ).toHaveAttribute('inert');
  expect(screen.getByRole('dialog')).not.toHaveAttribute('inert');

  await userEvent.keyboard('{Escape}');
  expect(behind).not.toHaveAttribute('inert');
  expect(screen.getByRole('button', { name: '開く' })).not.toHaveAttribute(
    'inert',
  );
  // もともと inert だったものは外さない
  expect(already).toHaveAttribute('inert');
});

it('does not take the focus back when it has moved outside the sheet', async () => {
  render(<Page />);
  await userEvent.click(screen.getByRole('button', { name: '開く' }));
  // 開いている間に後から出た通知のボタンなど、シートの外へフォーカスが移った場合
  const behind = screen.getByRole('button', { name: '背後', hidden: true });
  behind.focus();
  fireEvent.keyDown(behind, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(behind).toHaveFocus();
});

it('recognizes only a plain Escape', () => {
  expect(isPlainEscape({ key: 'Escape' })).toBe(true);
  expect(isPlainEscape({ key: 'Enter' })).toBe(false);
  expect(isPlainEscape({ key: 'Escape', isComposing: true })).toBe(false);
  expect(isPlainEscape({ key: 'Escape', keyCode: 229 })).toBe(false);
  expect(
    isPlainEscape({ key: 'Escape', nativeEvent: { isComposing: true } }),
  ).toBe(false);
  for (const modifier of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey'])
    expect(isPlainEscape({ key: 'Escape', [modifier]: true })).toBe(false);
});

it('does not make toasts inert, whether shown before or after the sheet opened', async () => {
  function WithToasts() {
    const [open, setOpen] = useState(false);
    const [late, setLate] = useState(false);
    return (
      <>
        <button type="button" onClick={() => setOpen(true)}>
          開く
        </button>
        <div role="status" data-testid="early">
          前からある通知
        </div>
        {late && (
          <div role="status" data-testid="late">
            後から出た通知
          </div>
        )}
        {open && (
          <Sheet
            onEscape={() => {
              setLate(true);
            }}
          />
        )}
      </>
    );
  }
  render(<WithToasts />);
  await userEvent.click(screen.getByRole('button', { name: '開く' }));
  expect(screen.getByTestId('early')).not.toHaveAttribute('inert');
  // シートを開いたまま通知を出す（このシートでは Escape を「通知を出す」に使う）
  await userEvent.keyboard('{Escape}');
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  expect(screen.getByTestId('late')).not.toHaveAttribute('inert');
  expect(screen.getByTestId('late').closest('[inert]')).toBeNull();
  // 通知が出ても、Tab はシートの中から出ない
  await userEvent.tab();
  expect(screen.getByRole('dialog')).toContainElement(
    document.activeElement as HTMLElement,
  );
});

it('returns the focus to the fallback when the opener is gone', async () => {
  function Vanishing() {
    const [open, setOpen] = useState(false);
    return (
      <>
        {!open && (
          <button type="button" onClick={() => setOpen(true)}>
            消える開く元
          </button>
        )}
        <button type="button" id="fallback">
          代わりの戻り先
        </button>
        {open && (
          <FallbackSheet
            onEscape={() => setOpen(false)}
            fallback={() => document.getElementById('fallback')}
          />
        )}
      </>
    );
  }
  render(<Vanishing />);
  await userEvent.click(screen.getByRole('button', { name: '消える開く元' }));
  expect(screen.getByRole('heading', { name: '見出し' })).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '代わりの戻り先' })).toHaveFocus();
});

function FallbackSheet({
  onEscape,
  fallback,
}: {
  onEscape: () => void;
  fallback: () => HTMLElement | null;
}) {
  const ref = useModalSheet(onEscape, fallback);
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="f">
      <h2 id="f" tabIndex={-1}>
        見出し
      </h2>
      <button type="button">ボタン</button>
    </div>
  );
}

it('focuses the sheet itself when it has no heading', async () => {
  function NoHeading() {
    const ref = useModalSheet(() => undefined);
    return (
      <div ref={ref} role="dialog" aria-modal="true" aria-label="見出しなし">
        <button type="button">ボタン</button>
      </div>
    );
  }
  render(<NoHeading />);
  const dialog = screen.getByRole('dialog', { name: '見出しなし' });
  expect(dialog).toHaveAttribute('tabindex', '-1');
  expect(dialog).toHaveFocus();
});

it('ignores Escape with a modifier key', async () => {
  const onEscape = vi.fn();
  render(<Page onEscape={onEscape} />);
  await userEvent.click(screen.getByRole('button', { name: '開く' }));
  await userEvent.keyboard('{Shift>}{Escape}{/Shift}');
  await userEvent.keyboard('{Control>}{Escape}{/Control}');
  expect(onEscape).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});
