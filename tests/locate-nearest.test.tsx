import { useEffect } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../src/app/App';
import { resetSubmitSheetMemory } from '../src/components/sheets/SubmitSheet';
import { loadSpots } from '../src/data/spotRepository';
import { spots } from './fixtures';

// 「現在地から探す」を1回押すと、近い順の一覧まで届くこと（2026-12-19）。
// 現在地の取得はテストが手で届ける。待つ間に別の操作をしたときの動きも、操作を1つずつ確かめる。

vi.mock('../src/data/spotRepository', () => ({ loadSpots: vi.fn() }));

type Point = { lat: number; lon: number };
type Viewport = {
  center: Point;
  north: number;
  south: number;
  east: number;
  west: number;
};
/** App が地図へ渡した最新の値 */
const mapMock = vi.hoisted(() => ({
  origin: null as { lat: number; lon: number } | null,
  userLocation: null as { lat: number; lon: number } | null,
  cameraKey: 0,
  onViewportChange: null as ((viewport: Viewport) => void) | null,
}));

// 地図の代わりに、ピンと同じ名前のボタンだけを出す
vi.mock('../src/components/map/MapView', () => ({
  default: function MapStub({
    results,
    origin,
    userLocation,
    cameraKey,
    onSelect,
    onViewportChange,
    onCenterChange,
    submissions = [],
    onSelectSubmission,
  }: {
    results: { spot: { id: string; name: string } }[];
    origin: Point;
    userLocation: Point | null;
    cameraKey: number;
    onSelect: (id: string) => void;
    onViewportChange: (viewport: Viewport) => void;
    onCenterChange?: (center: Point) => void;
    submissions?: { id: string; name: string }[];
    onSelectSubmission?: (id: string) => void;
  }) {
    mapMock.origin = origin;
    mapMock.userLocation = userLocation;
    mapMock.cameraKey = cameraKey;
    mapMock.onViewportChange = onViewportChange;
    useEffect(() => {
      onCenterChange?.({ lat: 35.1655, lon: 136.9012 });
    }, [onCenterChange]);
    return (
      <>
        {results.map(({ spot }) => (
          <button
            key={spot.id}
            type="button"
            data-spot-id={spot.id}
            onClick={() => onSelect(spot.id)}
          >
            {spot.name}を選択
          </button>
        ))}
        {submissions.map((item) => (
          <button
            key={item.id}
            type="button"
            data-submission-id={item.id}
            onClick={() => onSelectSubmission?.(item.id)}
          >
            {item.name}（利用者の投稿）を選択
          </button>
        ))}
      </>
    );
  },
}));

const [spotA, spotB] = spots as [
  (typeof spots)[number],
  (typeof spots)[number],
  (typeof spots)[number],
];
/** 3件とも3km以内に入る現在地 */
const NEAR = { latitude: 35.1711, longitude: 136.9086 };
/** 3km以内に0件、10km以内に2件（スポットAとB）の現在地 */
const MIDDLE = { latitude: 35.1, longitude: 136.85 };
/** 10km以内にも無い現在地 */
const FAR = { latitude: 34.95, longitude: 137.17 };

const fromHere = '現在地から近い順 · 直線距離';
const EMPTY_HERE = '現在地の近くにはまだ登録がありません';
const EMPTY_OTHER = '条件に合うスポットが見つかりません';

type Request = { success: PositionCallback; error: PositionErrorCallback };
type Geo = ReturnType<typeof stubGeolocation>;
/** 取得の結果をテストが手で届ける位置情報。requests は getCurrentPosition が呼ばれた順 */
function stubGeolocation() {
  const geo = {
    requests: [] as Request[],
    watched: null as PositionCallback | null,
    /** 最後の取得を成功させる */
    arrive(coords: { latitude: number; longitude: number }) {
      act(() => geo.requests.at(-1)?.success(position(coords)));
    },
    /** 最後の取得を失敗させる。2（取得不可）は低精度でもう一度取りに行くので、両方を失敗させる */
    fail(code: 1 | 2) {
      for (let i = 0; i < code; i += 1)
        act(() =>
          geo.requests.at(-1)?.error({ code } as GeolocationPositionError),
        );
    },
  };
  vi.stubGlobal('navigator', {
    geolocation: {
      getCurrentPosition: (
        success: PositionCallback,
        error: PositionErrorCallback,
      ) => {
        geo.requests.push({ success, error });
      },
      watchPosition: (success: PositionCallback) => {
        geo.watched = success;
        return 1;
      },
      clearWatch: () => undefined,
    },
  });
  return geo;
}
function position(coords: { latitude: number; longitude: number }) {
  return {
    coords: { ...coords, accuracy: 20 },
    timestamp: 0,
  } as GeolocationPosition;
}

