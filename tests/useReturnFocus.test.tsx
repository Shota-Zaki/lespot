import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { useReturnFocus } from '../src/hooks/useReturnFocus';
import { focusOnMount } from '../src/lib/focusOnMount';

/** 2段階の確認と、ボタンを作り直す操作（一覧の読み込み直しの代わり）だけを持つ部品 */
function Confirm() {
  const [confirming, setConfirming] = useState(false);
  const [shown, setShown] = useState(true);
  const { setReturnFocusTo, returnFocusRef } = useReturnFocus();
  return (
    <>
      {shown &&
        (confirming ? (
          <button
            type="button"
            ref={focusOnMount}
            onClick={() => {
              setConfirming(false);
              setReturnFocusTo('delete');
            }}
          >
            やめる
          </button>
        ) : (
          <button
            type="button"
            ref={returnFocusRef('delete')}
            onClick={() => {
              setReturnFocusTo(null);
              setConfirming(true);
            }}
          >
            削除する
          </button>
        ))}
      <button type="button" onClick={() => setShown((v) => !v)}>
        作り直す
      </button>
    </>
  );
}

it('returns the focus once and then forgets the target', async () => {
  render(<Confirm />);
  await userEvent.click(screen.getByRole('button', { name: '削除する' }));
  expect(screen.getByRole('button', { name: 'やめる' })).toHaveFocus();
  await userEvent.click(screen.getByRole('button', { name: 'やめる' }));
  expect(screen.getByRole('button', { name: '削除する' })).toHaveFocus();

  // 戻した後にボタンが作り直されても、フォーカスを奪わない
  const rebuild = screen.getByRole('button', { name: '作り直す' });
  await userEvent.click(rebuild);
  await userEvent.click(rebuild);
  expect(screen.getByRole('button', { name: '削除する' })).not.toHaveFocus();
  expect(rebuild).toHaveFocus();

  // もう一度確認を開いて「やめる」と、また戻る
  await userEvent.click(screen.getByRole('button', { name: '削除する' }));
  await userEvent.click(screen.getByRole('button', { name: 'やめる' }));
  expect(screen.getByRole('button', { name: '削除する' })).toHaveFocus();
});
