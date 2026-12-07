import { useEffect } from 'react';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import App from '../src/app/App';
import Admin from '../src/admin/Admin';
import { resetSubmitSheetMemory } from '../src/components/sheets/SubmitSheet';
import { loadSpots } from '../src/data/spotRepository';
import { spots } from './fixtures';

vi.mock('../src/data/spotRepository', () => ({ loadSpots: vi.fn() }));
/** 地図が伝える中心。null のときは何も伝えない（地図を読み込めていない状態） */
const mapMock = vi.hoisted(() => ({
  center: null as { lat: number; lon: number } | null,
  /** あとから地図が動いたことを伝える（App が渡した onCenterChange） */
  report: null as ((center: { lat: number; lon: number }) => void) | null,
}));

// 地図の代わりに、公開済みの投稿のピンと同じ名前のボタンだけを出す。
// 本物と同じく、地図の中心を onCenterChange で伝える。
vi.mock('../src/components/map/MapView', () => ({
  default: function MapStub({
    submissions = [],
    onSelectSubmission,
    onCenterChange,
  }: {
    submissions?: { id: string; name: string }[];
    onSelectSubmission?: (id: string) => void;
    onCenterChange?: (center: { lat: number; lon: number }) => void;
  }) {
    useEffect(() => {
      mapMock.report = onCenterChange ?? null;
      if (mapMock.center) onCenterChange?.(mapMock.center);
    }, [onCenterChange]);
    return (
      <>
        {submissions.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectSubmission?.(item.id)}
          >
            {item.name}（利用者の投稿）を選択
          </button>
        ))}
      </>
    );
  },
}));

interface Item {
  id: string;
  name: string;
  category: string;
  lat: number;
  lon: number;
  cost: string;
  note: string;
  authorName: string;
  publishedBy: 'users' | 'admin' | null;
  status: 'pending' | 'published' | 'hidden';
  createdAt: string;
  mine: boolean;
  myVote: 'confirm' | 'wrong' | null;
  confirms: number;
}

function item(change: Partial<Item>): Item {
  return {
    id: 'sub-1',
    name: '架空テスト用の投稿ベンチ',
    category: 'rest',
    lat: 35.171,
    lon: 136.909,
    cost: 'unknown',
    note: 'テスト用の目印',
    authorName: 'のだ',
    publishedBy: null,
    status: 'pending',
    createdAt: '2026-12-05T03:00:00.000Z',
    mine: false,
    myVote: null,
    confirms: 0,
    ...change,
  };
}

/** Worker の投稿 API を真似る */
function stubApi(initial: { signedIn?: boolean; items?: Item[] } = {}) {
  const state = {
    signedIn: initial.signedIn ?? false,
    items: initial.items ?? [],
    posted: [] as Record<string, unknown>[],
    calls: [] as string[],
  };
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const url = new URL(input, 'https://lespot.example');
    state.calls.push(`${method} ${url.pathname}`);
    const needLogin = () =>
      Response.json({ error: 'ログインが必要です' }, { status: 401 });
    if (url.pathname === '/api/auth-providers')
      return Response.json({ google: true, line: true });
    if (url.pathname === '/api/auth/get-session')
      return Response.json(state.signedIn ? { user: { name: 'ざき' } } : null);
    if (url.pathname === '/api/submissions' && method === 'GET')
      return Response.json({
        submissions: state.items.filter((i) => i.status === 'published'),
      });
    if (!state.signedIn) return needLogin();
    if (url.pathname === '/api/submissions' && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      state.posted.push(body);
      const created = item({
        ...(body as Partial<Item>),
        id: `sub-new-${state.posted.length}`,
        authorName: 'ざき',
        mine: true,
      });
      state.items = [created, ...state.items];
      return Response.json({ submission: created }, { status: 201 });
    }
    if (url.pathname === '/api/submissions/pending')
      return Response.json({
        submissions: state.items.filter(
          (i) => i.status === 'pending' || i.mine,
        ),
      });
    const path = /^\/api\/submissions\/([^/]+)(?:\/(confirm|report))?$/.exec(
      url.pathname,
    );
    const target = state.items.find((i) => i.id === path?.[1]);
    if (!path || !target) return new Response('not found', { status: 404 });
    if (!path[2]) {
      state.items = state.items.filter((i) => i !== target);
      return Response.json({ ok: true });
    }
    if (target.myVote === 'confirm') target.confirms -= 1;
    target.myVote = path[2] === 'confirm' ? 'confirm' : 'wrong';
    if (path[2] === 'confirm') target.confirms += 1;
    if (target.confirms >= 3) target.status = 'published';
    if (path[2] === 'report' && target.status === 'published')
      target.status = 'hidden';
    return Response.json({
      ok: true,
      status: target.status,
      confirms: target.confirms,
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return state;
}

async function openSubmitSheet() {
  await screen.findByRole('button', { name: /スポット一覧を開く/ });
  await userEvent.click(screen.getByRole('button', { name: '投稿' }));
  return screen.getByRole('dialog', { name: 'スポットを投稿' });
}

beforeEach(() => {
  window.localStorage.clear();
  resetSubmitSheetMemory();
  // 地図の中心は、検索の起点（栄 35.1709, 136.9084）とは違う値にしておく
  mapMock.center = { lat: 35.1655, lon: 136.9012 };
  mapMock.report = null;
  vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots });
});