/** 画面の幅の判定を差し替える（スマホ幅は 799px 以下） */
function stubWidth(kind: 'phone' | 'desktop'): void {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: kind === 'phone' && query === '(max-width: 799px)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

const locateButton = () =>
  document.querySelector<HTMLButtonElement>('[data-locate-button]')!;
const listPanel = () => document.querySelector<HTMLElement>('#results');
const listHeading = () =>
  document.querySelector<HTMLElement>('#results-title')!;
/** 描いている一覧の大きさ（スマホ幅で効く） */
function listSize(): 'closed' | 'peek' | 'half' | 'full' {
  const panel = listPanel();
  if (!panel) return 'closed';
  if (panel.className.includes('sheetPeek')) return 'peek';
  return panel.className.includes('sheetFull') ? 'full' : 'half';
}
const listButton = () =>
  screen.getByRole('button', { name: /スポット一覧を開く/ });
const closeList = () =>
  userEvent.click(screen.getByRole('button', { name: '結果一覧を閉じる' }));
const filterPanel = () =>
  screen.queryByRole('region', { name: 'こだわり条件メニュー' });
const filterToggle = () =>
  screen.getByRole('button', { name: /^検索条件を(開く|閉じる)/ });
const quickChip = (name: string) =>
  within(screen.getByRole('group', { name: 'ワンタップ絞り込み' })).getByRole(
    'button',
    { name },
  );
/** スポットの詳細の見出し（一覧のカードの見出しは数えない） */
const placeHeading = (name: string) =>
  screen
    .queryAllByRole('heading', { name, level: 2 })
    .find((heading) => heading.id === 'selected-place-title') ?? null;

async function ready(): Promise<void> {
  await screen.findByRole('button', { name: /スポット一覧を開く（\d+件）/ });
}
async function pressLocate(): Promise<void> {
  await userEvent.click(locateButton());
}
async function pressLocateInFilters(): Promise<void> {
  await userEvent.click(filterToggle());
  await userEvent.click(
    within(filterPanel()!).getByRole('button', { name: '現在地から探す' }),
  );
}
async function chooseHisaya(): Promise<void> {
  await userEvent.click(filterToggle());
  await userEvent.selectOptions(
    screen.getByLabelText('検索する地域'),
    'hisaya',
  );
}
async function selectPin(name: string): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: `${name}を選択` }));
}
/** 起動して、起動時の取得が始まるまで待つ（結果はまだ届いていない） */
async function startPending(): Promise<Geo> {
  const geo = stubGeolocation();
  render(<App />);
  await ready();
  await waitFor(() => expect(geo.requests).toHaveLength(1));
  return geo;
}
/** 起動時の取得が成功した状態（現在地が分かっている。一覧は閉じている） */
async function startKnown(coords = NEAR): Promise<Geo> {
  const geo = await startPending();
  geo.arrive(coords);
  return geo;
}
/** 起動時の取得が失敗した状態（現在地がまだ分からない） */
async function startUnknown(): Promise<Geo> {
  const geo = await startPending();
  geo.fail(1);
  return geo;
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  resetSubmitSheetMemory();
  mapMock.origin = null;
  mapMock.userLocation = null;
  mapMock.cameraKey = 0;
  mapMock.onViewportChange = null;
  vi.mocked(loadSpots).mockReset();
  vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots });
  stubWidth('phone');
});

describe('pressing the locate button opens the list (1, 2, 3)', () => {
  it('opens a small list sorted from the current location right after the press', async () => {
    const geo = await startKnown();
    expect(listSize()).toBe('closed');
    await pressLocate();
    // 取り直しの結果を待たずに開く
    expect(geo.requests).toHaveLength(2);
    expect(listSize()).toBe('peek');
    expect(screen.getByText(fromHere)).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(3);
    geo.arrive(NEAR);
    expect(listSize()).toBe('peek');
    expect(screen.getByText(fromHere)).toBeInTheDocument();
  });

  it('opens the list when the location arrives, if it was not known', async () => {
    const geo = await startUnknown();
    await pressLocate();
    expect(listSize()).toBe('closed');
    geo.arrive(NEAR);
    expect(listSize()).toBe('peek');
    expect(screen.getByText(fromHere)).toBeInTheDocument();
    expect(mapMock.origin).toEqual({ lat: 35.1711, lon: 136.9086 });
  });

  it('closes the filters and opens the list from 「現在地から探す」 on phone widths', async () => {
    const geo = await startUnknown();
    await pressLocateInFilters();
    // 押した時点で面が閉じる
    expect(filterPanel()).not.toBeInTheDocument();
    geo.arrive(NEAR);
    expect(listSize()).toBe('peek');
    await userEvent.click(filterToggle());
    expect(screen.getByLabelText('検索する地域')).toHaveValue('current');
  });

  // PC 幅でも、面が開いたままだと左の一覧を覆う（2026-12-20）
  it.each([
    ['the location arrives', (geo: Geo) => geo.arrive(NEAR), true],
    ['nothing is near', (geo: Geo) => geo.arrive(FAR), true],
    ['the request is refused', (geo: Geo) => geo.fail(1), false],
  ] as const)(
    'closes the filters on PC widths too, and keeps the focus on their button (%s)',
    async (_label, finish, opens) => {
      stubWidth('desktop');
      const geo = await startUnknown();
      await pressLocateInFilters();
      // 待つ間
      expect(filterPanel()).not.toBeInTheDocument();
      expect(filterToggle()).toHaveFocus();
      expect(listPanel()).toBeNull();
      finish(geo);
      expect(filterPanel()).not.toBeInTheDocument();
      expect(filterToggle()).toHaveFocus();
      if (!opens) {
        expect(listPanel()).toBeNull();
        return;
      }
      expect(screen.getByText(fromHere)).toBeInTheDocument();
      await closeList();
      expect(filterToggle()).toHaveFocus();
      await userEvent.click(filterToggle());
      expect(screen.getByLabelText('検索する地域')).toHaveValue('current');
    },
  );

  it('keeps the filters open on PC widths after choosing an area', async () => {
    stubWidth('desktop');
    await startUnknown();
    await chooseHisaya();
    expect(filterPanel()).toBeInTheDocument();
    expect(listPanel()).not.toBeNull();
  });

  it('works where the width cannot be measured (no matchMedia)', async () => {
    vi.stubGlobal('matchMedia', undefined);
    const geo = await startUnknown();
    await pressLocateInFilters();
    expect(filterPanel()).not.toBeInTheDocument();
    geo.arrive(NEAR);
    expect(screen.getByText(fromHere)).toBeInTheDocument();
  });

  it.each(['peek', 'half', 'full'] as const)(
    'keeps a %s list at its size',
    async (size) => {
      const geo = await startUnknown();
      if (size === 'peek') {
        await chooseHisaya();
        await userEvent.click(filterToggle());
      } else {
        await userEvent.click(listButton());
        if (size === 'full')
          await userEvent.click(
            screen.getByRole('button', { name: 'シートを拡大または縮小' }),
          );
      }
      expect(listSize()).toBe(size);
      await pressLocate();
      expect(listSize()).toBe(size);
      geo.arrive(NEAR);
      expect(listSize()).toBe(size);
      expect(screen.getByText(fromHere)).toBeInTheDocument();
      // 現在地が分かった後にもう一度押しても同じ
      await pressLocate();
      expect(listSize()).toBe(size);
    },
  );
});

