import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import App from '../src/app/App';
import Admin from '../src/admin/Admin';
import { loadSpots } from '../src/data/spotRepository';
import { spots } from './fixtures';

vi.mock('../src/data/spotRepository', () => ({ loadSpots: vi.fn() }));
vi.mock('../src/components/map/MapView', () => ({ default: () => null }));

const FAVORITES_KEY = 'lespot.favorites.v1';
const HINT_KEY = 'lespot.signedInHint';

interface Review {
  id: string;
  authorName: string;
  body: string;
  createdAt: string;
}

/** Worker の API を真似る。signedIn を切り替えてログイン状態を変える */
function stubApi(initial: { signedIn?: boolean } = {}) {
  const state = {
    signedIn: initial.signedIn ?? false,
    favorites: [] as string[],
    reviews: [] as Review[],
    own: [] as { id: string; spotId: string; hidden: boolean }[],
    reported: [] as string[],
    calls: [] as string[],
    /** 設定すると、お気に入りの読み込みをこの Promise が終わるまで待たせる */
    favoritesGate: null as Promise<void> | null,
  };
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const url = new URL(input, 'https://lespot.example');
    const body = init?.body
      ? (JSON.parse(String(init.body)) as Record<string, unknown>)
      : {};
    // 公開済みの利用者の投稿は、ログインと関係なく起動時に1回だけ読む（calls には数えない）
    if (url.pathname === '/api/submissions' && method === 'GET')
      return Response.json({ submissions: [] });
    state.calls.push(`${method} ${url.pathname}`);
    const needLogin = () =>
      Response.json({ error: 'ログインが必要です' }, { status: 401 });
    if (url.pathname === '/api/auth-providers')
      return Response.json({ google: true, line: true });
    if (url.pathname === '/api/auth/get-session')
      return Response.json(state.signedIn ? { user: { name: 'ざき' } } : null);
    if (url.pathname === '/api/favorites') {
      if (!state.signedIn) return needLogin();
      if (method === 'GET' && state.favoritesGate) await state.favoritesGate;
      if (method === 'PUT') {
        const add = (body.add as string[] | undefined) ?? [];
        const remove = (body.remove as string[] | undefined) ?? [];
        state.favorites = [
          ...state.favorites.filter((id) => !remove.includes(id)),
          ...add.filter((id) => !state.favorites.includes(id)),
        ];
      }
      return Response.json({ spotIds: state.favorites });
    }
    if (url.pathname === '/api/reviews' && method === 'GET')
      return Response.json({ reviews: state.reviews });
    if (url.pathname === '/api/reviews' && method === 'POST') {
      if (!state.signedIn) return needLogin();
      const review = {
        id: `r${state.reviews.length + 1}`,
        authorName: 'ざき',
        body: String(body.body),
        createdAt: '2026-12-05T03:00:00.000Z',
      };
      state.reviews = [review, ...state.reviews];
      state.own.push({
        id: review.id,
        spotId: String(body.spotId),
        hidden: false,
      });
      return Response.json({ review }, { status: 201 });
    }
    if (url.pathname === '/api/reviews/mine')
      return state.signedIn
        ? Response.json({ reviews: state.own })
        : needLogin();
    const reviewPath = /^\/api\/reviews\/([^/]+)(\/report)?$/.exec(
      url.pathname,
    );
    if (reviewPath) {
      if (!state.signedIn) return needLogin();
      if (reviewPath[2]) state.reported.push(reviewPath[1]!);
      else {
        state.reviews = state.reviews.filter((r) => r.id !== reviewPath[1]);
        state.own = state.own.filter((r) => r.id !== reviewPath[1]);
      }
      return Response.json({ ok: true });
    }
    if (url.pathname === '/api/account' && method === 'DELETE') {
      state.signedIn = false;
      state.favorites = [];
      return Response.json({ ok: true });
    }
    return new Response('not found', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return state;
}

async function openFirstSpot() {
  await userEvent.click(
    await screen.findByRole('button', { name: /スポット一覧を開く/ }),
  );
  await userEvent.click(screen.getByRole('button', { name: spots[0]!.name }));
}

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots });
});