it('asks a signed-out visitor to log in before posting', async () => {
  const api = stubApi();
  render(<App />);
  const sheet = await openSubmitSheet();
  expect(
    await within(sheet).findByText(/投稿と確認にはログインが必要です/),
  ).toBeInTheDocument();
  expect(
    within(sheet).queryByRole('textbox', { name: '名前' }),
  ).not.toBeInTheDocument();
  await userEvent.click(
    within(sheet).getByRole('button', { name: 'ログインして投稿する' }),
  );
  const account = screen.getByRole('dialog', { name: 'アカウント' });
  expect(
    await within(account).findByRole('button', { name: 'Googleでログイン' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('dialog', { name: 'スポットを投稿' }),
  ).not.toBeInTheDocument();
  expect(api.calls).not.toContain('GET /api/submissions/pending');
});

it('posts the map center with unknown cost by default and says it is waiting for checks', async () => {
  const api = stubApi({ signedIn: true });
  render(<App />);
  const sheet = await openSubmitSheet();
  const name = await within(sheet).findByRole('textbox', { name: '名前' });
  expect(within(sheet).getByText('場所：いまの地図の中心')).toBeInTheDocument();
  expect(
    within(sheet).getByText(
      /シートを閉じて地図を動かし、「投稿の続きを書く」から開き直してください/,
    ),
  ).toBeInTheDocument();
  expect(
    within(sheet).getByText(/アカウントの表示名「ざき」で公開されます/),
  ).toBeInTheDocument();
  // 名前を書くまでは送信できない
  const submit = within(sheet).getByRole('button', {
    name: 'この場所を投稿する',
  });
  expect(submit).toBeDisabled();

  await userEvent.type(name, '  栄の広場のベンチ ');
  await userEvent.selectOptions(
    within(sheet).getByRole('combobox', { name: '種類' }),
    'toilet',
  );
  await userEvent.type(
    within(sheet).getByRole('textbox', { name: /メモ/ }),
    '噴水の北側',
  );
  await userEvent.click(submit);

  expect(
    await within(sheet).findByText(
      '確認待ちに入りました。他の利用者3人の確認、または運営者の承認で公開されます。',
    ),
  ).toBeInTheDocument();
  // 場所は地図が伝えた中心（検索の起点や現在地ではない）。料金は選ばなければ「未確認」
  expect(api.posted).toEqual([
    {
      name: '栄の広場のベンチ',
      category: 'toilet',
      cost: 'unknown',
      note: '噴水の北側',
      lat: 35.1655,
      lon: 136.9012,
    },
  ]);
  expect(name).toHaveValue('');
});

it('sends the center from when the sheet was opened, even if the map moves behind it', async () => {
  const api = stubApi({ signedIn: true });
  render(<App />);
  const sheet = await openSubmitSheet();
  await userEvent.type(
    await within(sheet).findByRole('textbox', { name: '名前' }),
    '開いたときの場所',
  );
  // シートを開いている間に、地図が別の場所（現在地など）へ動く
  act(() => mapMock.report?.({ lat: 35.2, lon: 136.95 }));
  await userEvent.click(
    within(sheet).getByRole('button', { name: 'この場所を投稿する' }),
  );
  await within(sheet).findByText(/確認待ちに入りました/);
  expect(api.posted).toEqual([
    expect.objectContaining({ lat: 35.1655, lon: 136.9012 }),
  ]);

  // 閉じて開き直すと、新しい中心になる
  await userEvent.click(
    within(sheet).getByRole('button', { name: 'スポットの投稿を閉じる' }),
  );
  await userEvent.click(screen.getByRole('button', { name: '投稿' }));
  await userEvent.type(screen.getByRole('textbox', { name: '名前' }), '2件目');
  await userEvent.click(
    screen.getByRole('button', { name: 'この場所を投稿する' }),
  );
  await screen.findByText(/確認待ちに入りました/);
  expect(api.posted[1]).toEqual(
    expect.objectContaining({ lat: 35.2, lon: 136.95 }),
  );
});

it('asks once more before posting a place that is about the same as the current location', async () => {
  // 現在地（メモリの中だけ）と、地図の中心がほぼ同じ（数メートル）
  const here = { lat: 35.16552, lon: 136.90121 };
  vi.stubGlobal('navigator', {
    geolocation: {
      getCurrentPosition: (success: PositionCallback) =>
        success({
          coords: { latitude: here.lat, longitude: here.lon, accuracy: 10 },
          timestamp: Date.now(),
        } as GeolocationPosition),
      watchPosition: () => 1,
      clearWatch: () => undefined,
    },
  });
  const api = stubApi({ signedIn: true });
  render(<App />);
  const sheet = await openSubmitSheet();
  await userEvent.type(
    await within(sheet).findByRole('textbox', { name: '名前' }),
    '現在地の近く',
  );
  await userEvent.click(
    within(sheet).getByRole('button', { name: 'この場所を投稿する' }),
  );
  // まだ送らない。確認を出し、実行しないほうへフォーカスを移す
  expect(
    within(sheet).getByText(
      'この場所は現在地とほぼ同じです。現在地が公開されます。投稿しますか？',
    ),
  ).toHaveAttribute('role', 'status');
  expect(api.posted).toEqual([]);
  expect(within(sheet).getByRole('button', { name: 'やめる' })).toHaveFocus();
  // 確認の文は「やめる」の説明としても読み上げる
  expect(
    within(sheet).getByRole('button', { name: 'やめる' }),
  ).toHaveAccessibleDescription(
    'この場所は現在地とほぼ同じです。現在地が公開されます。投稿しますか？',
  );
  await userEvent.click(within(sheet).getByRole('button', { name: 'やめる' }));
  expect(api.posted).toEqual([]);
  expect(
    within(sheet).queryByText(/現在地が公開されます。投稿しますか/),
  ).not.toBeInTheDocument();
  // 「やめる」が消えても、フォーカスは確認を開いた元のボタンへ戻る
  expect(
    within(sheet).getByRole('button', { name: 'この場所を投稿する' }),
  ).toHaveFocus();

  await userEvent.click(
    within(sheet).getByRole('button', { name: 'この場所を投稿する' }),
  );
  await userEvent.click(
    within(sheet).getByRole('button', { name: '現在地のまま投稿する' }),
  );
  await within(sheet).findByText(/確認待ちに入りました/);
  expect(api.posted).toHaveLength(1);
  // 送るのは地図の中心。現在地の座標そのものは送らない
  expect(api.posted[0]).toEqual(
    expect.objectContaining({ lat: 35.1655, lon: 136.9012 }),
  );
  expect(JSON.stringify(api.posted)).not.toContain('35.16552');
});

it('closes only the current-location question on the first Escape and the sheet on the second', async () => {
  const here = { lat: 35.16552, lon: 136.90121 };
  vi.stubGlobal('navigator', {
    geolocation: {
      getCurrentPosition: (success: PositionCallback) =>
        success({
          coords: { latitude: here.lat, longitude: here.lon, accuracy: 10 },
          timestamp: Date.now(),
        } as GeolocationPosition),
      watchPosition: () => 1,
      clearWatch: () => undefined,
    },
  });
  const api = stubApi({ signedIn: true });
  render(<App />);
  const sheet = await openSubmitSheet();
  // 開いたら見出しへフォーカスが移る
  expect(
    within(sheet).getByRole('heading', { name: 'スポットを投稿' }),
  ).toHaveFocus();
  await userEvent.type(
    await within(sheet).findByRole('textbox', { name: '名前' }),
    '現在地の近く',
  );
  await userEvent.click(
    within(sheet).getByRole('button', { name: 'この場所を投稿する' }),
  );
  expect(within(sheet).getByRole('button', { name: 'やめる' })).toHaveFocus();

  // 1回目の Escape は確認だけを閉じ（「やめる」と同じ）、確認を開いた元のボタンへ戻す
  await userEvent.keyboard('{Escape}');
  expect(screen.getByRole('dialog', { name: 'スポットを投稿' })).toBe(sheet);
  expect(
    within(sheet).queryByText(/現在地が公開されます。投稿しますか/),
  ).not.toBeInTheDocument();
  expect(
    within(sheet).getByRole('button', { name: 'この場所を投稿する' }),
  ).toHaveFocus();
  expect(api.posted).toEqual([]);

  // 2回目の Escape でシートを閉じ、「投稿」へ戻す
  await userEvent.keyboard('{Escape}');
  expect(
    screen.queryByRole('dialog', { name: 'スポットを投稿' }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '投稿' })).toHaveFocus();
  expect(api.posted).toEqual([]);
});

it('does not let a post go out before the map has reported its center', async () => {
  mapMock.center = null;
  const api = stubApi({ signedIn: true });
  render(<App />);
  const sheet = await openSubmitSheet();
  await userEvent.type(
    await within(sheet).findByRole('textbox', { name: '名前' }),
    '場所が決まらない投稿',
  );
  // 検索の起点（現在地になりうる）を代わりに使わない
  expect(
    within(sheet).getByText(/地図を読み込めていないため、場所を決められません/),
  ).toBeInTheDocument();
  expect(
    within(sheet).getByRole('button', { name: 'この場所を投稿する' }),
  ).toBeDisabled();
  expect(api.posted).toEqual([]);
});

it('does not post at the place of another post shown with "地図で見る"', async () => {
  const api = stubApi({
    signedIn: true,
    items: [item({ id: 'sub-1', lat: 35.18, lon: 136.92 })],
  });
  render(<App />);
  let sheet = await openSubmitSheet();
  await userEvent.type(
    await within(sheet).findByRole('textbox', { name: '名前' }),
    '目印のあとで投稿',
  );
  await userEvent.click(
    within(sheet).getByRole('button', { name: '確認待ち' }),
  );
  await userEvent.click(
    await within(sheet).findByRole('button', {
      name: '地図で見る（架空テスト用の投稿ベンチ）',
    }),
  );
  // 本物の地図と同じく、目印の場所へ動いたことを伝える
  act(() => mapMock.report?.({ lat: 35.18, lon: 136.92 }));
  // 目印を出している間は、十字と「投稿の続きを書く」を出さない
  expect(
    screen.queryByRole('button', { name: '投稿の続きを書く' }),
  ).not.toBeInTheDocument();

  // そのまま下の「投稿」から開き直しても、ほかの人の投稿の場所では送れない
  await userEvent.click(screen.getByRole('button', { name: '投稿' }));
  sheet = screen.getByRole('dialog', { name: 'スポットを投稿' });
  await userEvent.click(
    within(sheet).getByRole('button', { name: '投稿する' }),
  );
  expect(
    within(sheet).getByText(
      /確認待ちの投稿の目印の場所では投稿できません。シートを閉じて地図を動かしてから開き直してください/,
    ),
  ).toBeInTheDocument();
  expect(
    within(sheet).queryByText(/地図を読み込めていないため/),
  ).not.toBeInTheDocument();
  expect(within(sheet).getByText('場所：未定')).toBeInTheDocument();
  expect(
    within(sheet).getByRole('button', { name: 'この場所を投稿する' }),
  ).toBeDisabled();

  // 地図を動かさずに閉じ、書きかけから開き直しても、まだ送れない
  await userEvent.click(
    within(sheet).getByRole('button', { name: 'スポットの投稿を閉じる' }),
  );
  await userEvent.click(
    screen.getByRole('button', { name: '投稿の続きを書く' }),
  );
  sheet = screen.getByRole('dialog', { name: 'スポットを投稿' });
  expect(
    within(sheet).getByText(/確認待ちの投稿の目印の場所では投稿できません/),
  ).toBeInTheDocument();
  expect(
    within(sheet).getByRole('button', { name: 'この場所を投稿する' }),
  ).toBeDisabled();

  // 「投稿の続きを書く」から開くとそのボタンは消えるので、閉じたら出し直したボタンへ戻る（body に落ちない）
  await userEvent.click(
    within(sheet).getByRole('button', { name: 'スポットの投稿を閉じる' }),
  );
  expect(
    screen.getByRole('button', { name: '投稿の続きを書く' }),
  ).toHaveFocus();

  // 閉じて地図を動かし、開き直せば、動かした先の中心で送れる
  act(() => mapMock.report?.({ lat: 35.16, lon: 136.9 }));
  await userEvent.click(
    screen.getByRole('button', { name: '投稿の続きを書く' }),
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'この場所を投稿する' }),
  );
  await screen.findByText(/確認待ちに入りました/);
  expect(api.posted).toEqual([
    expect.objectContaining({
      name: '目印のあとで投稿',
      lat: 35.16,
      lon: 136.9,
    }),
  ]);
});

