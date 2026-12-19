import { useState } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/app/App';
import {
  NoticeBar,
  NOTICE_AUTO_DISMISS_MS,
  type Notice,
} from '../src/components/ui/NoticeBar';
import { resetSubmitSheetMemory } from '../src/components/sheets/SubmitSheet';
import { loadSpots } from '../src/data/spotRepository';
import { spots } from './fixtures';

// 画面の知らせ（トースト）の消え方とフォーカス（2026-12-08）。
// 前半は部品（NoticeBar）だけ、後半は App につないだ動き。8秒は実際には待たない。

vi.mock('../src/data/spotRepository', () => ({ loadSpots: vi.fn() }));
type Viewport = {
  center: { lat: number; lon: number };
  north: number;
  south: number;
  east: number;
  west: number;
};
/** 地図を動かしたときの報告（「このエリアを検索」を出す）に使う、App が渡した関数 */
const mapMock = vi.hoisted(() => ({
  onViewportChange: null as ((viewport: Viewport) => void) | null,
}));
// 地図の代わりに、ピンと同じ名前のボタンだけを出す
vi.mock('../src/components/map/MapView', () => ({
  default: function MapStub({
    results,
    onSelect,
    onViewportChange,
  }: {
    results: { spot: { id: string; name: string } }[];
    onSelect: (id: string) => void;
    onViewportChange: (viewport: Viewport) => void;
  }) {
    mapMock.onViewportChange = onViewportChange;
    return (
      <>
        {results.map(({ spot }) => (
          <button key={spot.id} type="button" onClick={() => onSelect(spot.id)}>
            {spot.name}を選択
          </button>
        ))}
      </>
    );
  },
}));

const [spotA, spotB] = spots as [
  (typeof spots)[number],
  (typeof spots)[number],
];
const EIGHT_SECONDS = 8000;
const UNFILTERED = '絞り込みを外して表示しました';
const COPIED = 'リンクをコピーしました';
const COPY_FAILED =
  'リンクをコピーできませんでした。アドレスバーのURLを共有してください';
const NOT_FOUND = '共有されたスポットが見つかりませんでした';
const NOT_SHOWN =
  '共有されたスポットは、いまの検索条件に合わないため表示していません';
const DENIED =
  '位置情報が許可されていません。ブラウザの設定で許可すると、現在地から探せます。';

const closeButton = () => screen.getByRole('button', { name: '通知を閉じる' });
const notices = () =>
  screen
    .queryAllByRole('status')
    .filter((element) => element.hasAttribute('data-notice-bar'));

afterEach(() => {
  vi.useRealTimers();
});