it('saves places on the device without login and never calls the account API', async () => {
  const api = stubApi();
  render(<App />);
  await openFirstSpot();

  const save = screen.getByRole('button', { name: '保存' });
  expect(save).toHaveAttribute('aria-pressed', 'false');
  await userEvent.click(save);
  expect(screen.getByRole('button', { name: '保存済み' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(JSON.parse(window.localStorage.getItem(FAVORITES_KEY)!)).toEqual([
    spots[0]!.id,
  ]);
  // ログインしていない閲覧では、ログイン・お気に入りのAPIを呼ばない（D1を読まない）
  expect(api.calls).toEqual([]);

  await userEvent.click(
    screen.getByRole('button', { name: /^保存済みの場所/ }),
  );
  const sheet = screen.getByRole('dialog', { name: '保存済みの場所' });
  expect(
    within(sheet).getByText(/この端末に保存しています/),
  ).toBeInTheDocument();
  expect(within(sheet).getByText(spots[0]!.name)).toBeInTheDocument();
  await userEvent.click(
    within(sheet).getByRole('button', {
      name: `${spots[0]!.name}の保存をやめる`,
    }),
  );
  expect(
    within(sheet).getByText(/まだ保存した場所はありません/),
  ).toBeInTheDocument();
  expect(window.localStorage.getItem(FAVORITES_KEY)).toBeNull();
});

it('carries device favorites over to the account after login', async () => {
  window.localStorage.setItem(FAVORITES_KEY, JSON.stringify([spots[0]!.id]));
  window.localStorage.setItem(HINT_KEY, '1');
  const api = stubApi({ signedIn: true });
  api.favorites = [spots[1]!.id];
  render(<App />);

  await waitFor(() =>
    expect(api.favorites).toEqual([spots[1]!.id, spots[0]!.id]),
  );
  await waitFor(() =>
    expect(window.localStorage.getItem(FAVORITES_KEY)).toBeNull(),
  );
  await userEvent.click(
    await screen.findByRole('button', { name: /^保存済みの場所/ }),
  );
  const sheet = screen.getByRole('dialog', { name: '保存済みの場所' });
  expect(
    within(sheet).getByText(/アカウントに保存しています/),
  ).toBeInTheDocument();
  expect(within(sheet).getByText(spots[0]!.name)).toBeInTheDocument();
  expect(within(sheet).getByText(spots[1]!.name)).toBeInTheDocument();

  // ログイン中の保存解除はアカウント側に反映する
  await userEvent.click(
    within(sheet).getByRole('button', {
      name: `${spots[1]!.name}の保存をやめる`,
    }),
  );
  await waitFor(() => expect(api.favorites).toEqual([spots[0]!.id]));
});

it('keeps account favorites and does not reload them when the account sheet opens', async () => {
  window.localStorage.setItem(HINT_KEY, '1');
  const api = stubApi({ signedIn: true });
  api.favorites = [spots[0]!.id];
  render(<App />);
  await waitFor(() => expect(api.calls).toContain('GET /api/favorites'));
  await openFirstSpot();
  await screen.findByRole('button', { name: '保存済み' });

  await userEvent.click(screen.getByRole('button', { name: 'アカウント' }));
  await screen.findByRole('dialog', { name: /アカウント/ });
  await waitFor(() =>
    expect(
      api.calls.filter((call) => call === 'GET /api/auth/get-session'),
    ).toHaveLength(2),
  );
  // ログイン中にアカウント画面を開いても、保存の表示は変わらず、D1を読み直さない
  expect(screen.getByRole('button', { name: '保存済み' })).toBeInTheDocument();
  expect(
    api.calls.filter((call) => call === 'GET /api/favorites'),
  ).toHaveLength(1);
});

it('sends a save pressed while the account list is loading to the account', async () => {
  window.localStorage.setItem(HINT_KEY, '1');
  const api = stubApi({ signedIn: true });
  let release = () => {};
  api.favoritesGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  render(<App />);
  await openFirstSpot();
  await waitFor(() => expect(api.calls).toContain('GET /api/favorites'));
  await userEvent.click(screen.getByRole('button', { name: '保存' }));
  // 読み込みが終わるまでは、端末内にもアカウントにも書かない
  expect(window.localStorage.getItem(FAVORITES_KEY)).toBeNull();
  expect(api.favorites).toEqual([]);

  release();
  await waitFor(() => expect(api.favorites).toEqual([spots[0]!.id]));
  expect(
    await screen.findByRole('button', { name: '保存済み' }),
  ).toBeInTheDocument();
  expect(window.localStorage.getItem(FAVORITES_KEY)).toBeNull();
});

it('carries over only what fits in the account and keeps the rest on the device', async () => {
  const local = Array.from({ length: 20 }, (_, i) => `local-${i}`);
  window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(local));
  window.localStorage.setItem(HINT_KEY, '1');
  const api = stubApi({ signedIn: true });
  api.favorites = Array.from({ length: 190 }, (_, i) => `server-${i}`);
  render(<App />);

  await waitFor(() => expect(api.favorites).toHaveLength(200));
  expect(api.favorites.slice(190)).toEqual(local.slice(0, 10));
  await waitFor(() =>
    expect(JSON.parse(window.localStorage.getItem(FAVORITES_KEY)!)).toEqual(
      local.slice(10),
    ),
  );
});

it('forgets the sign-in hint when the session has ended', async () => {
  window.localStorage.setItem(HINT_KEY, '1');
  stubApi({ signedIn: false });
  render(<App />);
  await waitFor(() => expect(window.localStorage.getItem(HINT_KEY)).toBeNull());
});

it('lets anyone read reviews and asks for login to write', async () => {
  const api = stubApi();
  api.reviews = [
    {
      id: 'r0',
      authorName: 'のだ',
      body: '屋根があって雨の日も座れた',
      createdAt: '2026-12-01T03:00:00.000Z',
    },
  ];
  render(<App />);
  await openFirstSpot();
  await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));
  // 押すまでは口コミを取得しない
  expect(api.calls).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: '口コミを見る' }));
  expect(
    await screen.findByText('屋根があって雨の日も座れた'),
  ).toBeInTheDocument();
  expect(screen.getByText(/のだ・2026年12月1日/)).toBeInTheDocument();
  expect(api.calls).toEqual(['GET /api/reviews']);
  expect(
    screen.queryByRole('textbox', { name: '口コミを書く' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /通報/ }),
  ).not.toBeInTheDocument();

  await userEvent.click(
    screen.getByRole('button', { name: 'ログインして書く' }),
  );
  expect(
    await screen.findByRole('button', { name: 'Googleでログイン' }),
  ).toBeInTheDocument();
});

