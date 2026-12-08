import { useEffect, useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { NoticeBar, type Notice } from '../src/components/ui/NoticeBar';

// 画面の知らせ（NoticeBar）の追加の確認（2026-12-08、テスト役）。
// tests/notice-bar.test.tsx に無い操作：ウィンドウ（タブ）を離れて戻る、ホバーとフォーカスの組み合わせ、
// ホバー中の置き換え。

const EIGHT_SECONDS = 8000;
const AUTO: Notice = {
  id: 1,
  text: '絞り込みを外して表示しました',
  autoDismiss: true,
};
const KEPT: Notice = {
  id: 1,
  text: 'リンクをコピーできませんでした。アドレスバーのURLを共有してください',
  autoDismiss: false,
};

let show: (notice: Notice | null) => void = () => undefined;
function Harness({ first }: { first: Notice | null }) {
  const [notice, setNotice] = useState<Notice | null>(first);
  useEffect(() => {
    show = setNotice;
  }, []);
  return (
    <>
      <button type="button">前にいたボタン</button>
      <button type="button">スポット一覧を開く</button>
      <NoticeBar
        notice={notice}
        onDismiss={() => setNotice(null)}
        fallbackFocus={() =>
          screen.queryByRole('button', { name: 'スポット一覧を開く' })
        }
        lift={null}
      />
    </>
  );
}
const closeButton = () => screen.getByRole('button', { name: '通知を閉じる' });
const pass = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
/**
 * ほかのタブ・アプリへ移って戻る。ブラウザは、フォーカスのある要素に blur（relatedTarget なし）を送り、
 * 戻ったときに focus（relatedTarget なし）を送る。その間、document.activeElement は変わらない。
 */
function leaveAndReturnToWindow(): void {
  const focused = document.activeElement as HTMLElement;
  fireEvent.focusOut(focused, { relatedTarget: null });
  fireEvent.focusIn(focused, { relatedTarget: null });
}

afterEach(() => {
  vi.useRealTimers();
});

// 1周目に見つけた不具合の確認。計画の「共通の決まり」：知らせの中にフォーカスがある状態で知らせが無くなると、
// フォーカスは知らせに入る直前の要素へ移る。ウィンドウを離れて戻ると、戻り先を忘れて
// 「スポット一覧を開く」（戻り先が無いときの要素）へ移ってしまっていた。
it('still returns focus to the element focused before the notice after the window loses and regains focus', async () => {
  render(<Harness first={KEPT} />);
  const earlier = screen.getByRole('button', { name: '前にいたボタン' });
  earlier.focus();
  closeButton().focus();
  leaveAndReturnToWindow();
  expect(closeButton()).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(earlier).toHaveFocus();
});

it('keeps counting as focused while the window is away, and dismisses eight seconds after focus really leaves', () => {
  vi.useFakeTimers();
  render(<Harness first={AUTO} />);
  act(() => closeButton().focus());
  act(() => leaveAndReturnToWindow());
  pass(EIGHT_SECONDS * 2);
  expect(screen.getByRole('status')).toBeInTheDocument();
  act(() => screen.getByRole('button', { name: '前にいたボタン' }).focus());
  pass(EIGHT_SECONDS - 1);
  expect(screen.getByRole('status')).toBeInTheDocument();
  pass(1);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('waits until both the pointer and focus have left', () => {
  vi.useFakeTimers();
  render(<Harness first={AUTO} />);
  fireEvent.pointerEnter(screen.getByRole('status'));
  act(() => closeButton().focus());
  // ポインターだけ外れる
  fireEvent.pointerLeave(screen.getByRole('status'));
  pass(EIGHT_SECONDS * 2);
  expect(screen.getByRole('status')).toBeInTheDocument();
  // ポインターが戻り、フォーカスだけ外れる
  fireEvent.pointerEnter(screen.getByRole('status'));
  act(() => screen.getByRole('button', { name: '前にいたボタン' }).focus());
  pass(EIGHT_SECONDS * 2);
  expect(screen.getByRole('status')).toBeInTheDocument();
  // 両方外れてから8秒
  fireEvent.pointerLeave(screen.getByRole('status'));
  pass(EIGHT_SECONDS - 1);
  expect(screen.getByRole('status')).toBeInTheDocument();
  pass(1);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('does not dismiss a notice that replaced another one while the pointer stays on it, and keeps one status element', () => {
  vi.useFakeTimers();
  render(<Harness first={AUTO} />);
  const element = screen.getByRole('status');
  fireEvent.pointerEnter(element);
  pass(5000);
  act(() => show({ id: 2, text: 'リンクをコピーしました', autoDismiss: true }));
  // 読み上げのため、同じ role="status" の要素の文だけが変わる
  expect(screen.getAllByRole('status')).toHaveLength(1);
  expect(screen.getByRole('status')).toBe(element);
  expect(element).toHaveTextContent('リンクをコピーしました');
  pass(EIGHT_SECONDS * 2);
  expect(screen.getByRole('status')).toBeInTheDocument();
  fireEvent.pointerLeave(element);
  pass(EIGHT_SECONDS);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});