it('does not post at the marker place after closing without a draft and without moving the map', async () => {
  const api = stubApi({
    signedIn: true,
    items: [item({ id: 'sub-1', lat: 35.18, lon: 136.92 })],
  });
  render(<App />);
  let sheet = await openSubmitSheet();
  await userEvent.click(
    within(sheet).getByRole('button', { name: '確認待ち' }),
  );
  await userEvent.click(
    await within(sheet).findByRole('button', {
      name: '地図で見る（架空テスト用の投稿ベンチ）',
    }),
  );
  // 地図は目印の場所へ動く（実際は数値の誤差でわずかにずれることがある）
  act(() => mapMock.report?.({ lat: 35.18001, lon: 136.92001 }));
  // 1回目に開く（ここで目印は消える）。書きかけは無いまま閉じる
  await userEvent.click(screen.getByRole('button', { name: '投稿' }));
  sheet = screen.getByRole('dialog', { name: 'スポットを投稿' });
  await userEvent.click(
    within(sheet).getByRole('button', { name: 'スポットの投稿を閉じる' }),
  );
  // 書きかけが無いので十字も「投稿の続きを書く」も出ない
  expect(
    screen.queryByRole('button', { name: '投稿の続きを書く' }),
  ).not.toBeInTheDocument();

  // 地図を動かさずに、もう一度「投稿」から開いても送れない
  await userEvent.click(screen.getByRole('button', { name: '投稿' }));
  sheet = screen.getByRole('dialog', { name: 'スポットを投稿' });
  await userEvent.click(
    within(sheet).getByRole('button', { name: '投稿する' }),
  );
  await userEvent.type(
    within(sheet).getByRole('textbox', { name: '名前' }),
    '目印の場所{Enter}',
  );
  expect(
    within(sheet).getByText(/確認待ちの投稿の目印の場所では投稿できません/),
  ).toBeInTheDocument();
  expect(
    within(sheet).getByRole('button', { name: 'この場所を投稿する' }),
  ).toBeDisabled();
  expect(api.posted).toEqual([]);
});