it('lets a signed-in user post, report and delete reviews', async () => {
  window.localStorage.setItem(HINT_KEY, '1');
  const api = stubApi({ signedIn: true });
  api.reviews = [
    {
      id: 'r0',
      authorName: 'のだ',
      body: '背もたれがある',
      createdAt: '2026-12-01T03:00:00.000Z',
    },
  ];
  render(<App />);
  await openFirstSpot();
  await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));
  await userEvent.click(screen.getByRole('button', { name: '口コミを見る' }));

  const box = await screen.findByRole('textbox', { name: '口コミを書く' });
  expect(screen.getByRole('button', { name: '投稿する' })).toBeDisabled();
  await userEvent.type(box, '日陰で涼しい');
  await userEvent.click(screen.getByRole('button', { name: '投稿する' }));
  expect(await screen.findByText('日陰で涼しい')).toBeInTheDocument();
  // 1スポット1件なので、投稿後は入力欄を出さない
  expect(
    screen.queryByRole('textbox', { name: '口コミを書く' }),
  ).not.toBeInTheDocument();

  await userEvent.click(
    screen.getByRole('button', { name: 'のださんの口コミを通報' }),
  );
  expect(await screen.findByText('通報しました')).toBeInTheDocument();
  expect(api.reported).toEqual(['r0']);

  await userEvent.click(
    screen.getByRole('button', { name: '自分の口コミを消す' }),
  );
  await waitFor(() =>
    expect(screen.queryByText('日陰で涼しい')).not.toBeInTheDocument(),
  );
  expect(
    screen.getByRole('textbox', { name: '口コミを書く' }),
  ).toBeInTheDocument();
});