describe('the list stays closed unless the visitor asked (4, 5)', () => {
  it('does not open on the start-up fix or on continuous updates', async () => {
    const geo = await startKnown();
    expect(listSize()).toBe('closed');
    expect(mapMock.origin).toEqual({ lat: 35.1711, lon: 136.9086 });
    act(() =>
      geo.watched?.(position({ latitude: 35.1713, longitude: 136.9088 })),
    );
    expect(mapMock.origin).toEqual({ lat: 35.1713, lon: 136.9088 });
    expect(listSize()).toBe('closed');
  });

  it('does not reopen the list on continuous updates after it was closed', async () => {
    const geo = await startKnown();
    await pressLocate();
    geo.arrive(NEAR);
    await closeList();
    act(() => geo.watched?.(position(MIDDLE)));
    expect(listSize()).toBe('closed');
  });

  const failures: [string, (geo: Geo) => void, RegExp][] = [
    ['denied', (geo) => geo.fail(1), /位置情報が許可されていません/],
    ['unavailable', (geo) => geo.fail(2), /現在地を取得できませんでした/],
    [
      'outside the valid range',
      (geo) => geo.arrive({ latitude: 91, longitude: 0 }),
      /現在地を取得できませんでした/,
    ],
  ];

  it.each(failures)(
    'does not open when the request ends up %s',
    async (_label, finish, text) => {
      const geo = await startUnknown();
      await pressLocate();
      finish(geo);
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
      expect(listSize()).toBe('closed');
    },
  );

  it('does not open where geolocation is not supported', async () => {
    vi.stubGlobal('navigator', {});
    render(<App />);
    await ready();
    await pressLocate();
    expect(
      screen.getAllByText(/この環境は位置情報に対応していません/).length,
    ).toBeGreaterThan(0);
    expect(listSize()).toBe('closed');
  });

  it.each(failures)(
    'keeps the list opened by the press when the next request ends up %s',
    async (_label, finish) => {
      const geo = await startKnown();
      await pressLocate();
      expect(listSize()).toBe('peek');
      finish(geo);
      expect(listSize()).toBe('peek');
      expect(screen.getByText(fromHere)).toBeInTheDocument();
    },
  );

  it('remembers a press during the start-up request, and asks only once', async () => {
    const geo = await startPending();
    await pressLocate();
    await pressLocate();
    expect(geo.requests).toHaveLength(1);
    expect(listSize()).toBe('closed');
    geo.arrive(NEAR);
    expect(listSize()).toBe('peek');
    expect(screen.getByText(fromHere)).toBeInTheDocument();
  });

  it('remembers a press in the filters during the start-up request', async () => {
    const geo = await startPending();
    await userEvent.click(filterToggle());
    await userEvent.click(
      within(filterPanel()!).getByRole('button', { name: '取得中…' }),
    );
    expect(geo.requests).toHaveLength(1);
    geo.arrive(NEAR);
    expect(listSize()).toBe('peek');
  });
});

/** 公開済み1件・確認待ち1件の投稿を返す Worker の API（ログイン済み） */
function stubSubmissions(): void {
  const published = {
    id: 'sub-1',
    name: '架空テスト用の投稿ベンチ',
    category: 'rest',
    lat: 35.171,
    lon: 136.909,
    cost: 'unknown',
    note: 'テスト用の目印',
    authorName: 'のだ',
    publishedBy: 'users',
    status: 'published',
    createdAt: '2026-12-05T03:00:00.000Z',
    mine: false,
    myVote: null,
    confirms: 3,
  };
  const pending = {
    ...published,
    id: 'sub-2',
    name: '架空テスト用の確認待ち',
    publishedBy: null,
    status: 'pending',
    confirms: 0,
  };
  const answers: Record<string, unknown> = {
    '/api/auth-providers': { google: true, line: true },
    '/api/auth/get-session': { user: { name: 'ざき' } },
    '/api/submissions': { submissions: [published] },
    '/api/submissions/pending': { submissions: [pending] },
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const { pathname } = new URL(input, 'https://lespot.example');
      return pathname in answers
        ? Response.json(answers[pathname])
        : new Response('not found', { status: 404 });
    }),
  );
}
/** 地図を手で動かした（「このエリアを検索」が出る） */
function moveMap(): void {
  act(() =>
    mapMock.onViewportChange?.({
      center: { lat: 35.1714, lon: 136.9084 },
      north: 35.18,
      south: 35.16,
      east: 136.92,
      west: 136.9,
    }),
  );
}