it('refuses only within about 10 m of the marker place', async () => {
  const api = stubApi({
    signedIn: true,
    items: [item({ id: 'sub-1', lat: 35.18, lon: 136.92 })],
  });
  render(<App />);
  let sheet = await openSubmitSheet();
  await userEvent.click(
    within(sheet).getByRole('button', { name: '確認待ち' }),
  );
  await userEvent.click(
    await within(sheet).findByRole('button', {
      name: '地図で見る（架空テスト用の投稿ベンチ）',
    }),
  );
  act(() => mapMock.report?.({ lat: 35.18, lon: 136.92 }));
  // 約5m だけ動かしても、まだ目印の場所とみなす（緯度0.000045度≒5m）
  act(() => mapMock.report?.({ lat: 35.180045, lon: 136.92 }));
  await userEvent.click(screen.getByRole('button', { name: '投稿' }));
  sheet = screen.getByRole('dialog', { name: 'スポットを投稿' });
  await userEvent.click(
    within(sheet).getByRole('button', { name: '投稿する' }),
  );
  await userEvent.type(
    within(sheet).getByRole('textbox', { name: '名前' }),
    '少しだけ動かした{Enter}',
  );
  expect(
    within(sheet).getByText(/確認待ちの投稿の目印の場所では投稿できません/),
  ).toBeInTheDocument();
  expect(api.posted).toEqual([]);

  // 約20m 動かせば送れる（緯度0.00018度≒20m）
  await userEvent.click(
    within(sheet).getByRole('button', { name: 'スポットの投稿を閉じる' }),
  );
  act(() => mapMock.report?.({ lat: 35.18018, lon: 136.92 }));
  await userEvent.click(
    screen.getByRole('button', { name: '投稿の続きを書く' }),
  );
  sheet = screen.getByRole('dialog', { name: 'スポットを投稿' });
  expect(within(sheet).getByText('場所：いまの地図の中心')).toBeInTheDocument();
  await userEvent.click(
    within(sheet).getByRole('button', { name: 'この場所を投稿する' }),
  );
  await screen.findByText(/確認待ちに入りました/);
  expect(api.posted).toEqual([
    expect.objectContaining({ lat: 35.18018, lon: 136.92 }),
  ]);
});