it('keeps the spot details open on Escape in the review box', async () => {
  window.localStorage.setItem(HINT_KEY, '1');
  stubApi({ signedIn: true });
  render(<App />);
  await openFirstSpot();
  await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));
  await userEvent.click(screen.getByRole('button', { name: '口コミを見る' }));
  const box = await screen.findByRole('textbox', { name: '口コミを書く' });
  await userEvent.type(box, '書きかけ');
  // 入力欄の Escape では閉じない（書きかけを消さない）
  await userEvent.keyboard('{Escape}');
  expect(
    screen.getByRole('region', { name: spots[0]!.name }),
  ).toBeInTheDocument();
  expect(box).toHaveValue('書きかけ');
  expect(box).toHaveFocus();
});

it('shows the public name before posting and lets the author delete a hidden review', async () => {
  window.localStorage.setItem(HINT_KEY, '1');
  const api = stubApi({ signedIn: true });
  api.own = [{ id: 'h1', spotId: spots[0]!.id, hidden: true }];
  render(<App />);
  await openFirstSpot();
  await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));
  await userEvent.click(screen.getByRole('button', { name: '口コミを見る' }));

  // 通報で非公開になった自分の口コミは、一覧に無くても消せる。二重に投稿させない
  expect(await screen.findByText(/非公開になっています/)).toBeInTheDocument();
  expect(
    screen.queryByRole('textbox', { name: '口コミを書く' }),
  ).not.toBeInTheDocument();
  await userEvent.click(
    screen.getByRole('button', { name: '自分の口コミを消す' }),
  );
  await screen.findByRole('textbox', { name: '口コミを書く' });
  expect(api.own).toEqual([]);
  expect(
    screen.getByText('アカウントの表示名「ざき」で公開されます。'),
  ).toBeInTheDocument();
});

it('shows reviews as not ready where the API does not exist', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('not found', { status: 404 })),
  );
  render(<App />);
  await openFirstSpot();
  await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));
  await userEvent.click(screen.getByRole('button', { name: '口コミを見る' }));
  expect(await screen.findByText('口コミは準備中です。')).toBeInTheDocument();
});

it('deletes the account only after a confirmation step', async () => {
  window.localStorage.setItem(HINT_KEY, '1');
  const api = stubApi({ signedIn: true });
  api.favorites = [spots[0]!.id];
  render(<App />);
  await userEvent.click(
    await screen.findByRole('button', { name: 'アカウント' }),
  );
  expect(screen.getByRole('link', { name: '利用規約' })).toHaveAttribute(
    'href',
    '/terms.html',
  );
  expect(
    screen.getByRole('link', { name: 'プライバシーポリシー' }),
  ).toHaveAttribute('href', '/privacy.html');

  await userEvent.click(
    await screen.findByRole('button', { name: 'アカウントを削除する' }),
  );
  expect(screen.getByText(/元に戻すことはできません/)).toBeInTheDocument();
  expect(api.calls).not.toContain('DELETE /api/account');
  await userEvent.click(screen.getByRole('button', { name: 'やめる' }));
  expect(api.signedIn).toBe(true);

  await userEvent.click(
    screen.getByRole('button', { name: 'アカウントを削除する' }),
  );
  await userEvent.click(screen.getByRole('button', { name: '削除する' }));
  expect(
    await screen.findByRole('button', { name: 'Googleでログイン' }),
  ).toBeInTheDocument();
  expect(api.calls).toContain('DELETE /api/account');
  await waitFor(() => expect(window.localStorage.getItem(HINT_KEY)).toBeNull());
});