describe('choosing something else while waiting (6)', () => {
  /** 選んだ後に現在地が届いても、起点・カメラ・一覧・選んだ画面が変わらない */
  function expectUntouched(geo: Geo, shown: () => void): void {
    const now = () => ({
      origin: mapMock.origin,
      cameraKey: mapMock.cameraKey,
      list: listSize(),
    });
    const before = now();
    shown();
    geo.arrive(NEAR);
    shown();
    expect(now()).toEqual(before);
    expect(screen.queryByText(fromHere)).not.toBeInTheDocument();
  }
  async function chooseSuggestionB(): Promise<void> {
    await userEvent.type(screen.getByLabelText('スポット名・場所'), 'カフェ');
    await userEvent.click(
      await screen.findByRole('option', { name: new RegExp(spotB.name) }),
    );
    expect(placeHeading(spotB.name)).toBeInTheDocument();
  }

  it('keeps the details of a pin', async () => {
    const geo = await startUnknown();
    await pressLocate();
    await selectPin(spotA.name);
    expectUntouched(geo, () =>
      expect(placeHeading(spotA.name)).toBeInTheDocument(),
    );
    // 現在地の印だけは新しくなる
    expect(mapMock.userLocation).toMatchObject({ lat: 35.1711, lon: 136.9086 });
  });

  it('keeps the details of a user post', async () => {
    stubSubmissions();
    const geo = await startUnknown();
    await pressLocate();
    await userEvent.click(
      await screen.findByRole('button', {
        name: /投稿ベンチ（利用者の投稿）を選択/,
      }),
    );
    expectUntouched(geo, () =>
      expect(
        screen.getByRole('heading', { name: /投稿ベンチ/, level: 2 }),
      ).toBeInTheDocument(),
    );
  });

  it('keeps the details of a spot chosen from the suggestions', async () => {
    const geo = await startUnknown();
    await pressLocate();
    await chooseSuggestionB();
    expectUntouched(geo, () =>
      expect(placeHeading(spotB.name)).toBeInTheDocument(),
    );
  });

  it('keeps the chosen spot as the origin even after its details are closed', async () => {
    const geo = await startUnknown();
    await pressLocate();
    await chooseSuggestionB();
    await userEvent.click(
      screen.getByRole('button', { name: 'スポット詳細を閉じる' }),
    );
    expectUntouched(geo, () => expect(listSize()).toBe('closed'));
    expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });
  });

  it('keeps the list of the chosen area', async () => {
    const geo = await startUnknown();
    await pressLocate();
    await chooseHisaya();
    expectUntouched(geo, () =>
      expect(
        screen.getByText('久屋大通から近い順 · 直線距離'),
      ).toBeInTheDocument(),
    );
  });

  it('keeps the list of 「このエリアを検索」', async () => {
    const geo = await startUnknown();
    await pressLocate();
    moveMap();
    await userEvent.click(
      screen.getByRole('button', { name: 'このエリアを検索' }),
    );
    expectUntouched(geo, () =>
      expect(
        screen.getByText('表示範囲から近い順 · 直線距離'),
      ).toBeInTheDocument(),
    );
  });

  it('keeps the map on a pending post shown with 「地図で見る」', async () => {
    stubSubmissions();
    const geo = await startUnknown();
    await pressLocate();
    await userEvent.click(screen.getByRole('button', { name: '投稿' }));
    const sheet = screen.getByRole('dialog', { name: 'スポットを投稿' });
    await userEvent.click(
      await within(sheet).findByRole('button', { name: '確認待ち' }),
    );
    await userEvent.click(
      await within(sheet).findByRole('button', { name: /^地図で見る/ }),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expectUntouched(geo, () => expect(listSize()).toBe('closed'));
  });

  it('only follows the location when a pin is chosen while the origin is already the location', async () => {
    const geo = await startKnown();
    await pressLocate();
    await selectPin(spotA.name);
    const { cameraKey } = mapMock;
    geo.arrive({ latitude: 35.1713, longitude: 136.9088 });
    expect(placeHeading(spotA.name)).toBeInTheDocument();
    expect(listSize()).toBe('closed');
    expect(mapMock.cameraKey).toBe(cameraKey);
    expect(mapMock.origin).toEqual({ lat: 35.1713, lon: 136.9088 });
  });

  it('opens the list when the button is pressed again after choosing a pin', async () => {
    const geo = await startUnknown();
    await pressLocate();
    await selectPin(spotA.name);
    await pressLocate();
    // 進行中の取得に載せるだけで、新しい取得は始めない
    expect(geo.requests).toHaveLength(2);
    geo.arrive(NEAR);
    expect(placeHeading(spotA.name)).not.toBeInTheDocument();
    expect(listSize()).toBe('peek');
  });
});