it('keeps refusing the marker place while only using the sheet', async () => {
  const api = stubApi({
    signedIn: true,
    items: [item({ id: 'sub-1', lat: 35.18, lon: 136.92 })],
  });
  render(<App />);
  let sheet = await openSubmitSheet();
  await userEvent.click(
    within(sheet).getByRole('button', { name: '確認待ち' }),
  );
  await userEvent.click(
    await within(sheet).findByRole('button', {
      name: '地図で見る（架空テスト用の投稿ベンチ）',
    }),
  );
  act(() => mapMock.report?.({ lat: 35.18, lon: 136.92 }));
  await userEvent.click(screen.getByRole('button', { name: '投稿' }));
  sheet = screen.getByRole('dialog', { name: 'スポットを投稿' });
  // 案内が出たあと、地図を動かさずにシートの中だけで操作する
  await userEvent.click(
    within(sheet).getByRole('button', { name: '投稿する' }),
  );
  const name = within(sheet).getByRole('textbox', { name: '名前' });
  await userEvent.type(name, 'シートの中だけで送る');
  await userEvent.click(
    within(sheet).getByRole('button', { name: '確認待ち' }),
  );
  await userEvent.click(
    within(sheet).getByRole('button', { name: '投稿する' }),
  );
  expect(
    within(sheet).getByText(/確認待ちの投稿の目印の場所では投稿できません/),
  ).toBeInTheDocument();
  // ボタンは押せず、名前の欄で Enter を押しても送らない
  expect(
    within(sheet).getByRole('button', { name: 'この場所を投稿する' }),
  ).toBeDisabled();
  await userEvent.type(
    within(sheet).getByRole('textbox', { name: '名前' }),
    '{Enter}',
  );
  // シートを開いている間に地図の中心が伝わっても、開いたときの場所（なし）のまま
  act(() => mapMock.report?.({ lat: 35.16, lon: 136.9 }));
  await userEvent.type(
    within(sheet).getByRole('textbox', { name: '名前' }),
    '{Enter}',
  );
  expect(
    within(sheet).getByRole('button', { name: 'この場所を投稿する' }),
  ).toBeDisabled();
  expect(api.posted).toEqual([]);
  expect(api.calls).not.toContain('POST /api/submissions');
});

it('drops the current-location question when switching tabs', async () => {
  const here = { lat: 35.16552, lon: 136.90121 };
  vi.stubGlobal('navigator', {
    geolocation: {
      getCurrentPosition: (success: PositionCallback) =>
        success({
          coords: { latitude: here.lat, longitude: here.lon, accuracy: 10 },
          timestamp: Date.now(),
        } as GeolocationPosition),
      watchPosition: () => 1,
      clearWatch: () => undefined,
    },
  });
  const api = stubApi({ signedIn: true });
  render(<App />);
  const sheet = await openSubmitSheet();
  await userEvent.type(
    await within(sheet).findByRole('textbox', { name: '名前' }),
    '現在地の近く',
  );
  await userEvent.click(
    within(sheet).getByRole('button', { name: 'この場所を投稿する' }),
  );
  expect(
    within(sheet).getByRole('button', { name: '現在地のまま投稿する' }),
  ).toBeInTheDocument();
  await userEvent.click(
    within(sheet).getByRole('button', { name: '確認待ち' }),
  );
  await userEvent.click(
    within(sheet).getByRole('button', { name: '投稿する' }),
  );
  // 戻ったときは確認を出し直さない（もう一度「この場所を投稿する」から確かめる）
  expect(
    within(sheet).queryByRole('button', { name: '現在地のまま投稿する' }),
  ).not.toBeInTheDocument();
  expect(
    within(sheet).getByRole('button', { name: 'この場所を投稿する' }),
  ).toBeEnabled();
  expect(api.posted).toEqual([]);
});

it('warns that the shown place becomes public and marks the map center while a draft waits', async () => {
  stubApi({ signedIn: true });
  const { container } = render(<App />);
  const sheet = await openSubmitSheet();
  expect(
    await within(sheet).findByText(
      /現在地を表示したまま投稿すると、その位置が公開されます/,
    ),
  ).toBeInTheDocument();
  // 書きかけが無ければ、閉じても目印は出さない
  await userEvent.click(
    within(sheet).getByRole('button', { name: 'スポットの投稿を閉じる' }),
  );
  expect(
    screen.queryByRole('button', { name: '投稿の続きを書く' }),
  ).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: '投稿' }));
  await userEvent.type(screen.getByRole('textbox', { name: '名前' }), '下書き');
  await userEvent.click(
    screen.getByRole('button', { name: 'スポットの投稿を閉じる' }),
  );
  // 地図の中心の目印（飾り）と、シートを開き直すボタンが出る
  expect(
    container.querySelector('#spot-map > span[aria-hidden="true"]'),
  ).not.toBeNull();
  await userEvent.click(
    screen.getByRole('button', { name: '投稿の続きを書く' }),
  );
  expect(screen.getByRole('textbox', { name: '名前' })).toHaveValue('下書き');
  expect(
    container.querySelector('#spot-map > span[aria-hidden="true"]'),
  ).toBeNull();
});

it('keeps the draft when the sheet is closed to move the map', async () => {
  stubApi({ signedIn: true });
  render(<App />);
  const sheet = await openSubmitSheet();
  await userEvent.type(
    await within(sheet).findByRole('textbox', { name: '名前' }),
    '書きかけ',
  );
  await userEvent.click(
    within(sheet).getByRole('button', { name: 'スポットの投稿を閉じる' }),
  );
  await userEvent.click(screen.getByRole('button', { name: '投稿' }));
  expect(screen.getByRole('textbox', { name: '名前' })).toHaveValue('書きかけ');
});