it('moves the focus through the account deletion question and back', async () => {
  window.localStorage.setItem(HINT_KEY, '1');
  const api = stubApi({ signedIn: true });
  render(<App />);
  const opener = await screen.findByRole('button', { name: 'アカウント' });
  await userEvent.click(opener);
  const sheet = screen.getByRole('dialog', { name: 'アカウント' });
  expect(
    within(sheet).getByRole('heading', { name: 'アカウント' }),
  ).toHaveFocus();

  // 確認を開くと「やめる」へ、「やめる」で「アカウントを削除する」へ戻る
  await userEvent.click(
    await within(sheet).findByRole('button', { name: 'アカウントを削除する' }),
  );
  const cancel = within(sheet).getByRole('button', { name: 'やめる' });
  expect(cancel).toHaveFocus();
  expect(cancel).toHaveAccessibleDescription(/元に戻すことはできません/);
  await userEvent.click(cancel);
  expect(
    within(sheet).getByRole('button', { name: 'アカウントを削除する' }),
  ).toHaveFocus();

  // Escape も同じ。1回目は確認だけを閉じ、2回目でシートを閉じて「アカウント」へ戻る
  await userEvent.click(
    within(sheet).getByRole('button', { name: 'アカウントを削除する' }),
  );
  await userEvent.keyboard('{Escape}');
  expect(screen.getByRole('dialog', { name: 'アカウント' })).toBe(sheet);
  expect(
    within(sheet).getByRole('button', { name: 'アカウントを削除する' }),
  ).toHaveFocus();
  await userEvent.keyboard('{Escape}');
  expect(
    screen.queryByRole('dialog', { name: 'アカウント' }),
  ).not.toBeInTheDocument();
  expect(opener).toHaveFocus();
  expect(api.calls).not.toContain('DELETE /api/account');
});

it('moves the focus to the next row after removing a saved place', async () => {
  stubApi();
  window.localStorage.setItem(
    FAVORITES_KEY,
    JSON.stringify([spots[0]!.id, spots[1]!.id, spots[2]!.id]),
  );
  render(<App />);
  await screen.findByRole('button', { name: /スポット一覧を開く/ });
  await userEvent.click(
    screen.getByRole('button', { name: /^保存済みの場所/ }),
  );
  const sheet = screen.getByRole('dialog', { name: '保存済みの場所' });
  const removeOf = (index: number) =>
    within(sheet).getByRole('button', {
      name: `${spots[index]!.name}の保存をやめる`,
    });
  // 真ん中の行を消すと、次の行の「保存をやめる」へ
  await userEvent.click(removeOf(1));
  expect(removeOf(2)).toHaveFocus();
  // 最後の行を消すと、前の行へ
  await userEvent.click(removeOf(2));
  expect(removeOf(0)).toHaveFocus();
  // 最後の1件を消すと、シートの見出しへ
  await userEvent.click(removeOf(0));
  expect(
    within(sheet).getByRole('heading', { name: '保存済みの場所' }),
  ).toHaveFocus();
  expect(within(sheet).getByText(/まだ保存した場所はありません/)).toBeVisible();
});