describe('closing or opening another screen while waiting (7)', () => {
  /** 起点とカメラは現在地へ動くが、一覧は開かない */
  function expectMovedOnly(geo: Geo): void {
    const { cameraKey } = mapMock;
    geo.arrive(NEAR);
    expect(mapMock.origin).toEqual({ lat: 35.1711, lon: 136.9086 });
    expect(mapMock.cameraKey).toBe(cameraKey + 1);
    expect(listSize()).toBe('closed');
  }

  it('moves to the location without the list after the list was closed', async () => {
    const geo = await startUnknown();
    await userEvent.click(listButton());
    await pressLocate();
    await closeList();
    expectMovedOnly(geo);
  });

  it('keeps the list closed when it opened at once and was closed', async () => {
    const geo = await startKnown();
    await pressLocate();
    expect(listSize()).toBe('peek');
    await closeList();
    expectMovedOnly(geo);
  });

  it('moves to the location after the details of a shared spot were closed', async () => {
    window.history.replaceState(null, '', `/?spot=${spotB.id}`);
    const geo = await startUnknown();
    await pressLocate();
    await userEvent.click(
      screen.getByRole('button', { name: 'スポット詳細を閉じる' }),
    );
    expectMovedOnly(geo);
  });

  it('keeps the info panel', async () => {
    const geo = await startUnknown();
    await pressLocate();
    await userEvent.click(screen.getByRole('button', { name: '使い方・情報' }));
    expectMovedOnly(geo);
    expect(
      document.querySelector('aside[aria-labelledby="info-title"]'),
    ).toBeInTheDocument();
  });

  it.each([
    ['アカウント', /^アカウント$/],
    ['投稿', /^投稿$/],
    ['保存済みの場所', /^保存済みの場所/],
  ])('keeps the %s sheet', async (_label, name) => {
    stubSubmissions();
    const geo = await startUnknown();
    await pressLocate();
    await userEvent.click(screen.getByRole('button', { name }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expectMovedOnly(geo);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('turns a list opened while waiting into the list from the current location', async () => {
    const geo = await startUnknown();
    await pressLocate();
    await userEvent.click(listButton());
    expect(screen.getByText('栄から近い順 · 直線距離')).toBeInTheDocument();
    expect(listSize()).toBe('half');
    geo.arrive(NEAR);
    expect(listSize()).toBe('half');
    expect(screen.getByText(fromHere)).toBeInTheDocument();
  });

  it('still opens the list after a filter or the map was changed', async () => {
    const geo = await startUnknown();
    await pressLocate();
    await userEvent.click(quickChip('無料'));
    moveMap();
    geo.arrive(NEAR);
    expect(listSize()).toBe('peek');
    expect(screen.getByText(fromHere)).toBeInTheDocument();
  });
});

describe('the locate button itself (8, 13)', () => {
  it('shows 「現在地」 and says what it does', async () => {
    await startKnown();
    const button = locateButton();
    expect(button).toHaveAccessibleName('現在地から探す');
    expect(button).toHaveAttribute('title', '現在地から近い順に探す');
    expect(within(button).getByText('現在地')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
  });

  it('keeps the text and can be pressed while locating', async () => {
    await startPending();
    const button = locateButton();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toBeEnabled();
    expect(within(button).getByText('現在地')).toBeInTheDocument();
  });

  it('keeps the focus with the keyboard, asks once, and returns to the button on Escape', async () => {
    const geo = await startUnknown();
    act(() => locateButton().focus());
    await userEvent.keyboard('{Enter}');
    expect(locateButton()).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(geo.requests).toHaveLength(2);
    geo.arrive(NEAR);
    expect(listSize()).toBe('peek');
    expect(document.body).not.toHaveFocus();
    fireEvent.keyDown(listHeading(), { key: 'Escape' });
    expect(listSize()).toBe('closed');
    expect(locateButton()).toHaveFocus();
  });

  it('returns to the button when the list is closed with ×', async () => {
    await startKnown();
    act(() => locateButton().focus());
    await userEvent.keyboard('{Enter}');
    expect(listSize()).toBe('peek');
    await closeList();
    expect(locateButton()).toHaveFocus();
  });

  it.each(['success', 'failure'])(
    'never drops the focus to the body from the filters on phone widths (%s)',
    async (result) => {
      const geo = await startUnknown();
      await pressLocateInFilters();
      expect(filterToggle()).toHaveFocus();
      if (result === 'success') {
        geo.arrive(NEAR);
        expect(listSize()).toBe('peek');
        expect(document.body).not.toHaveFocus();
        await closeList();
      } else geo.fail(1);
      expect(filterToggle()).toHaveFocus();
    },
  );

  it('returns to the filter button when the list opened at once from the filters', async () => {
    await startKnown();
    await pressLocateInFilters();
    expect(filterPanel()).not.toBeInTheDocument();
    expect(listSize()).toBe('peek');
    await closeList();
    expect(filterToggle()).toHaveFocus();
  });
});

describe('nothing near the current location (10, 11, 12)', () => {
  /** スポットの読み込みを、テストが終わらせるまで待たせる */
  function holdSpots(): () => Promise<void> {
    let finish: () => void = () => undefined;
    vi.mocked(loadSpots).mockReturnValue(
      new Promise((resolve) => {
        finish = () => resolve({ schemaVersion: 1, spots });
      }),
    );
    return () =>
      act(async () => {
        finish();
        await Promise.resolve();
      });
  }

  it('offers the 10 km radius when there are spots within it', async () => {
    await startKnown(MIDDLE);
    await pressLocate();
    // 次に押すボタンが見えるよう、0件のときだけ half で開く
    expect(listSize()).toBe('half');
    const list = within(listPanel()!);
    expect(list.getByRole('heading', { name: EMPTY_HERE })).toBeInTheDocument();
    expect(
      list.getByText('3km以内に、登録されたスポットがありません。'),
    ).toBeInTheDocument();
    expect(list.queryByText(EMPTY_OTHER)).not.toBeInTheDocument();
    expect(
      list.queryByRole('button', { name: '栄周辺のスポットを見る' }),
    ).not.toBeInTheDocument();
    const { cameraKey } = mapMock;

    await userEvent.click(
      list.getByRole('button', { name: '10km以内で探す（2件）' }),
    );
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(listHeading()).toHaveTextContent('2件');
    expect(listHeading()).toHaveFocus();
    expect(screen.getByText(fromHere)).toBeInTheDocument();
    // 絞り込みでカメラを動かさない
    expect(mapMock.cameraKey).toBe(cameraKey);
    await userEvent.click(filterToggle());
    expect(screen.getByLabelText('直線距離')).toHaveValue('10000');
  });

  it('offers Sakae when there is nothing within 10 km', async () => {
    await startKnown(FAR);
    await pressLocate();
    expect(listSize()).toBe('half');
    const list = within(listPanel()!);
    expect(list.getByRole('heading', { name: EMPTY_HERE })).toBeInTheDocument();
    expect(
      list.getByText('10km以内に、登録されたスポットがありません。'),
    ).toBeInTheDocument();
    expect(
      list.queryByRole('button', { name: /^10km以内で探す/ }),
    ).not.toBeInTheDocument();

    await userEvent.click(
      list.getByRole('button', { name: '栄周辺のスポットを見る' }),
    );
    expect(screen.getByText('栄から近い順 · 直線距離')).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(3);
    expect(listHeading()).toHaveFocus();
  });

  it('opens half when the location arrives later and nothing is near', async () => {
    const geo = await startUnknown();
    await pressLocate();
    geo.arrive(FAR);
    expect(listSize()).toBe('half');
  });

  it('opens small while the spots are still loading, and does not grow later', async () => {
    const finish = holdSpots();
    const geo = stubGeolocation();
    render(<App />);
    await waitFor(() => expect(geo.requests).toHaveLength(1));
    geo.arrive(FAR);
    await pressLocate();
    expect(listSize()).toBe('peek');
    await finish();
    expect(await screen.findByText(EMPTY_HERE)).toBeInTheDocument();
    expect(listSize()).toBe('peek');
  });

  it('sees the spots that finished loading just before the location arrived', async () => {
    const finish = holdSpots();
    const geo = stubGeolocation();
    render(<App />);
    await waitFor(() => expect(geo.requests).toHaveLength(1));
    await pressLocate();
    await finish();
    geo.arrive(FAR);
    expect(listSize()).toBe('half');
  });

  it('keeps the old text when a filter is on', async () => {
    await startKnown(FAR);
    await userEvent.click(quickChip('無料'));
    await pressLocate();
    expect(screen.getByText(EMPTY_OTHER)).toBeInTheDocument();
    expect(screen.queryByText(EMPTY_HERE)).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '条件をクリア' }),
    ).toBeInTheDocument();
  });

  it('keeps the old text when an area or the map is the origin', async () => {
    vi.mocked(loadSpots).mockResolvedValue({
      schemaVersion: 1,
      spots: [{ ...spotA, id: 'far', lat: 35.6, lon: 137.5 }],
    });
    await startUnknown();
    await userEvent.click(listButton());
    expect(screen.getByText(EMPTY_OTHER)).toBeInTheDocument();
    moveMap();
    await userEvent.click(
      screen.getByRole('button', { name: 'このエリアを検索' }),
    );
    expect(screen.getByText(EMPTY_OTHER)).toBeInTheDocument();
    expect(screen.queryByText(EMPTY_HERE)).not.toBeInTheDocument();
  });

  it('keeps the old text when no spot is registered at all', async () => {
    vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots: [] });
    await startKnown();
    await pressLocate();
    expect(screen.getByText('掲載スポットを確認中です')).toBeInTheDocument();
    expect(screen.queryByText(EMPTY_HERE)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: '栄周辺のスポットを見る' }),
    ).not.toBeInTheDocument();
  });
});