it('lets a user confirm a pending post, shows the own vote, and publishes on the third', async () => {
  const api = stubApi({
    signedIn: true,
    items: [
      item({ id: 'sub-1', confirms: 2 }),
      item({ id: 'sub-2', name: '自分の投稿', mine: true, authorName: 'ざき' }),
      item({ id: 'sub-3', name: '別の投稿', confirms: 0 }),
    ],
  });
  render(<App />);
  const sheet = await openSubmitSheet();
  await userEvent.click(
    await within(sheet).findByRole('button', { name: '確認待ち' }),
  );
  expect(await within(sheet).findByText(/確認 2\/3/)).toBeInTheDocument();

  // 自分の投稿と、ほかの人の確認待ち（長く待っている順）を分けて出す
  expect(
    within(sheet).getByRole('heading', { name: 'あなたの投稿' }),
  ).toBeInTheDocument();
  expect(
    within(sheet).getByRole('heading', {
      name: 'ほかの人の確認待ち（長く待っている順）',
    }),
  ).toBeInTheDocument();
  // 自分の投稿には確認・報告のボタンを出さず、取り消しを出す
  const own = within(sheet).getByText('自分の投稿').closest('li')!;
  expect(
    within(own).queryByRole('button', { name: /この場所は正しい/ }),
  ).not.toBeInTheDocument();
  expect(
    within(own).getByRole('button', { name: '取り消す（自分の投稿）' }),
  ).toBeInTheDocument();

  // 票を入れると、自分がどちらに入れたかが分かる
  await userEvent.click(
    within(sheet).getByRole('button', { name: 'この場所は正しい（別の投稿）' }),
  );
  const other = within(sheet).getByText('別の投稿').closest('li')!;
  expect(await within(other).findByText(/確認 1\/3/)).toBeInTheDocument();
  expect(within(other).getByText(/「正しい」に入れました/)).toBeInTheDocument();
  expect(
    within(other).getByRole('button', { name: /この場所は正しい/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(
    within(other).getByRole('button', { name: /間違っている/ }),
  );
  expect(
    await within(other).findByText(/「間違っている」と報告しました/),
  ).toBeInTheDocument();
  expect(within(other).getByText(/確認 0\/3/)).toBeInTheDocument();

  // 3人目の確認で公開され、確認待ちから消えて地図に出る
  await userEvent.click(
    within(sheet).getByRole('button', {
      name: 'この場所は正しい（架空テスト用の投稿ベンチ）',
    }),
  );
  expect(
    await within(sheet).findByText(
      '「架空テスト用の投稿ベンチ」は確認がそろい、公開されました。',
    ),
  ).toBeInTheDocument();
  expect(
    within(sheet).queryByRole('button', {
      name: 'この場所は正しい（架空テスト用の投稿ベンチ）',
    }),
  ).not.toBeInTheDocument();
  expect(
    await screen.findByRole('button', {
      name: '架空テスト用の投稿ベンチ（利用者の投稿）を選択',
    }),
  ).toBeInTheDocument();

  await userEvent.click(
    within(own).getByRole('button', { name: '取り消す（自分の投稿）' }),
  );
  expect(
    await within(sheet).findByText('「自分の投稿」の投稿を取り消しました。'),
  ).toBeInTheDocument();
  expect(api.calls).toContain('DELETE /api/submissions/sub-2');
});

it('asks once more before cancelling an own post that is already public', async () => {
  const api = stubApi({
    signedIn: true,
    items: [
      item({
        id: 'sub-9',
        name: '公開中の自分の投稿',
        mine: true,
        status: 'published',
        publishedBy: 'users',
      }),
    ],
  });
  render(<App />);
  const sheet = await openSubmitSheet();
  await userEvent.click(
    await within(sheet).findByRole('button', { name: '確認待ち' }),
  );
  await userEvent.click(
    await within(sheet).findByRole('button', {
      name: '取り消す（公開中の自分の投稿）',
    }),
  );
  expect(
    within(sheet).getByText(/取り消すと地図から消え、元に戻せません/),
  ).toHaveAttribute('role', 'status');
  expect(within(sheet).getByRole('button', { name: 'やめる' })).toHaveFocus();
  expect(
    within(sheet).getByRole('button', { name: 'やめる' }),
  ).toHaveAccessibleDescription(
    '公開中の投稿です。取り消すと地図から消え、元に戻せません。',
  );
  expect(api.calls).not.toContain('DELETE /api/submissions/sub-9');
  await userEvent.click(within(sheet).getByRole('button', { name: 'やめる' }));
  expect(api.calls).not.toContain('DELETE /api/submissions/sub-9');
  expect(
    within(sheet).getByRole('button', {
      name: '取り消す（公開中の自分の投稿）',
    }),
  ).toHaveFocus();

  await userEvent.click(
    within(sheet).getByRole('button', {
      name: '取り消す（公開中の自分の投稿）',
    }),
  );
  await userEvent.click(
    within(sheet).getByRole('button', {
      name: '取り消しを確定する（公開中の自分の投稿）',
    }),
  );
  expect(
    await within(sheet).findByText(
      '「公開中の自分の投稿」の投稿を取り消しました。',
    ),
  ).toBeInTheDocument();
  expect(api.calls).toContain('DELETE /api/submissions/sub-9');
});

it('closes only the cancel question on the first Escape and the sheet on the second', async () => {
  const api = stubApi({
    signedIn: true,
    items: [
      item({
        id: 'sub-9',
        name: '公開中の自分の投稿',
        mine: true,
        status: 'published',
        publishedBy: 'users',
      }),
    ],
  });
  render(<App />);
  const sheet = await openSubmitSheet();
  await userEvent.click(
    await within(sheet).findByRole('button', { name: '確認待ち' }),
  );
  await userEvent.click(
    await within(sheet).findByRole('button', {
      name: '取り消す（公開中の自分の投稿）',
    }),
  );
  expect(within(sheet).getByRole('button', { name: 'やめる' })).toHaveFocus();

  await userEvent.keyboard('{Escape}');
  expect(screen.getByRole('dialog', { name: 'スポットを投稿' })).toBe(sheet);
  expect(
    within(sheet).queryByText(/取り消すと地図から消え、元に戻せません/),
  ).not.toBeInTheDocument();
  expect(
    within(sheet).getByRole('button', {
      name: '取り消す（公開中の自分の投稿）',
    }),
  ).toHaveFocus();
  expect(api.calls).not.toContain('DELETE /api/submissions/sub-9');

  await userEvent.keyboard('{Escape}');
  expect(
    screen.queryByRole('dialog', { name: 'スポットを投稿' }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '投稿' })).toHaveFocus();
  expect(api.calls).not.toContain('DELETE /api/submissions/sub-9');
});

it('says what the operator did and did not check on an approved post', async () => {
  stubApi({
    items: [item({ status: 'published', publishedBy: 'admin' })],
  });
  render(<App />);
  await userEvent.click(
    await screen.findByRole('button', {
      name: '架空テスト用の投稿ベンチ（利用者の投稿）を選択',
    }),
  );
  const panel = screen
    .getByRole('heading', { name: '架空テスト用の投稿ベンチ' })
    .closest('section')!;
  expect(
    within(panel).getByText(
      '利用者の投稿です。運営者が公開を承認しましたが、出典の確認はしていません。',
    ),
  ).toBeInTheDocument();
  expect(panel.textContent).not.toContain('確認済み');
});

it('shows a published post as a user post, never as verified', async () => {
  stubApi({
    items: [item({ status: 'published', publishedBy: 'users', confirms: 3 })],
  });
  render(<App />);
  await userEvent.click(
    await screen.findByRole('button', {
      name: '架空テスト用の投稿ベンチ（利用者の投稿）を選択',
    }),
  );
  const panel = screen
    .getByRole('heading', { name: '架空テスト用の投稿ベンチ' })
    .closest('section')!;
  expect(
    within(panel).getByText(
      '利用者の投稿です。運営者は内容を確認していません。',
    ),
  ).toBeInTheDocument();
  expect(within(panel).getByText('ベンチ・休憩スペース')).toBeInTheDocument();
  // 料金が unknown の投稿は「未確認」。無料とは出さない
  expect(within(panel).getByText('未確認')).toBeInTheDocument();
  expect(within(panel).queryByText('無料')).not.toBeInTheDocument();
  expect(within(panel).getByText('テスト用の目印')).toBeInTheDocument();
  expect(within(panel).getByText('のだ')).toBeInTheDocument();
  // 出典・確認日を持たないので「確認済み」とは表示しない
  expect(panel.textContent).not.toContain('確認済み');
  // ログインしていなければ、報告のボタンは出さない
  expect(
    within(panel).queryByRole('button', { name: '間違っている' }),
  ).not.toBeInTheDocument();
  // 運営者のスポットの一覧・件数には混ぜない
  expect(
    screen.getByRole('button', { name: 'スポット一覧を開く（3件）' }),
  ).toBeInTheDocument();

  await userEvent.click(
    within(panel).getByRole('button', { name: '投稿の詳細を閉じる' }),
  );
  expect(
    screen.queryByRole('heading', { name: '架空テスト用の投稿ベンチ' }),
  ).not.toBeInTheDocument();
});

it('lets a signed-in user report a published post as wrong', async () => {
  window.localStorage.setItem('lespot.signedInHint', '1');
  const api = stubApi({
    signedIn: true,
    items: [item({ status: 'published', confirms: 3 })],
  });
  render(<App />);
  await userEvent.click(
    await screen.findByRole('button', {
      name: '架空テスト用の投稿ベンチ（利用者の投稿）を選択',
    }),
  );
  await userEvent.click(
    await screen.findByRole('button', { name: '間違っている' }),
  );
  // テスト用の API は1件の報告で非公開にする。非公開になったら地図と詳細から外れる
  expect(api.calls).toContain('POST /api/submissions/sub-1/report');
  expect(
    screen.queryByRole('button', {
      name: '架空テスト用の投稿ベンチ（利用者の投稿）を選択',
    }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: '架空テスト用の投稿ベンチ' }),
  ).not.toBeInTheDocument();
});

it('shows nothing and keeps working where the API does not exist', async () => {
  // 開発サーバーなどでは /api/submissions が JSON ではないページを返す
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('<!doctype html>', { status: 200 })),
  );
  render(<App />);
  await screen.findByRole('button', { name: 'スポット一覧を開く（3件）' });
  expect(
    screen.queryByRole('button', { name: /利用者の投稿/ }),
  ).not.toBeInTheDocument();
});