it('moves the focus to the spot details chosen from the saved places', async () => {
  stubApi();
  window.localStorage.setItem(FAVORITES_KEY, JSON.stringify([spots[0]!.id]));
  render(<App />);
  const listButton = await screen.findByRole('button', {
    name: /スポット一覧を開く/,
  });
  await userEvent.click(
    screen.getByRole('button', { name: /^保存済みの場所/ }),
  );
  await userEvent.click(
    within(screen.getByRole('dialog', { name: '保存済みの場所' })).getByRole(
      'button',
      { name: new RegExp(`^${spots[0]!.name}(?!の保存をやめる)`) },
    ),
  );
  // シートが閉じても body に落とさず、開いたスポット詳細の見出しへ
  expect(
    screen.getByRole('heading', { name: spots[0]!.name, level: 2 }),
  ).toHaveFocus();
  expect(document.querySelector('[inert]')).toBeNull();
  // 詳細を閉じると、代わりの戻り先（一覧ボタン）へ
  await userEvent.keyboard('{Escape}');
  expect(listButton).toHaveFocus();
});

it('closes the saved places with Escape and returns to the dock button', async () => {
  stubApi();
  render(<App />);
  await screen.findByRole('button', { name: /スポット一覧を開く/ });
  const opener = screen.getByRole('button', { name: /^保存済みの場所/ });
  await userEvent.click(opener);
  const sheet = screen.getByRole('dialog', { name: '保存済みの場所' });
  expect(
    within(sheet).getByRole('heading', { name: '保存済みの場所' }),
  ).toHaveFocus();
  // シートの外（地図・検索・下のボタン）は操作できない
  expect(opener.closest('[inert]')).not.toBeNull();
  expect(sheet.closest('[inert]')).toBeNull();
  await userEvent.keyboard('{Escape}');
  expect(
    screen.queryByRole('dialog', { name: '保存済みの場所' }),
  ).not.toBeInTheDocument();
  expect(document.querySelector('[inert]')).toBeNull();
  expect(opener).toHaveFocus();
});

it('lets the operator hide, restore and delete reported reviews', async () => {
  let reviews = [
    {
      id: 'r1',
      spotId: spots[0]!.id,
      authorName: 'だれか',
      body: '宣伝です',
      status: 'visible',
      createdAt: '2026-12-05T03:00:00.000Z',
      reports: 2,
    },
  ];
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${url}`);
      if (url === '/api/admin/spots')
        return Response.json({
          revision: 1,
          data: { schemaVersion: 1, spots },
        });
      if (url === '/api/admin/reviews') return Response.json({ reviews });
      if (url === '/api/admin/reviews/r1' && method === 'PUT') {
        const { status } = JSON.parse(String(init?.body)) as { status: string };
        reviews = reviews.map((r) => ({ ...r, status }));
        return Response.json({ ok: true });
      }
      if (url === '/api/admin/reviews/r1' && method === 'DELETE') {
        reviews = [];
        return Response.json({ ok: true });
      }
      return new Response('not found', { status: 404 });
    }),
  );
  render(<Admin />);
  await userEvent.type(screen.getByLabelText('管理キー'), 'key');
  await userEvent.click(screen.getByRole('button', { name: 'ログイン' }));
  const panel = (
    await screen.findByRole('heading', { name: '口コミの確認' })
  ).closest('section')!;
  // 押すまでは口コミを取得しない
  expect(calls).toEqual(['GET /api/admin/spots']);
  await userEvent.click(
    within(panel).getByRole('button', { name: '読み込む' }),
  );
  expect(await within(panel).findByText('宣伝です')).toBeInTheDocument();
  expect(
    within(panel).getByText(
      new RegExp(`${spots[0]!.name}・公開中・通報\\s*2件`),
    ),
  ).toBeInTheDocument();
  await userEvent.click(
    within(panel).getByRole('button', { name: '非公開にする' }),
  );
  await userEvent.click(
    await within(panel).findByRole('button', { name: '公開に戻す' }),
  );
  await userEvent.click(
    await within(panel).findByRole('button', { name: '削除する' }),
  );
  expect(
    await within(panel).findByText('確認が必要な口コミはありません。'),
  ).toBeInTheDocument();
});