describe('details opened from a shared URL (14)', () => {
  beforeEach(() => window.history.replaceState(null, '', `/?spot=${spotB.id}`));

  it('turns into the list at once when the location is known', async () => {
    await startKnown();
    expect(placeHeading(spotB.name)).toBeInTheDocument();
    expect(window.location.search).toBe(`?spot=${spotB.id}`);
    await pressLocate();
    expect(placeHeading(spotB.name)).not.toBeInTheDocument();
    expect(listSize()).toBe('peek');
    expect(screen.getByText(fromHere)).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('turns into the list when the location arrives', async () => {
    const geo = await startUnknown();
    await pressLocate();
    expect(placeHeading(spotB.name)).toBeInTheDocument();
    geo.arrive(NEAR);
    expect(placeHeading(spotB.name)).not.toBeInTheDocument();
    expect(listSize()).toBe('peek');
    expect(window.location.search).toBe('');
  });

  it('stays as it is when the request fails', async () => {
    const geo = await startUnknown();
    await pressLocate();
    geo.fail(1);
    expect(placeHeading(spotB.name)).toBeInTheDocument();
    expect(listSize()).toBe('closed');
    expect(window.location.search).toBe(`?spot=${spotB.id}`);
  });
});

it('writes the coordinates nowhere (15)', async () => {
  const logged: unknown[] = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, method).mockImplementation((...values: unknown[]) => {
      logged.push(...values);
    });
  const fetched = vi.fn<(...request: unknown[]) => Promise<Response>>(
    async () => new Response('', { status: 404 }),
  );
  vi.stubGlobal('fetch', fetched);
  const here = { latitude: 34.95123, longitude: 137.17456 };
  const geo = await startKnown(here);
  await pressLocate();
  geo.arrive(here);
  await userEvent.click(
    screen.getByRole('button', { name: '栄周辺のスポットを見る' }),
  );
  const written = [
    window.location.href,
    JSON.stringify({ ...window.localStorage }),
    JSON.stringify({ ...window.sessionStorage }),
    document.cookie,
    ...logged.map(String),
    JSON.stringify(fetched.mock.calls),
  ].join('\n');
  for (const value of ['34.95', '137.17']) expect(written).not.toContain(value);
});

// ---- テスト役が足した確認（2026-12-19）：取得の切り替え中・連打・読み込み失敗・待つ間の残りの操作 ----

describe('presses during the low-accuracy fallback, and repeated presses (5, 13)', () => {
  /** 最後の取得だけを1回失敗させる（2・3 のときは低精度の取得が続けて始まる） */
  function failOnce(geo: Geo, code: 2 | 3): void {
    act(() => geo.requests.at(-1)?.error({ code } as GeolocationPositionError));
  }

  it.each([2, 3] as const)(
    'remembers a press made while the fallback of the start-up request runs (code %i)',
    async (code) => {
      const geo = await startPending();
      failOnce(geo, code);
      expect(geo.requests).toHaveLength(2);
      expect(locateButton()).toHaveAttribute('aria-busy', 'true');
      await pressLocate();
      await pressLocate();
      expect(geo.requests).toHaveLength(2);
      geo.arrive(NEAR);
      expect(listSize()).toBe('peek');
      expect(screen.getByText(fromHere)).toBeInTheDocument();
    },
  );

  it('opens nothing when the fallback fails too, and the next press starts a new request', async () => {
    const geo = await startPending();
    failOnce(geo, 3);
    await pressLocate();
    failOnce(geo, 3);
    expect(listSize()).toBe('closed');
    expect(locateButton()).toHaveAttribute('aria-busy', 'false');
    await pressLocate();
    expect(geo.requests).toHaveLength(3);
    geo.arrive(NEAR);
    expect(listSize()).toBe('peek');
  });

  it('keeps the opened list through a timeout of both requests', async () => {
    const geo = await startKnown();
    await pressLocate();
    failOnce(geo, 3);
    expect(listSize()).toBe('peek');
    failOnce(geo, 3);
    expect(listSize()).toBe('peek');
    expect(screen.getByText(fromHere)).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(3);
  });

  it('starts one request for a double click, whether the location is known or not', async () => {
    const geo = await startUnknown();
    await userEvent.dblClick(locateButton());
    expect(geo.requests).toHaveLength(2);
    geo.arrive(NEAR);
    expect(listSize()).toBe('peek');
    await closeList();
    await userEvent.dblClick(locateButton());
    expect(geo.requests).toHaveLength(3);
    expect(listSize()).toBe('peek');
  });
});

describe('other choices while waiting (6, 7)', () => {
  const origin = () => mapMock.origin;

  it('keeps a spot chosen from the saved places', async () => {
    window.localStorage.setItem(
      'lespot.favorites.v1',
      JSON.stringify([spotB.id]),
    );
    const geo = await startUnknown();
    await pressLocate();
    await userEvent.click(
      screen.getByRole('button', { name: /^保存済みの場所/ }),
    );
    await userEvent.click(
      within(screen.getByRole('dialog')).getAllByRole('button', {
        name: new RegExp(spotB.name),
      })[0]!,
    );
    expect(placeHeading(spotB.name)).toBeInTheDocument();
    const { cameraKey } = mapMock;
    geo.arrive(FAR);
    expect(placeHeading(spotB.name)).toBeInTheDocument();
    expect(origin()).toEqual({ lat: spotB.lat, lon: spotB.lon });
    expect(mapMock.cameraKey).toBe(cameraKey);
    expect(listSize()).toBe('closed');
  });

  it('keeps a spot opened with the back button of the browser', async () => {
    const geo = await startUnknown();
    await pressLocate();
    window.history.replaceState(null, '', `/?spot=${spotB.id}`);
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(placeHeading(spotB.name)).toBeInTheDocument();
    const { cameraKey } = mapMock;
    geo.arrive(NEAR);
    expect(placeHeading(spotB.name)).toBeInTheDocument();
    expect(mapMock.cameraKey).toBe(cameraKey);
    expect(listSize()).toBe('closed');
    expect(window.location.search).toBe(`?spot=${spotB.id}`);
  });

  it('keeps a spot chosen from a list that was opened while waiting', async () => {
    const geo = await startUnknown();
    await pressLocate();
    await userEvent.click(listButton());
    await userEvent.click(
      within(screen.getAllByRole('article')[0]!).getAllByRole('button')[0]!,
    );
    expect(listSize()).toBe('closed');
    const { cameraKey } = mapMock;
    geo.arrive(NEAR);
    expect(listSize()).toBe('closed');
    expect(mapMock.cameraKey).toBe(cameraKey);
  });

  it('closes the details only when the chosen pin leaves the radius of the new location', async () => {
    const geo = await startKnown();
    await pressLocate();
    await selectPin(spotA.name);
    geo.arrive(FAR);
    expect(origin()).toEqual({ lat: FAR.latitude, lon: FAR.longitude });
    expect(placeHeading(spotA.name)).not.toBeInTheDocument();
    expect(listSize()).toBe('closed');
  });

  it('keeps the list opened at once behind a sheet opened afterwards', async () => {
    const geo = await startKnown();
    await pressLocate();
    await userEvent.click(
      screen.getByRole('button', { name: /^保存済みの場所/ }),
    );
    geo.arrive(NEAR);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(listSize()).toBe('peek');
  });

  it('still opens the list after the size of a list, a retry of nothing else, or a cleared filter', async () => {
    const geo = await startUnknown();
    await userEvent.click(listButton());
    await pressLocate();
    await userEvent.click(
      screen.getByRole('button', { name: 'シートを拡大または縮小' }),
    );
    expect(listSize()).toBe('full');
    await userEvent.click(quickChip('無料'));
    await userEvent.click(
      screen.getByRole('button', { name: '絞り込みをリセット' }),
    );
    geo.arrive(NEAR);
    expect(listSize()).toBe('full');
    expect(screen.getByText(fromHere)).toBeInTheDocument();
  });

  it('lets a press during the start-up request turn shared details into the list', async () => {
    window.history.replaceState(null, '', `/?spot=${spotB.id}`);
    const geo = await startPending();
    expect(placeHeading(spotB.name)).toBeInTheDocument();
    await pressLocate();
    expect(placeHeading(spotB.name)).toBeInTheDocument();
    expect(geo.requests).toHaveLength(1);
    geo.arrive(NEAR);
    expect(placeHeading(spotB.name)).not.toBeInTheDocument();
    expect(listSize()).toBe('peek');
    expect(window.location.search).toBe('');
  });
});

describe('loading, failing to load, and narrower filters (10, 12)', () => {
  it('says the load failed, not that nothing is near, and lists the spots after a retry', async () => {
    vi.mocked(loadSpots).mockRejectedValueOnce(new Error('offline'));
    const geo = stubGeolocation();
    render(<App />);
    expect(
      await screen.findByText('スポットを読み込めませんでした'),
    ).toBeInTheDocument();
    const size = listSize();
    await pressLocate();
    geo.arrive(NEAR);
    // 読み込みの失敗で出ている一覧も「開いている」ので、大きさを変えない
    expect(listSize()).toBe(size);
    expect(screen.queryByText(EMPTY_HERE)).not.toBeInTheDocument();
    expect(
      screen.getByText('スポットを読み込めませんでした'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '再試行' }));
    expect(await screen.findAllByRole('article')).toHaveLength(3);
    expect(screen.getByText(fromHere)).toBeInTheDocument();
  });

  it.each([
    // スポットAから約890m。3km以内に3件、500m以内に0件
    ['a spot is within 3 km', { latitude: 35.163, longitude: 136.9084 }],
    ['nothing is within 10 km', FAR],
  ])(
    'keeps the old text with a 500 m radius when %s',
    async (_label, coords) => {
      await startKnown(coords);
      await userEvent.click(filterToggle());
      await userEvent.selectOptions(screen.getByLabelText('直線距離'), '500');
      await userEvent.click(filterToggle());
      await pressLocate();
      expect(
        screen.getByRole('heading', { name: EMPTY_OTHER }),
      ).toBeInTheDocument();
      expect(screen.queryByText(EMPTY_HERE)).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /10km以内で探す|栄周辺の/ }),
      ).not.toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: '条件をクリア' }),
      ).toBeInTheDocument();
    },
  );

  it('keeps the old text when a chosen spot is the origin', async () => {
    window.history.replaceState(null, '', `/?spot=${spotB.id}`);
    await startUnknown();
    await userEvent.type(screen.getByLabelText('スポット名・場所'), 'ぬぬぬ');
    await userEvent.click(listButton());
    expect(
      screen.getByText(`${spotB.name}から近い順 · 直線距離`),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: EMPTY_OTHER }),
    ).toBeInTheDocument();
    expect(screen.queryByText(EMPTY_HERE)).not.toBeInTheDocument();
  });
});