it('shows nothing and keeps working when the posts table is not there yet', async () => {
  // 0005 のマイグレーションを適用する前は、/api/submissions が 503 を返す
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({ error: '処理できませんでした' }, { status: 503 }),
    ),
  );
  render(<App />);
  await screen.findByRole('button', { name: 'スポット一覧を開く（3件）' });
  expect(
    screen.queryByRole('button', { name: /利用者の投稿/ }),
  ).not.toBeInTheDocument();
  await userEvent.click(
    screen.getByRole('button', { name: /スポット一覧を開く/ }),
  );
  expect(screen.getAllByRole('article')).toHaveLength(3);
});

it('lets the operator publish, hide and delete posts', async () => {
  const rows = [
    {
      ...item({ id: 'sub-1' }),
      publishedBy: null,
      confirms: 1,
      wrongs: 2,
    },
  ];
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${input} ${String(init?.body ?? '')}`.trim());
      if (input === '/api/admin/spots')
        return Response.json({
          revision: 1,
          data: { schemaVersion: 1, spots },
        });
      if (input === '/api/admin/submissions')
        return Response.json({ submissions: rows });
      if (input === '/api/admin/submissions/sub-1' && method === 'POST') {
        const { action } = JSON.parse(String(init?.body)) as { action: string };
        if (action === 'delete') rows.length = 0;
        else rows[0]!.status = action === 'publish' ? 'published' : 'hidden';
        return Response.json({ ok: true });
      }
      return new Response('not found', { status: 404 });
    }),
  );
  render(<Admin />);
  await userEvent.type(screen.getByLabelText('管理キー'), 'key');
  await userEvent.click(screen.getByRole('button', { name: 'ログイン' }));
  const section = (
    await screen.findByRole('heading', { name: '利用者の投稿' })
  ).closest('section')!;
  await userEvent.click(
    within(section).getByRole('button', { name: '読み込む' }),
  );
  expect(
    await within(section).findByText(/確認待ち・確認1件・報告2件/),
  ).toBeInTheDocument();
  await userEvent.click(
    within(section).getByRole('button', { name: '公開する' }),
  );
  expect(await within(section).findByText(/公開中・確認/)).toBeInTheDocument();
  await userEvent.click(
    within(section).getByRole('button', { name: '非公開にする' }),
  );
  expect(await within(section).findByText(/非公開・/)).toBeInTheDocument();
  // 削除は、押し間違いで消さないよう一度確かめる
  await userEvent.click(
    within(section).getByRole('button', { name: '削除する' }),
  );
  expect(calls.some((call) => call.includes('"delete"'))).toBe(false);
  expect(
    within(section).getByText('この投稿を削除します。元に戻せません。'),
  ).toHaveAttribute('role', 'status');
  expect(within(section).getByRole('button', { name: 'やめる' })).toHaveFocus();
  expect(
    within(section).getByRole('button', { name: 'やめる' }),
  ).toHaveAccessibleDescription('この投稿を削除します。元に戻せません。');
  await userEvent.click(
    within(section).getByRole('button', { name: 'やめる' }),
  );
  expect(
    within(section).getByRole('button', { name: '削除する' }),
  ).toHaveFocus();
  await userEvent.click(
    within(section).getByRole('button', { name: '削除する' }),
  );
  await userEvent.click(
    within(section).getByRole('button', { name: /本当に削除する/ }),
  );
  expect(
    await within(section).findByText('投稿はありません。'),
  ).toBeInTheDocument();
  expect(calls).toContain(
    'POST /api/admin/submissions/sub-1 {"action":"publish"}',
  );
});

it('returns the focus to the delete button of the same post after "やめる"', async () => {
  const rows = [
    { ...item({ id: 'sub-1', name: '一つ目の投稿' }), confirms: 0, wrongs: 0 },
    { ...item({ id: 'sub-2', name: '二つ目の投稿' }), confirms: 0, wrongs: 0 },
  ];
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${input}`);
      if (input === '/api/admin/spots')
        return Response.json({
          revision: 1,
          data: { schemaVersion: 1, spots },
        });
      if (input === '/api/admin/submissions')
        return Response.json({ submissions: rows });
      return new Response('not found', { status: 404 });
    }),
  );
  render(<Admin />);
  await userEvent.type(screen.getByLabelText('管理キー'), 'key');
  await userEvent.click(screen.getByRole('button', { name: 'ログイン' }));
  const section = (
    await screen.findByRole('heading', { name: '利用者の投稿' })
  ).closest('section')!;
  await userEvent.click(
    within(section).getByRole('button', { name: '読み込む' }),
  );
  await within(section).findByText('二つ目の投稿');
  const deletes = () =>
    within(section).getAllByRole('button', { name: '削除する' });
  expect(deletes()).toHaveLength(2);
  await userEvent.click(deletes()[1]!);
  expect(deletes()).toHaveLength(1);
  const cancel = within(section).getByRole('button', { name: 'やめる' });
  expect(cancel).toHaveFocus();
  expect(cancel).toHaveAccessibleDescription(
    'この投稿を削除します。元に戻せません。',
  );
  await userEvent.click(cancel);
  // 二つ目の投稿の「削除する」へ戻る（一つ目ではない）
  expect(deletes()[1]).toHaveFocus();
  expect(deletes()[0]).not.toHaveFocus();

  // キーボードでも同じ（Enter で確認を開き、Enter で「やめる」）
  await userEvent.keyboard('{Enter}');
  expect(within(section).getByRole('button', { name: 'やめる' })).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  expect(deletes()[1]).toHaveFocus();

  // 読み込み直しても、残っている戻り先がフォーカスを奪わない
  await userEvent.click(
    within(section).getByRole('button', { name: '読み込み直す' }),
  );
  await within(section).findByText('二つ目の投稿');
  expect(
    within(section).getByRole('button', { name: '読み込み直す' }),
  ).toHaveFocus();
  expect(calls.some((call) => call.startsWith('POST'))).toBe(false);
});