describe('NoticeBar（部品）', () => {
  /** 部品に渡す知らせを、テストから入れ替えられるようにした入れ物 */
  let show: (notice: Notice | null) => void = () => undefined;
  function Harness({
    first,
    withFallback = true,
  }: {
    first: Notice | null;
    withFallback?: boolean;
  }) {
    const [notice, setNotice] = useState<Notice | null>(first);
    const [earlier, setEarlier] = useState(true);
    show = setNotice;
    return (
      <>
        {earlier && <button type="button">前にいたボタン</button>}
        <button type="button" onClick={() => setEarlier(false)}>
          前にいたボタンを消す
        </button>
        <button type="button">ほかのボタン</button>
        {withFallback && <button type="button">スポット一覧を開く</button>}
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
  const auto = (id = 1, text = UNFILTERED): Notice => ({
    id,
    text,
    autoDismiss: true,
  });
  const kept = (id = 1, text = COPY_FAILED): Notice => ({
    id,
    text,
    autoDismiss: false,
  });
  const pass = (ms: number): void => {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  };

  it('uses eight seconds', () => {
    expect(NOTICE_AUTO_DISMISS_MS).toBe(EIGHT_SECONDS);
  });

  it('draws nothing without a notice, and one status with the text and a close button with one', () => {
    render(<Harness first={null} />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: '通知を閉じる' }),
    ).not.toBeInTheDocument();

    act(() => show(kept()));
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(COPY_FAILED);
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(
      within(status).getByRole('button', { name: '通知を閉じる' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('removes a notice that dismisses itself after eight seconds, not earlier', () => {
    vi.useFakeTimers();
    render(<Harness first={auto()} />);
    pass(EIGHT_SECONDS - 1);
    expect(screen.getByRole('status')).toHaveTextContent(UNFILTERED);
    pass(1);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps a notice that does not dismiss itself until the close button is pressed', () => {
    vi.useFakeTimers();
    render(<Harness first={kept()} />);
    pass(EIGHT_SECONDS * 10);
    expect(screen.getByRole('status')).toHaveTextContent(COPY_FAILED);
    expect(vi.getTimerCount()).toBe(0);
    fireEvent.click(closeButton());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('does not remove the notice while the pointer is on it, and counts eight seconds again after it leaves', () => {
    vi.useFakeTimers();
    render(<Harness first={auto()} />);
    pass(5000);
    fireEvent.pointerEnter(screen.getByRole('status'));
    pass(EIGHT_SECONDS * 3);
    expect(screen.getByRole('status')).toBeInTheDocument();
    fireEvent.pointerLeave(screen.getByRole('status'));
    // 残り時間（3秒）ではなく、8秒を数え直す
    pass(EIGHT_SECONDS - 1);
    expect(screen.getByRole('status')).toBeInTheDocument();
    pass(1);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('does not remove the notice while the close button has focus, and counts eight seconds again after it loses focus', () => {
    vi.useFakeTimers();
    render(<Harness first={auto()} />);
    pass(5000);
    act(() => closeButton().focus());
    pass(EIGHT_SECONDS * 3);
    expect(closeButton()).toHaveFocus();
    act(() => screen.getByRole('button', { name: 'ほかのボタン' }).focus());
    pass(EIGHT_SECONDS - 1);
    expect(screen.getByRole('status')).toBeInTheDocument();
    pass(1);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    // 知らせの外にあるフォーカスは動かさない
    expect(screen.getByRole('button', { name: 'ほかのボタン' })).toHaveFocus();
  });

  it.each(['{Enter}', ' '])(
    'returns focus to the element focused before the notice when the close button is pressed with "%s"',
    async (key) => {
      render(<Harness first={kept()} />);
      const earlier = screen.getByRole('button', { name: '前にいたボタン' });
      earlier.focus();
      closeButton().focus();
      await userEvent.keyboard(key);
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(earlier).toHaveFocus();
    },
  );

  it('moves focus to the fallback when the element focused before the notice is gone', async () => {
    render(<Harness first={kept()} />);
    screen.getByRole('button', { name: '前にいたボタン' }).focus();
    closeButton().focus();
    // フォーカスを動かさずに、前にいたボタンを消す
    fireEvent.click(
      screen.getByRole('button', { name: '前にいたボタンを消す' }),
    );
    expect(closeButton()).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'スポット一覧を開く' }),
    ).toHaveFocus();
  });

  it('moves focus to the fallback when the close button is focused from nowhere and clicked', async () => {
    render(<Harness first={kept()} />);
    expect(document.body).toHaveFocus();
    await userEvent.click(closeButton());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'スポット一覧を開く' }),
    ).toHaveFocus();
  });

  it('does not let focus fall to the body when the notice is taken away while the close button has focus', () => {
    render(<Harness first={auto()} />);
    const earlier = screen.getByRole('button', { name: '前にいたボタン' });
    earlier.focus();
    closeButton().focus();
    act(() => show(null));
    expect(document.body).not.toHaveFocus();
    expect(earlier).toHaveFocus();
  });

  it('leaves focus alone when the notice goes away while focus is outside it', async () => {
    render(<Harness first={kept()} />);
    const other = screen.getByRole('button', { name: 'ほかのボタン' });
    // いったん知らせに入ってから、外へ出る
    closeButton().focus();
    other.focus();
    act(() => show(null));
    expect(other).toHaveFocus();

    // フォーカスがどこにも無いときも、動かさない
    act(() => show(kept(2)));
    other.blur();
    expect(document.body).toHaveFocus();
    act(() => show(null));
    expect(document.body).toHaveFocus();
  });

  it('stops the eight seconds of a notice that is replaced by one that stays', () => {
    vi.useFakeTimers();
    render(<Harness first={auto()} />);
    pass(3000);
    act(() => show(kept(2)));
    expect(vi.getTimerCount()).toBe(0);
    pass(EIGHT_SECONDS * 3);
    expect(screen.getByRole('status')).toHaveTextContent(COPY_FAILED);
  });

  it('counts eight seconds again when another notice, or the same text again, replaces it', () => {
    vi.useFakeTimers();
    render(<Harness first={auto(1)} />);
    pass(5000);
    // 同じ文をもう一度出す
    act(() => show(auto(2)));
    pass(EIGHT_SECONDS - 1);
    expect(screen.getByRole('status')).toHaveTextContent(UNFILTERED);
    // 残る知らせから、自動で消える知らせへ
    act(() => show(kept(3)));
    pass(EIGHT_SECONDS * 2);
    act(() => show(auto(4, COPIED)));
    pass(EIGHT_SECONDS - 1);
    expect(screen.getByRole('status')).toHaveTextContent(COPIED);
    pass(1);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('does not restart the eight seconds when the parent draws again', () => {
    vi.useFakeTimers();
    const { rerender } = render(<Harness first={auto()} />);
    pass(5000);
    rerender(<Harness first={auto()} />);
    pass(3000);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('stops the pending eight seconds when the page goes away', () => {
    vi.useFakeTimers();
    const { unmount } = render(<Harness first={auto()} />);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('forgets the pointer when the notice goes away, so the next notice dismisses itself', () => {
    vi.useFakeTimers();
    render(<Harness first={kept()} />);
    fireEvent.pointerEnter(screen.getByRole('status'));
    fireEvent.click(closeButton());
    act(() => show(auto(2)));
    pass(EIGHT_SECONDS);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('passes the height above a panel to CSS only when it is given', () => {
    const { rerender } = render(
      <NoticeBar
        notice={kept()}
        onDismiss={() => undefined}
        fallbackFocus={() => null}
        lift={null}
      />,
    );
    expect(
      screen.getByRole('status').style.getPropertyValue('--notice-lift'),
    ).toBe('');
    rerender(
      <NoticeBar
        notice={kept()}
        onDismiss={() => undefined}
        fallbackFocus={() => null}
        lift={374}
      />,
    );
    expect(
      screen.getByRole('status').style.getPropertyValue('--notice-lift'),
    ).toBe('374px');
  });
});

describe('App につないだ知らせ', () => {
  /** setTimeout を見張り、8秒のタイマーの中身を取り出す（8秒待たずに確かめるため） */
  function watchNoticeTimers() {
    const spy = vi.spyOn(window, 'setTimeout');
    const callbacks = (): (() => void)[] =>
      spy.mock.calls
        .filter(([, delay]) => delay === EIGHT_SECONDS)
        .map(([callback]) => callback as () => void);
    return {
      count: () => callbacks().length,
      /** いままでに掛かった8秒のタイマーを、すべて「8秒たった」ことにする */
      fireAll: () => act(() => callbacks().forEach((callback) => callback())),
    };
  }
  function visit(path: string): void {
    window.history.replaceState(null, '', path);
  }
  async function ready() {
    return screen.findByRole('button', { name: /スポット一覧を開く（\d+件）/ });
  }
  function placeHeading(name: string) {
    return screen.findByRole('heading', { name, level: 2 });
  }
  function quickChip(name: string): HTMLElement {
    return within(
      screen.getByRole('group', { name: 'ワンタップ絞り込み' }),
    ).getByRole('button', { name });
  }
  /** 「充電」を入れてから、充電の無いスポットBを名前で選ぶ（絞り込みを外した知らせが出る） */
  async function openUnfiltered(): Promise<void> {
    await userEvent.click(quickChip('充電'));
    await userEvent.type(screen.getByLabelText('スポット名・場所'), 'カフェ');
    await userEvent.click(
      await screen.findByRole('option', { name: new RegExp(spotB.name) }),
    );
    await placeHeading(spotB.name);
    expect(screen.getByRole('status')).toHaveTextContent(UNFILTERED);
  }
  function denyGeolocation(code = 1) {
    const handlers: { error: PositionErrorCallback | null } = { error: null };
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (
          _success: PositionCallback,
          error: PositionErrorCallback,
        ) => {
          handlers.error = error;
        },
      },
    });
    return {
      /** 位置情報の求めに「断られた」などの答えを返す */
      answer: () =>
        act(() => handlers.error?.({ code } as GeolocationPositionError)),
    };
  }

  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    resetSubmitSheetMemory();
    vi.mocked(loadSpots).mockReset();
    vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots });
  });

  it('removes "リンクをコピーしました" after eight seconds', async () => {
    vi.stubGlobal('navigator', {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    const timers = watchNoticeTimers();
    visit(`/?spot=${spotB.id}`);
    render(<App />);
    await placeHeading(spotB.name);
    await userEvent.click(screen.getByRole('button', { name: '共有' }));
    expect(await screen.findByRole('status')).toHaveTextContent(COPIED);
    expect(timers.count()).toBe(1);
    timers.fireAll();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    // 詳細はそのまま
    expect(
      screen.getByRole('heading', { name: spotB.name, level: 2 }),
    ).toBeInTheDocument();
  });

  it.each([
    [
      'the permission is denied',
      DENIED,
      () => ({
        getCurrentPosition: vi.fn((_success, error) => error({ code: 1 })),
      }),
    ],
    [
      'the position cannot be acquired',
      '現在地を取得できませんでした。もう一度試すか、地域を選んでください。',
      () => ({
        getCurrentPosition: vi.fn((_success, error) => error({ code: 2 })),
      }),
    ],
    [
      'the acquired position is out of range',
      '現在地を取得できませんでした。地域を選んで探せます。',
      () => ({
        getCurrentPosition: vi.fn((success: PositionCallback) =>
          success({
            coords: { latitude: 999, longitude: 999, accuracy: 10 },
            timestamp: 0,
          } as unknown as GeolocationPosition),
        ),
      }),
    ],
  ])(
    'removes the location notice after eight seconds when %s, and then shows the bubble',
    async (_label, text, geolocation) => {
      vi.stubGlobal('navigator', { geolocation: geolocation() });
      const timers = watchNoticeTimers();
      render(<App />);
      await ready();
      // 知らせが出ている間は、同じ文の吹き出しを描かない
      expect(notices()).toHaveLength(1);
      expect(notices()[0]).toHaveTextContent(text);
      expect(screen.getAllByText(text)).toHaveLength(1);
      expect(timers.count()).toBe(1);

      timers.fireAll();
      expect(notices()).toHaveLength(0);
      // 文は現在地ボタンの吹き出しに残る
      expect(screen.getAllByText(text)).toHaveLength(1);
      expect(screen.getByText(text)).toHaveAttribute('role', 'status');
    },
  );

  it('removes the notice of an environment without geolocation after eight seconds', async () => {
    vi.stubGlobal('navigator', {});
    const timers = watchNoticeTimers();
    render(<App />);
    await ready();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await userEvent.click(
      document.querySelector<HTMLElement>('[data-locate-button]')!,
    );
    const text = 'この環境は位置情報に対応していません。地域を選んで探せます。';
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toHaveTextContent(text);
    expect(timers.count()).toBe(1);
    timers.fireAll();
    expect(notices()).toHaveLength(0);
  });

  it('keeps "共有されたスポットが見つかりませんでした" until the close button is pressed', async () => {
    const timers = watchNoticeTimers();
    visit('/?spot=does-not-exist');
    render(<App />);
    await ready();
    expect(await screen.findByRole('status')).toHaveTextContent(NOT_FOUND);
    expect(timers.count()).toBe(0);
    await userEvent.click(closeButton());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps the notice of a shared spot hidden by the filters until the close button is pressed', async () => {
    const timers = watchNoticeTimers();
    vi.mocked(loadSpots)
      .mockReset()
      .mockRejectedValueOnce(new Error())
      .mockResolvedValue({ schemaVersion: 1, spots });
    // スポットBは有料。読み込みに失敗している間に「無料」を入れてから、読み直す
    visit(`/?spot=${spotB.id}`);
    render(<App />);
    await screen.findByRole('alert');
    await userEvent.click(quickChip('無料'));
    await userEvent.click(screen.getByRole('button', { name: '再試行' }));
    await waitFor(() => expect(notices()).toHaveLength(1));
    expect(notices()[0]).toHaveTextContent(NOT_SHOWN);
    expect(timers.count()).toBe(0);
    await userEvent.click(closeButton());
    expect(notices()).toHaveLength(0);
  });

  it('keeps the notice of a failed save until the close button is pressed', async () => {
    // 端末内の保存の上限（200件）まで入れておく
    window.localStorage.setItem(
      'lespot.favorites.v1',
      JSON.stringify(Array.from({ length: 200 }, (_, n) => `filler-${n}`)),
    );
    const timers = watchNoticeTimers();
    visit(`/?spot=${spotA.id}`);
    render(<App />);
    await placeHeading(spotA.name);
    await userEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      '保存できる件数の上限に達しています',
    );
    expect(timers.count()).toBe(0);
    await userEvent.click(closeButton());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps "リンクをコピーできませんでした…" until the close button is pressed', async () => {
    vi.stubGlobal('navigator', {});
    const timers = watchNoticeTimers();
    visit(`/?spot=${spotB.id}`);
    render(<App />);
    await placeHeading(spotB.name);
    await userEvent.click(screen.getByRole('button', { name: '共有' }));
    expect(await screen.findByRole('status')).toHaveTextContent(COPY_FAILED);
    expect(timers.count()).toBe(0);
    await userEvent.click(closeButton());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps "目印を出しました…" until the close button is pressed', async () => {
    const pending = {
      id: 'sub-1',
      name: '架空テスト用の投稿ベンチ',
      category: 'rest',
      lat: 35.18,
      lon: 136.92,
      cost: 'unknown',
      note: 'テスト用の目印',
      authorName: 'のだ',
      publishedBy: null,
      status: 'pending',
      createdAt: '2026-12-05T03:00:00.000Z',
      mine: false,
      myVote: null,
      confirms: 0,
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const { pathname } = new URL(input, 'https://lespot.example');
        if (pathname === '/api/auth-providers')
          return Response.json({ google: true, line: true });
        if (pathname === '/api/auth/get-session')
          return Response.json({ user: { name: 'ざき' } });
        if (pathname === '/api/submissions')
          return Response.json({ submissions: [] });
        if (pathname === '/api/submissions/pending')
          return Response.json({ submissions: [pending] });
        return new Response('not found', { status: 404 });
      }),
    );
    const timers = watchNoticeTimers();
    render(<App />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: '投稿' }));
    const sheet = screen.getByRole('dialog', { name: 'スポットを投稿' });
    await userEvent.click(
      await within(sheet).findByRole('button', { name: '確認待ち' }),
    );
    await userEvent.click(
      await within(sheet).findByRole('button', {
        name: `地図で見る（${pending.name}）`,
      }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(
      '目印を出しました。投稿するときは、地図を動かしてから「投稿」を開いてください',
    );
    expect(timers.count()).toBe(0);
    await userEvent.click(closeButton());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('does not replace an app notice with a location notice that arrives later', async () => {
    const geo = denyGeolocation();
    const timers = watchNoticeTimers();
    visit('/?spot=does-not-exist');
    render(<App />);
    await ready();
    expect(await screen.findByRole('status')).toHaveTextContent(NOT_FOUND);

    geo.answer();
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toHaveTextContent(NOT_FOUND);
    // 現在地の知らせの8秒は掛からない（出ている知らせは、× まで残る）
    expect(timers.count()).toBe(0);
    expect(screen.queryByText(DENIED)).not.toBeInTheDocument();

    // 閉じると、現在地の文は吹き出しに出る（知らせとしては出し直さない）
    await userEvent.click(closeButton());
    expect(notices()).toHaveLength(0);
    expect(screen.getByText(DENIED)).toHaveAttribute('role', 'status');
  });

  it('replaces a location notice with an app notice', async () => {
    const geo = denyGeolocation();
    render(<App />);
    await ready();
    geo.answer();
    expect(notices()[0]).toHaveTextContent(DENIED);
    await userEvent.click(
      screen.getByRole('button', { name: `${spotB.name}を選択` }),
    );
    await userEvent.click(screen.getByRole('button', { name: '共有' }));
    await waitFor(() => expect(notices()[0]).toHaveTextContent(COPY_FAILED));
    expect(notices()).toHaveLength(1);
  });

  /** 位置情報の答えを、テストから1回ずつ返せるようにする */
  function controlGeolocation() {
    const pending: {
      success: PositionCallback;
      error: PositionErrorCallback;
    }[] = [];
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (
          success: PositionCallback,
          error: PositionErrorCallback,
        ) => {
          pending.push({ success, error });
        },
        watchPosition: () => 1,
        clearWatch: () => undefined,
      },
    });
    return {
      fail: () =>
        act(() =>
          pending.shift()?.error({ code: 1 } as GeolocationPositionError),
        ),
      succeed: () =>
        act(() =>
          pending.shift()?.success({
            coords: { latitude: 35.17, longitude: 136.9, accuracy: 20 },
            timestamp: 0,
          } as GeolocationPosition),
        ),
    };
  }
  const LOCATED = '現在地を中心に表示しました。';

  it('removes the failure notice when a retry succeeds, so the success bubble shows', async () => {
    const geo = controlGeolocation();
    render(<App />);
    await ready();
    geo.fail();
    expect(notices()[0]).toHaveTextContent(DENIED);

    await userEvent.click(
      document.querySelector<HTMLElement>('[data-locate-button]')!,
    );
    // 取得中は、失敗の知らせはまだ出ている
    expect(notices()[0]).toHaveTextContent(DENIED);
    geo.succeed();
    expect(notices()).toHaveLength(0);
    expect(screen.queryByText(DENIED)).not.toBeInTheDocument();
    expect(screen.getByText(LOCATED)).toHaveAttribute('role', 'status');
  });

  it('keeps an app notice when locating succeeds', async () => {
    const geo = controlGeolocation();
    visit('/?spot=does-not-exist');
    render(<App />);
    await ready();
    expect(await screen.findByRole('status')).toHaveTextContent(NOT_FOUND);
    geo.succeed();
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toHaveTextContent(NOT_FOUND);
  });

  it('removes the location notice when the visitor chooses an area, but not another notice', async () => {
    const geo = denyGeolocation();
    render(<App />);
    await ready();
    geo.answer();
    expect(notices()[0]).toHaveTextContent(DENIED);
    await userEvent.click(
      screen.getByRole('button', { name: /^検索条件を開く/ }),
    );
    await userEvent.selectOptions(
      screen.getByLabelText('検索する地域'),
      'yaba',
    );
    expect(notices()).toHaveLength(0);
    expect(screen.queryByText(DENIED)).not.toBeInTheDocument();
  });

  it('keeps another notice when the visitor chooses an area', async () => {
    visit('/?spot=does-not-exist');
    render(<App />);
    await ready();
    expect(await screen.findByRole('status')).toHaveTextContent(NOT_FOUND);
    await userEvent.click(
      screen.getByRole('button', { name: /^検索条件を開く/ }),
    );
    await userEvent.selectOptions(
      screen.getByLabelText('検索する地域'),
      'yaba',
    );
    expect(notices()[0]).toHaveTextContent(NOT_FOUND);
  });

  it('removes the unfiltered notice when the visitor presses "絞り込みをリセット"', async () => {
    render(<App />);
    await ready();
    await openUnfiltered();
    await userEvent.click(
      screen.getByRole('button', { name: /スポット一覧を開く/ }),
    );
    expect(screen.getByRole('status')).toHaveTextContent(UNFILTERED);
    await userEvent.click(
      screen.getByRole('button', { name: '絞り込みをリセット' }),
    );
    expect(screen.queryByText(UNFILTERED)).not.toBeInTheDocument();
    expect(notices()).toHaveLength(0);
  });

  it('removes the unfiltered notice when the visitor presses "条件をクリア"', async () => {
    render(<App />);
    await ready();
    await openUnfiltered();
    // スポットの無い範囲へ地図を動かして「このエリアを検索」を押すと、0件の一覧に「条件をクリア」が出る
    act(() =>
      mapMock.onViewportChange?.({
        center: { lat: 35.5, lon: 137.5 },
        north: 35.51,
        south: 35.49,
        east: 137.51,
        west: 137.49,
      }),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'このエリアを検索' }),
    );
    expect(notices()[0]).toHaveTextContent(UNFILTERED);
    await userEvent.click(screen.getByRole('button', { name: '条件をクリア' }));
    expect(screen.queryByText(UNFILTERED)).not.toBeInTheDocument();
    expect(notices()).toHaveLength(0);
  });

  it('does not remove a notice that replaced the unfiltered notice when a filter changes', async () => {
    vi.stubGlobal('navigator', {});
    render(<App />);
    await ready();
    await openUnfiltered();
    await userEvent.click(screen.getByRole('button', { name: '共有' }));
    expect(await screen.findByText(COPY_FAILED)).toBeInTheDocument();
    await userEvent.click(quickChip('無料'));
    expect(screen.getByRole('status')).toHaveTextContent(COPY_FAILED);
  });

  it('keeps the replacing notice after the eight seconds of the unfiltered notice', async () => {
    vi.stubGlobal('navigator', {});
    const timers = watchNoticeTimers();
    render(<App />);
    await ready();
    await openUnfiltered();
    expect(timers.count()).toBe(1);
    await userEvent.click(screen.getByRole('button', { name: '共有' }));
    expect(await screen.findByText(COPY_FAILED)).toBeInTheDocument();
    timers.fireAll();
    expect(screen.getByRole('status')).toHaveTextContent(COPY_FAILED);
    expect(timers.count()).toBe(1);
  });

  it('does not let focus fall to the body when a filter change removes the notice under the focused close button', async () => {
    render(<App />);
    const listButton = await ready();
    await openUnfiltered();
    closeButton().focus();
    expect(closeButton()).toHaveFocus();
    // フォーカスを動かさずに絞り込みを変える
    fireEvent.click(quickChip('無料'));
    expect(screen.queryByText(UNFILTERED)).not.toBeInTheDocument();
    expect(document.body).not.toHaveFocus();
    expect(document.activeElement).not.toBeNull();
    expect(listButton.isConnected).toBe(true);
  });

  it('returns focus to the list button when the close button is pressed with the keyboard and nothing was focused before', async () => {
    visit('/?spot=does-not-exist');
    render(<App />);
    await ready();
    await screen.findByRole('status');
    (document.activeElement as HTMLElement | null)?.blur();
    closeButton().focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /スポット一覧を開く/ }),
    ).toHaveFocus();
  });

  it('leaves focus where it is when the notice dismisses itself', async () => {
    const timers = watchNoticeTimers();
    render(<App />);
    await ready();
    await openUnfiltered();
    const share = screen.getByRole('button', { name: '共有' });
    share.focus();
    timers.fireAll();
    expect(screen.queryByText(UNFILTERED)).not.toBeInTheDocument();
    expect(share).toHaveFocus();
  });

  it('draws the notice between the top-right column and the bottom dock', async () => {
    visit('/?spot=does-not-exist');
    render(<App />);
    const listButton = await ready();
    const status = await screen.findByRole('status');
    const post = screen.getByRole('button', { name: '投稿' });
    expect(
      listButton.compareDocumentPosition(status) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      status.compareDocumentPosition(post) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // モーダルのシートが inert にしないよう、main の直下に role="status" の要素を置く
    expect(status.parentElement?.tagName).toBe('MAIN');
  });
});