describe('the spots fail to load after the button opened the list small', () => {
  /** 読み込みを、テストが失敗させるまで待たせる（再試行は成功する） */
  async function startLoading() {
    let fail: () => void = () => undefined;
    vi.mocked(loadSpots).mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        fail = () => reject(new Error('offline'));
      }),
    );
    const geo = stubGeolocation();
    render(<App />);
    await waitFor(() => expect(geo.requests).toHaveLength(1));
    return {
      geo,
      failSpots: () =>
        act(async () => {
          fail();
          await Promise.resolve();
        }),
    };
  }
  const retry = () => screen.getByRole('button', { name: '再試行' });
  const grip = () =>
    screen.getByRole('button', { name: 'シートを拡大または縮小' });

  it('grows to half so that the retry button is visible, and keeps that size after the retry', async () => {
    const { geo, failSpots } = await startLoading();
    geo.arrive(NEAR);
    await pressLocate();
    expect(listSize()).toBe('peek');
    await failSpots();
    expect(listSize()).toBe('half');
    await userEvent.click(retry());
    expect(await screen.findAllByRole('article')).toHaveLength(3);
    expect(listSize()).toBe('half');
  });

  it('grows to half when the list opened on the arrival of the location', async () => {
    const { geo, failSpots } = await startLoading();
    await pressLocate();
    geo.arrive(NEAR);
    expect(listSize()).toBe('peek');
    await failSpots();
    expect(listSize()).toBe('half');
  });

  it('shows the failure in half even if the small list was closed before', async () => {
    const { geo, failSpots } = await startLoading();
    geo.arrive(NEAR);
    await pressLocate();
    await closeList();
    await failSpots();
    expect(listSize()).toBe('half');
    expect(retry()).toBeInTheDocument();
  });

  it('keeps the size the visitor chose', async () => {
    const { geo, failSpots } = await startLoading();
    geo.arrive(NEAR);
    await pressLocate();
    await userEvent.click(grip());
    await userEvent.click(grip());
    expect(listSize()).toBe('full');
    await failSpots();
    expect(listSize()).toBe('full');
  });

  it('opens in half when the button is pressed over a user post after the failure', async () => {
    stubSubmissions();
    const { geo, failSpots } = await startLoading();
    geo.arrive(NEAR);
    await failSpots();
    await userEvent.click(
      await screen.findByRole('button', {
        name: /投稿ベンチ（利用者の投稿）を選択/,
      }),
    );
    expect(listSize()).toBe('closed');
    await pressLocate();
    expect(listSize()).toBe('half');
    expect(retry()).toBeInTheDocument();
  });
});
