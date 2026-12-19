import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLayoutEffect } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import App from '../src/app/App';
import { loadSpots } from '../src/data/spotRepository';
import { spots } from './fixtures';

// 個別スポットを共有するURL（I-22）：/?spot=<スポットID> で詳細を開く、開閉をURLへ反映する、「共有」ボタン。

vi.mock('../src/data/spotRepository', () => ({ loadSpots: vi.fn() }));
/** App が地図へ渡した最新の値（起点・現在地・カメラを動かす回数） */
const mapMock = vi.hoisted(() => ({
  origin: null as { lat: number; lon: number } | null,
  userLocation: null as { lat: number; lon: number } | null,
  cameraKey: 0,
  /** 画面の更新（commit）の直後、後回しの effect が走る前に呼ばれる。順序のテストだけが使う */
  onCommitted: null as (() => void) | null,
  /** 地図を動かしたときの報告（「このエリアを検索」を出す）。起点のテストだけが使う */
  onViewportChange: null as ((viewport: Viewport) => void) | null,
}));
type Viewport = {
  center: { lat: number; lon: number };
  north: number;
  south: number;
  east: number;
  west: number;
};

// 地図の代わりに、ピンと同じ名前のボタンだけを出す
vi.mock('../src/components/map/MapView', () => ({
  default: function MapStub({
    results,
    origin,
    userLocation,
    cameraKey,
    onSelect,
    onViewportChange,
    submissions = [],
    onSelectSubmission,
  }: {
    results: { spot: { id: string; name: string } }[];
    origin: { lat: number; lon: number };
    userLocation: { lat: number; lon: number } | null;
    cameraKey: number;
    onSelect: (id: string) => void;
    onViewportChange: (viewport: Viewport) => void;
    submissions?: { id: string; name: string }[];
    onSelectSubmission?: (id: string) => void;
  }) {
    mapMock.origin = origin;
    mapMock.userLocation = userLocation;
    mapMock.cameraKey = cameraKey;
    mapMock.onViewportChange = onViewportChange;
    useLayoutEffect(() => {
      queueMicrotask(() => mapMock.onCommitted?.());
    });
    return (
      <>
        {userLocation && <span role="img" aria-label="現在地" />}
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
            onClick={() => onSelectSubmission?.(item.id)}
          >
            {item.name}（利用者の投稿）を選択
          </button>
        ))}
      </>
    );
  },
}));

const [spotA, spotB, spotC] = spots as [
  (typeof spots)[number],
  (typeof spots)[number],
  (typeof spots)[number],
];
const NOT_FOUND = '共有されたスポットが見つかりませんでした';
const COPIED = 'リンクをコピーしました';
const COPY_FAILED =
  'リンクをコピーできませんでした。アドレスバーのURLを共有してください';

function visit(path: string): void {
  window.history.replaceState(null, '', path);
}
function currentPath(): string {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}
function placeHeading(name: string) {
  return screen.findByRole('heading', { name, level: 2 });
}
async function ready() {
  return screen.findByRole('button', { name: /スポット一覧を開く（\d+件）/ });
}

/** 遠くの現在地（スポットから3kmより遠い、名古屋の範囲内）を返す位置情報 */
const FAR = { latitude: 34.95, longitude: 137.17 };
function position(coords: { latitude: number; longitude: number }) {
  return {
    coords: { ...coords, accuracy: 20 },
    timestamp: 0,
  } as GeolocationPosition;
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  mapMock.origin = null;
  mapMock.userLocation = null;
  mapMock.cameraKey = 0;
  mapMock.onCommitted = null;
  mapMock.onViewportChange = null;
  vi.mocked(loadSpots).mockReset();
  vi.mocked(loadSpots).mockResolvedValue({ schemaVersion: 1, spots });
});

it('opens the place details from /?spot=<id> without touching the search or filters', async () => {
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  expect(await placeHeading(spotB.name)).toBeInTheDocument();
  // peek で開く（詳細は展開しない）
  expect(screen.getByRole('button', { name: '詳細を見る' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  // 検索語を入れず、絞り込みも変えない
  expect(screen.getByLabelText('スポット名・場所')).toHaveValue('');
  expect(
    screen.getByRole('button', { name: 'スポット一覧を開く（3件）' }),
  ).toBeInTheDocument();
  // 地図をそのスポットへ動かす
  expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });
  expect(mapMock.cameraKey).toBeGreaterThan(0);
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);
});

it('opens a spot that is farther than the default radius from the default area', async () => {
  const far = {
    ...spotA,
    id: 'far-away',
    name: '架空テスト用の遠い場所',
    lat: 35.3,
  };
  vi.mocked(loadSpots).mockResolvedValue({
    schemaVersion: 1,
    spots: [...spots, far],
  });
  visit('/?spot=far-away');
  render(<App />);
  expect(await placeHeading(far.name)).toBeInTheDocument();
});

it.each([
  ['an unknown id', '/?spot=does-not-exist', 'does-not-exist'],
  ['a malformed value', '/?spot=%3Cscript%3E', '<script>'],
])(
  'falls back to the normal screen for %s, removes it from the URL and says so',
  async (_label, path, raw) => {
    visit(path);
    render(<App />);
    await ready();
    expect(await screen.findByRole('status')).toHaveTextContent(NOT_FOUND);
    expect(
      screen.queryByRole('button', { name: 'スポット詳細を閉じる' }),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(currentPath()).toBe('/'));
    // URLの値そのものは画面のどこにも描かない
    expect(document.body.textContent).not.toContain(raw);
    expect(document.body.innerHTML).not.toContain(raw);
    // 通常の画面として使える
    await userEvent.click(
      screen.getByRole('button', { name: /スポット一覧を開く/ }),
    );
    expect(screen.getAllByRole('article')).toHaveLength(3);
  },
);

it('keeps the spot in the URL while loading fails and opens it after a retry', async () => {
  vi.mocked(loadSpots)
    .mockReset()
    .mockRejectedValueOnce(new Error())
    .mockResolvedValue({ schemaVersion: 1, spots });
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await screen.findByRole('alert');
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '再試行' }));
  expect(await placeHeading(spotB.name)).toBeInTheDocument();
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);
});

it('does nothing when the URL has no spot', async () => {
  visit('/?utm_source=x#spot-map');
  render(<App />);
  await ready();
  expect(
    screen.queryByRole('button', { name: 'スポット詳細を閉じる' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(currentPath()).toBe('/?utm_source=x#spot-map');
});

it('writes the open spot to the URL and removes it on close, without adding history entries', async () => {
  visit('/?utm_source=x#spot-map');
  const replaceState = vi.spyOn(window.history, 'replaceState');
  const pushState = vi.spyOn(window.history, 'pushState');
  render(<App />);
  await ready();
  const before = window.history.length;

  // ピンから開く
  await userEvent.click(
    screen.getByRole('button', { name: `${spotA.name}を選択` }),
  );
  expect(currentPath()).toBe(`/?utm_source=x&spot=${spotA.id}#spot-map`);
  // 別のスポットへ切り替える
  await userEvent.click(
    screen.getByRole('button', { name: `${spotB.name}を選択` }),
  );
  expect(currentPath()).toBe(`/?utm_source=x&spot=${spotB.id}#spot-map`);
  // × で閉じる
  await userEvent.click(
    screen.getByRole('button', { name: 'スポット詳細を閉じる' }),
  );
  expect(currentPath()).toBe('/?utm_source=x#spot-map');

  // 一覧から開く → Escape で閉じる
  await userEvent.click(
    screen.getByRole('button', { name: /スポット一覧を開く/ }),
  );
  // 一覧を出している間は付けない
  expect(currentPath()).toBe('/?utm_source=x#spot-map');
  await userEvent.click(screen.getByRole('button', { name: spotC.name }));
  expect(currentPath()).toBe(`/?utm_source=x&spot=${spotC.id}#spot-map`);
  await userEvent.keyboard('{Escape}');
  expect(currentPath()).toBe('/?utm_source=x#spot-map');

  // 検索の候補から開く → 絞り込みの変更で閉じる
  await userEvent.type(screen.getByLabelText('スポット名・場所'), 'カフェ');
  await userEvent.click(
    await screen.findByRole('option', { name: new RegExp(spotB.name) }),
  );
  expect(currentPath()).toBe(`/?utm_source=x&spot=${spotB.id}#spot-map`);
  await userEvent.clear(screen.getByLabelText('スポット名・場所'));
  expect(
    screen.queryByRole('button', { name: 'スポット詳細を閉じる' }),
  ).not.toBeInTheDocument();
  expect(currentPath()).toBe('/?utm_source=x#spot-map');

  expect(pushState).not.toHaveBeenCalled();
  expect(replaceState).toHaveBeenCalled();
  expect(window.history.length).toBe(before);
});

it('follows the URL on back and forward', async () => {
  render(<App />);
  await ready();
  // 進む・戻るで spot の付いたURLになった
  act(() => {
    visit(`/?spot=${spotB.id}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(await placeHeading(spotB.name)).toBeInTheDocument();
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);
  // spot の無いURLになったら詳細を閉じる
  act(() => {
    visit('/');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(
    screen.queryByRole('button', { name: 'スポット詳細を閉じる' }),
  ).not.toBeInTheDocument();
  expect(currentPath()).toBe('/');
  // 無いスポットのURLになったら、開かずに spot を外して知らせる
  act(() => {
    visit('/?spot=does-not-exist');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(await screen.findByRole('status')).toHaveTextContent(NOT_FOUND);
  expect(currentPath()).toBe('/');
});

it('keeps the linked details open when the current location is far away, and writes no coordinates', async () => {
  let located: PositionCallback | null = null;
  let watched: PositionCallback | null = null;
  vi.stubGlobal('navigator', {
    geolocation: {
      getCurrentPosition: (success: PositionCallback) => {
        located = success;
      },
      watchPosition: (success: PositionCallback) => {
        watched = success;
        return 1;
      },
      clearWatch: () => undefined,
    },
  });
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  expect(await placeHeading(spotB.name)).toBeInTheDocument();

  // 最初の現在地（ふだんは起点とカメラを現在地へ移し、選択を外す）
  const cameraBefore = mapMock.cameraKey;
  act(() => located?.(position(FAR)));
  expect(
    screen.getByRole('heading', { name: spotB.name, level: 2 }),
  ).toBeInTheDocument();
  expect(mapMock.userLocation).toMatchObject({ lat: 34.95, lon: 137.17 });
  expect(screen.getByRole('img', { name: '現在地' })).toBeInTheDocument();
  expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });
  expect(mapMock.cameraKey).toBe(cameraBefore);
  // 徒歩の目安は現在地から測って出す
  expect(screen.getByText(/徒歩約\d+分/)).toBeInTheDocument();

  // 現在地の更新の後も出たまま
  act(() => watched?.(position({ latitude: 34.951, longitude: 137.171 })));
  expect(
    screen.getByRole('heading', { name: spotB.name, level: 2 }),
  ).toBeInTheDocument();
  expect(mapMock.userLocation).toMatchObject({ lat: 34.951, lon: 137.171 });

  // URLとストレージに現在地の数値を書かない
  const stored = JSON.stringify([
    window.location.href,
    { ...window.localStorage },
    { ...window.sessionStorage },
  ]);
  for (const value of ['34.95', '137.17']) expect(stored).not.toContain(value);
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);

  // 詳細を閉じても、起点はそのスポットのまま（現在地の更新で勝手に現在地へ移さない）。
  // 現在地の印だけが新しい値になる
  await userEvent.click(
    screen.getByRole('button', { name: 'スポット詳細を閉じる' }),
  );
  act(() => watched?.(position(FAR)));
  expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });
  expect(mapMock.userLocation).toMatchObject({ lat: 34.95, lon: 137.17 });
  expect(mapMock.cameraKey).toBe(cameraBefore);
  await userEvent.click(
    screen.getByRole('button', { name: /スポット一覧を開く/ }),
  );
  expect(
    screen.getByText(`${spotB.name}から近い順 · 直線距離`),
  ).toBeInTheDocument();
  for (const value of ['34.95', '137.17'])
    expect(urlAndStorage()).not.toContain(value);
});

it('still follows the current location for a spot opened from a pin', async () => {
  let located: PositionCallback | null = null;
  vi.stubGlobal('navigator', {
    geolocation: {
      getCurrentPosition: (success: PositionCallback) => {
        located = success;
      },
      watchPosition: () => 1,
      clearWatch: () => undefined,
    },
  });
  render(<App />);
  await ready();
  await userEvent.click(
    screen.getByRole('button', { name: `${spotA.name}を選択` }),
  );
  expect(await placeHeading(spotA.name)).toBeInTheDocument();
  // 共有URL以外の経路は今までどおり：最初の現在地で起点が移り、選択が外れる
  act(() => located?.(position(FAR)));
  expect(mapMock.origin).toEqual({ lat: 34.95, lon: 137.17 });
  expect(
    screen.queryByRole('button', { name: 'スポット詳細を閉じる' }),
  ).not.toBeInTheDocument();
  expect(currentPath()).toBe('/');
});

it('copies only <origin>/?spot=<id> when the share sheet is not available', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  visit(`/?utm_source=x&spot=${spotB.id}#spot-map`);
  render(<App />);
  await placeHeading(spotB.name);
  const share = screen.getByRole('button', { name: '共有' });
  // キーボードで押せる
  share.focus();
  await userEvent.keyboard('{Enter}');
  expect(await screen.findByRole('status')).toHaveTextContent(COPIED);
  expect(writeText).toHaveBeenCalledTimes(1);
  expect(writeText).toHaveBeenCalledWith(
    `${window.location.origin}/?spot=${spotB.id}`,
  );
});

it('opens the share sheet with the spot name and URL, and stays quiet when the visitor cancels', async () => {
  const share = vi
    .fn()
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new DOMException('cancelled', 'AbortError'));
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { share, clipboard: { writeText } });
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await placeHeading(spotB.name);
  await userEvent.click(screen.getByRole('button', { name: '共有' }));
  expect(share).toHaveBeenCalledTimes(1);
  // 共有するのはスポット名とURLだけ
  expect(share).toHaveBeenCalledWith({
    title: spotB.name,
    url: `${window.location.origin}/?spot=${spotB.id}`,
  });
  // やめたときは何も出さず、コピーもしない
  await userEvent.click(screen.getByRole('button', { name: '共有' }));
  expect(share).toHaveBeenCalledTimes(2);
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(writeText).not.toHaveBeenCalled();
});

it('says the link could not be copied when neither sharing nor the clipboard works', async () => {
  vi.stubGlobal('navigator', {});
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await placeHeading(spotB.name);
  await userEvent.click(screen.getByRole('button', { name: '共有' }));
  expect(await screen.findByRole('status')).toHaveTextContent(COPY_FAILED);
  // 画面は壊れない
  expect(
    screen.getByRole('heading', { name: spotB.name, level: 2 }),
  ).toBeInTheDocument();

  // クリップボードへの書き込みを断られたときも同じ
  await userEvent.click(screen.getByRole('button', { name: '通知を閉じる' }));
  vi.stubGlobal('navigator', {
    clipboard: {
      writeText: vi.fn().mockRejectedValue(new Error('denied')),
    },
  });
  await userEvent.click(screen.getByRole('button', { name: '共有' }));
  expect(await screen.findByRole('status')).toHaveTextContent(COPY_FAILED);
});

// ---- ここから下はテスト役の追加分（完了条件 1・6・9・12・13 の補強） ----

/** 呼び出し側から現在地を届けられる位置情報。届ける順序をテストで決める */
function stubGeolocation(extra: Record<string, unknown> = {}) {
  const handlers: {
    located: PositionCallback | null;
    watched: PositionCallback | null;
  } = { located: null, watched: null };
  vi.stubGlobal('navigator', {
    ...extra,
    geolocation: {
      getCurrentPosition: (success: PositionCallback) => {
        handlers.located = success;
      },
      watchPosition: (success: PositionCallback) => {
        handlers.watched = success;
        return 1;
      },
      clearWatch: () => undefined,
    },
  });
  return handlers;
}

/** URL と両方のストレージの中身を1つの文字列にする */
function urlAndStorage(): string {
  return JSON.stringify([
    window.location.href,
    { ...window.localStorage },
    { ...window.sessionStorage },
  ]);
}

it('leaves the filter count at zero when opened from a shared URL', async () => {
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await placeHeading(spotB.name);
  // 絞り込みの件数が付くと「検索条件を開く（N件を指定中）」になる
  const toggle = screen.getByRole('button', { name: /^検索条件を開く/ });
  expect(toggle).toHaveAttribute('aria-label', '検索条件を開く');
  expect(screen.queryByText(/件を指定中/)).not.toBeInTheDocument();
  expect(screen.getByLabelText('スポット名・場所')).toHaveValue('');
});

it('keeps the linked details open when the first location arrives right after the details open', async () => {
  // スポットの読み込みが終わるのと同じ区切りで、最初の現在地が届く
  const geo = stubGeolocation();
  let resolveSpots: (value: {
    schemaVersion: 1;
    spots: typeof spots;
  }) => void = () => undefined;
  vi.mocked(loadSpots)
    .mockReset()
    .mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSpots = resolve as typeof resolveSpots;
        }),
    );
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await waitFor(() => expect(geo.located).not.toBeNull());
  await act(async () => {
    resolveSpots({ schemaVersion: 1, spots });
    // 読み込みの結果が state に入るまで待ち、描き直しを挟まずに現在地を届ける
    await Promise.resolve();
    await Promise.resolve();
    geo.located?.(position(FAR));
  });
  expect(await placeHeading(spotB.name)).toBeInTheDocument();
  expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });
  expect(mapMock.userLocation).toMatchObject({ lat: 34.95, lon: 137.17 });
  // その後の更新でも出たまま
  act(() => geo.watched?.(position({ latitude: 34.951, longitude: 137.171 })));
  expect(
    screen.getByRole('heading', { name: spotB.name, level: 2 }),
  ).toBeInTheDocument();
  expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);
});

it('opens the linked details when the first location arrived before the spots loaded', async () => {
  const geo = stubGeolocation();
  let resolveSpots: (value: {
    schemaVersion: 1;
    spots: typeof spots;
  }) => void = () => undefined;
  vi.mocked(loadSpots)
    .mockReset()
    .mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSpots = resolve as typeof resolveSpots;
        }),
    );
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await waitFor(() => expect(geo.located).not.toBeNull());
  // 読み込み中に最初の現在地（遠い）が届く
  act(() => geo.located?.(position(FAR)));
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);
  await act(async () => {
    resolveSpots({ schemaVersion: 1, spots });
    await Promise.resolve();
  });
  expect(await placeHeading(spotB.name)).toBeInTheDocument();
  expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });
  // 現在地の更新の後も出たまま
  await waitFor(() => expect(geo.watched).not.toBeNull());
  act(() => geo.watched?.(position({ latitude: 34.951, longitude: 137.171 })));
  expect(
    screen.getByRole('heading', { name: spotB.name, level: 2 }),
  ).toBeInTheDocument();
  expect(screen.getByRole('img', { name: '現在地' })).toBeInTheDocument();
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);
});

it('keeps the linked details open when the first location arrives between the commit that opens them and the deferred effects', async () => {
  // 詳細を開いた画面の更新の直後（後回しの effect がまだ走っていない間）に、最初の現在地が届く。
  // 現在地のコールバックが古い値を見ていると、ここで詳細が閉じる。
  const geo = stubGeolocation();
  let fired = false;
  mapMock.onCommitted = () => {
    if (fired || !geo.located) return;
    if (mapMock.origin?.lat !== spotB.lat || mapMock.origin.lon !== spotB.lon)
      return;
    fired = true;
    geo.located(position(FAR));
  };
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await waitFor(() => expect(fired).toBe(true));
  await waitFor(() =>
    expect(mapMock.userLocation).toMatchObject({ lat: 34.95, lon: 137.17 }),
  );
  expect(
    screen.getByRole('heading', { name: spotB.name, level: 2 }),
  ).toBeInTheDocument();
  expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);
});

it('keeps the expanded linked details open across location updates', async () => {
  const geo = stubGeolocation();
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await placeHeading(spotB.name);
  await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));
  act(() => geo.located?.(position(FAR)));
  act(() => geo.watched?.(position({ latitude: 34.951, longitude: 137.171 })));
  expect(
    screen.getByRole('heading', { name: spotB.name, level: 2 }),
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '共有' })).toBeInTheDocument();
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);
});

it('shares only the spot name and URL while the current location is known', async () => {
  const share = vi.fn().mockResolvedValue(undefined);
  const geo = stubGeolocation({ share });
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await placeHeading(spotB.name);
  act(() => geo.located?.(position(FAR)));
  await userEvent.click(screen.getByRole('button', { name: '共有' }));
  expect(share).toHaveBeenCalledTimes(1);
  const payload = share.mock.calls[0]?.[0] as Record<string, unknown>;
  // 文（text）やファイルを足さない。名前とURLだけ
  expect(Object.keys(payload).sort()).toEqual(['title', 'url']);
  const shared = new URL(String(payload.url));
  expect([...shared.searchParams.keys()]).toEqual(['spot']);
  expect(shared.hash).toBe('');
  const text = JSON.stringify(payload);
  for (const value of [
    '34.95',
    '137.17',
    String(spotB.lat),
    String(spotB.lon),
    'token',
    'admin',
  ])
    expect(text).not.toContain(value);
});

it('copies a URL without coordinates while the current location is known', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  const geo = stubGeolocation({ clipboard: { writeText } });
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await placeHeading(spotB.name);
  act(() => geo.located?.(position(FAR)));
  await userEvent.click(screen.getByRole('button', { name: '共有' }));
  expect(await screen.findByRole('status')).toHaveTextContent(COPIED);
  expect(writeText.mock.calls).toEqual([
    [`${window.location.origin}/?spot=${spotB.id}`],
  ]);
});

it('writes only the spot id to the URL and no coordinates to storage, whichever way the spot is opened', async () => {
  const geo = stubGeolocation();
  render(<App />);
  await ready();
  // 近くの現在地（スポットが結果に残る）
  const NEAR = { latitude: 35.1711, longitude: 136.9086 };
  act(() => geo.located?.(position(NEAR)));
  const forbidden = [
    '35.1711',
    '136.9086',
    String(spotA.lat),
    String(spotB.lat),
    String(spotC.lat),
    String(spotA.lon),
    'token',
    'Bearer',
  ];
  const expectClean = (id: string): void => {
    const url = new URL(window.location.href);
    expect([...url.searchParams.entries()]).toEqual([['spot', id]]);
    expect(url.hash).toBe('');
    const all = urlAndStorage();
    for (const value of forbidden) expect(all).not.toContain(value);
  };

  // ピン
  await userEvent.click(
    screen.getByRole('button', { name: `${spotA.name}を選択` }),
  );
  await placeHeading(spotA.name);
  expectClean(spotA.id);
  // 保存しても、端末に入るのはIDだけ
  await userEvent.click(screen.getByRole('button', { name: '保存' }));
  expectClean(spotA.id);
  await userEvent.click(
    screen.getByRole('button', { name: 'スポット詳細を閉じる' }),
  );

  // 一覧
  await userEvent.click(
    screen.getByRole('button', { name: /スポット一覧を開く/ }),
  );
  await userEvent.click(screen.getByRole('button', { name: spotB.name }));
  await placeHeading(spotB.name);
  expectClean(spotB.id);
  await userEvent.click(
    screen.getByRole('button', { name: 'スポット詳細を閉じる' }),
  );

  // 検索の候補
  await userEvent.type(screen.getByLabelText('スポット名・場所'), '施設');
  await userEvent.click(
    await screen.findByRole('option', { name: new RegExp(spotC.name) }),
  );
  await placeHeading(spotC.name);
  expectClean(spotC.id);
});

it('does not grow history.length when spots are opened from a pin, the list and a suggestion', async () => {
  render(<App />);
  await ready();
  const before = window.history.length;
  const lengths: number[] = [];

  await userEvent.click(
    screen.getByRole('button', { name: `${spotA.name}を選択` }),
  );
  expect(currentPath()).toBe(`/?spot=${spotA.id}`);
  lengths.push(window.history.length);
  await userEvent.click(
    screen.getByRole('button', { name: 'スポット詳細を閉じる' }),
  );
  expect(currentPath()).toBe('/');
  lengths.push(window.history.length);

  await userEvent.click(
    screen.getByRole('button', { name: /スポット一覧を開く/ }),
  );
  await userEvent.click(screen.getByRole('button', { name: spotB.name }));
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);
  lengths.push(window.history.length);
  await userEvent.keyboard('{Escape}');
  expect(currentPath()).toBe('/');
  lengths.push(window.history.length);

  await userEvent.type(screen.getByLabelText('スポット名・場所'), '施設');
  await userEvent.click(
    await screen.findByRole('option', { name: new RegExp(spotC.name) }),
  );
  expect(currentPath()).toBe(`/?spot=${spotC.id}`);
  lengths.push(window.history.length);

  expect(lengths).toEqual(lengths.map(() => before));
});

it('says the link could not be copied when the share sheet fails and there is no clipboard', async () => {
  const share = vi
    .fn()
    .mockRejectedValue(new DOMException('blocked', 'NotAllowedError'));
  vi.stubGlobal('navigator', { share });
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await placeHeading(spotB.name);
  await userEvent.click(screen.getByRole('button', { name: '共有' }));
  expect(await screen.findByRole('status')).toHaveTextContent(COPY_FAILED);
  expect(share).toHaveBeenCalledTimes(1);
  // 画面は壊れず、詳細もURLもそのまま
  expect(
    screen.getByRole('heading', { name: spotB.name, level: 2 }),
  ).toBeInTheDocument();
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);
  // 知らせを閉じて、もう一度押せる
  await userEvent.click(screen.getByRole('button', { name: '通知を閉じる' }));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '共有' }));
  expect(await screen.findByRole('status')).toHaveTextContent(COPY_FAILED);
});

it('says the link could not be copied when the clipboard throws synchronously', async () => {
  vi.stubGlobal('navigator', {
    clipboard: {
      writeText: () => {
        throw new Error('no permission');
      },
    },
  });
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await placeHeading(spotB.name);
  await userEvent.click(screen.getByRole('button', { name: '共有' }));
  expect(await screen.findByRole('status')).toHaveTextContent(COPY_FAILED);
  expect(
    screen.getByRole('heading', { name: spotB.name, level: 2 }),
  ).toBeInTheDocument();
});

it('does not put a user post in the URL', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      return Promise.resolve(
        url.includes('/api/submissions')
          ? Response.json({
              submissions: [
                {
                  id: '11111111-1111-4111-8111-111111111111',
                  name: '架空テスト用の投稿ベンチ',
                  category: 'rest',
                  lat: 35.1702,
                  lon: 136.9092,
                  cost: 'unknown',
                  note: 'テスト用の目印',
                  authorName: 'のだ',
                },
              ],
            })
          : new Response('', { status: 404 }),
      );
    }),
  );
  render(<App />);
  await ready();
  await userEvent.click(
    await screen.findByRole('button', {
      name: '架空テスト用の投稿ベンチ（利用者の投稿）を選択',
    }),
  );
  expect(
    await screen.findByRole('heading', { name: '架空テスト用の投稿ベンチ' }),
  ).toBeInTheDocument();
  expect(currentPath()).toBe('/');
  // 投稿のパネルに「共有」は無い
  expect(
    screen.queryByRole('button', { name: '共有' }),
  ).not.toBeInTheDocument();
});

// ---- ここから下はレビュー指摘への対応分（ページ内リンクの popstate、絞り込み中の popstate、二度押し） ----

/** 「地図へスキップ」などのページ内リンクを押したときと同じく、ハッシュだけが変わって popstate が届く */
function followInPageLink(hash: string): void {
  act(() => {
    visit(`${window.location.pathname}${window.location.search}${hash}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
}

it('keeps the expanded details, the origin and location following when an in-page link fires popstate', async () => {
  const geo = stubGeolocation();
  render(<App />);
  await ready();
  // ピンから開いて展開する
  await userEvent.click(
    screen.getByRole('button', { name: `${spotA.name}を選択` }),
  );
  await placeHeading(spotA.name);
  await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));
  const toggle = screen.getByRole('button', { name: '詳細を閉じる' });
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const originBefore = mapMock.origin;
  const cameraBefore = mapMock.cameraKey;

  followInPageLink('#spot-map');

  // 展開は保たれ、起点もカメラも動かない
  expect(screen.getByRole('button', { name: '詳細を閉じる' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  expect(
    screen.getByRole('heading', { name: spotA.name, level: 2 }),
  ).toBeInTheDocument();
  expect(mapMock.origin).toEqual(originBefore);
  expect(mapMock.origin).not.toEqual({ lat: spotA.lat, lon: spotA.lon });
  expect(mapMock.cameraKey).toBe(cameraBefore);
  expect(currentPath()).toBe(`/?spot=${spotA.id}#spot-map`);

  // 共有URLで開いた扱いにならない：最初の現在地で、今までどおり起点が移り選択が外れる
  act(() => geo.located?.(position(FAR)));
  expect(mapMock.origin).toEqual({ lat: 34.95, lon: 137.17 });
  expect(
    screen.queryByRole('button', { name: 'スポット詳細を閉じる' }),
  ).not.toBeInTheDocument();
});

it('keeps the expanded linked details when an in-page link fires popstate', async () => {
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await placeHeading(spotB.name);
  await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));
  const cameraBefore = mapMock.cameraKey;

  followInPageLink('#spot-map');

  expect(screen.getByRole('button', { name: '詳細を閉じる' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  expect(mapMock.cameraKey).toBe(cameraBefore);
  expect(currentPath()).toBe(`/?spot=${spotB.id}#spot-map`);
});

it('does not open a spot that the current filters hide on back and forward, and keeps following the location', async () => {
  const geo = stubGeolocation();
  render(<App />);
  await ready();
  // スポットAだけが残る絞り込み
  const search = screen.getByLabelText('スポット名・場所');
  await userEvent.type(search, '休憩場所A');
  expect(
    screen.getByRole('button', { name: 'スポット一覧を開く（1件）' }),
  ).toBeInTheDocument();
  const originBefore = mapMock.origin;
  const cameraBefore = mapMock.cameraKey;

  // 戻る・進むで、絞り込みで結果に無いスポットBのURLになった
  act(() => {
    visit(`/?spot=${spotB.id}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(
    screen.queryByRole('button', { name: 'スポット詳細を閉じる' }),
  ).not.toBeInTheDocument();
  await waitFor(() => expect(currentPath()).toBe('/'));
  // 絞り込みは変えず、起点もカメラも動かさず、「見つかりませんでした」も出さない
  expect(search).toHaveValue('休憩場所A');
  expect(mapMock.origin).toEqual(originBefore);
  expect(mapMock.cameraKey).toBe(cameraBefore);
  expect(screen.queryByText(NOT_FOUND)).not.toBeInTheDocument();

  // 現在地が届けば、今までどおり起点が現在地へ移る
  act(() => geo.located?.(position(FAR)));
  expect(mapMock.origin).toEqual({ lat: 34.95, lon: 137.17 });
});

it('closes the open details when back or forward leads to a spot that the current filters hide', async () => {
  render(<App />);
  await ready();
  await userEvent.type(screen.getByLabelText('スポット名・場所'), '休憩場所A');
  await userEvent.click(
    screen.getByRole('button', { name: `${spotA.name}を選択` }),
  );
  await placeHeading(spotA.name);
  expect(currentPath()).toBe(`/?spot=${spotA.id}`);

  act(() => {
    visit(`/?spot=${spotB.id}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  expect(
    screen.queryByRole('button', { name: 'スポット詳細を閉じる' }),
  ).not.toBeInTheDocument();
  await waitFor(() => expect(currentPath()).toBe('/'));
});

it('stays quiet when the share button is pressed again while the share sheet is open', async () => {
  const share = vi
    .fn()
    .mockRejectedValue(new DOMException('busy', 'InvalidStateError'));
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { share, clipboard: { writeText } });
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await placeHeading(spotB.name);
  await userEvent.click(screen.getByRole('button', { name: '共有' }));
  expect(share).toHaveBeenCalledTimes(1);
  await act(async () => {
    await Promise.resolve();
  });
  // シートの裏でコピーせず、知らせも出さない
  expect(writeText).not.toHaveBeenCalled();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

// ---- ここから下はテスト役の追加分（指摘対応の再検証：ページ内リンクの後の操作、絞り込みを外した後、二度押しの順序） ----

/** 「戻る」「進む」で、そのURLの履歴へ移ったときと同じく popstate が届く */
function traverseTo(path: string): void {
  act(() => {
    visit(path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
}

/** スポットが結果に残る、近くの現在地 */
const NEAR = { latitude: 35.1711, longitude: 136.9086 };

it('keeps moving the origin on location updates for a pin-opened spot after an in-page link', async () => {
  const geo = stubGeolocation();
  render(<App />);
  await ready();
  await waitFor(() => expect(geo.located).not.toBeNull());
  act(() => geo.located?.(position(NEAR)));
  expect(mapMock.origin).toEqual({ lat: 35.1711, lon: 136.9086 });
  await waitFor(() => expect(geo.watched).not.toBeNull());

  await userEvent.click(
    screen.getByRole('button', { name: `${spotA.name}を選択` }),
  );
  await placeHeading(spotA.name);
  await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));
  const cameraBefore = mapMock.cameraKey;

  followInPageLink('#spot-map');
  expect(mapMock.origin).toEqual({ lat: 35.1711, lon: 136.9086 });

  // 現在地の更新で、今までどおり起点が移る（追従は止まらない）。詳細と展開はそのまま
  act(() =>
    geo.watched?.(position({ latitude: 35.1713, longitude: 136.9088 })),
  );
  expect(mapMock.origin).toEqual({ lat: 35.1713, lon: 136.9088 });
  expect(mapMock.userLocation).toMatchObject({ lat: 35.1713, lon: 136.9088 });
  act(() => geo.watched?.(position({ latitude: 35.1715, longitude: 136.909 })));
  expect(mapMock.origin).toEqual({ lat: 35.1715, lon: 136.909 });
  expect(mapMock.cameraKey).toBe(cameraBefore);
  expect(
    screen.getByRole('heading', { name: spotA.name, level: 2 }),
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '詳細を閉じる' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  expect(currentPath()).toBe(`/?spot=${spotA.id}#spot-map`);
  // 現在地の数値はURLにもストレージにも入らない
  for (const value of ['35.1711', '35.1713', '35.1715', '136.908', '136.909'])
    expect(urlAndStorage()).not.toContain(value);
});

it('closes, switches and follows back and forward normally after an in-page link', async () => {
  const pushState = vi.spyOn(window.history, 'pushState');
  render(<App />);
  await ready();
  await userEvent.click(
    screen.getByRole('button', { name: `${spotA.name}を選択` }),
  );
  await placeHeading(spotA.name);
  await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));
  followInPageLink('#spot-map');
  expect(currentPath()).toBe(`/?spot=${spotA.id}#spot-map`);

  // × で閉じると spot だけが消える（ハッシュは残る）
  await userEvent.click(
    screen.getByRole('button', { name: 'スポット詳細を閉じる' }),
  );
  expect(
    screen.queryByRole('heading', { name: spotA.name, level: 2 }),
  ).not.toBeInTheDocument();
  expect(currentPath()).toBe('/#spot-map');

  // 別のスポットを開くと、そのIDになる
  await userEvent.click(
    screen.getByRole('button', { name: `${spotB.name}を選択` }),
  );
  await placeHeading(spotB.name);
  expect(currentPath()).toBe(`/?spot=${spotB.id}#spot-map`);
  await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));

  // 同じスポットのまま、ほかのクエリだけが違う履歴へ移っても、展開は保たれURLもそのまま
  traverseTo(`/?utm_source=x&spot=${spotB.id}`);
  expect(screen.getByRole('button', { name: '詳細を閉じる' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  expect(currentPath()).toBe(`/?utm_source=x&spot=${spotB.id}`);

  // 戻る：スキップリンクを押す前の履歴（スポットA）
  traverseTo(`/?spot=${spotA.id}`);
  expect(await placeHeading(spotA.name)).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: spotB.name, level: 2 }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '詳細を見る' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  expect(currentPath()).toBe(`/?spot=${spotA.id}`);

  // 進む：スポットB
  traverseTo(`/?spot=${spotB.id}#spot-map`);
  expect(await placeHeading(spotB.name)).toBeInTheDocument();
  expect(currentPath()).toBe(`/?spot=${spotB.id}#spot-map`);

  // spot の無い履歴へ移ると閉じる
  traverseTo('/#spot-map');
  expect(
    screen.queryByRole('button', { name: 'スポット詳細を閉じる' }),
  ).not.toBeInTheDocument();
  expect(currentPath()).toBe('/#spot-map');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(pushState).not.toHaveBeenCalled();
});

it('keeps the linked details open across location updates after an in-page link', async () => {
  const geo = stubGeolocation();
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await placeHeading(spotB.name);
  await userEvent.click(screen.getByRole('button', { name: '詳細を見る' }));
  await waitFor(() => expect(geo.located).not.toBeNull());

  followInPageLink('#spot-map');

  // 共有URLで開いた扱いのまま：遠い現在地が届いても、起点は動かず詳細も閉じない
  act(() => geo.located?.(position(FAR)));
  await waitFor(() => expect(geo.watched).not.toBeNull());
  act(() => geo.watched?.(position({ latitude: 34.951, longitude: 137.171 })));
  expect(
    screen.getByRole('heading', { name: spotB.name, level: 2 }),
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '詳細を閉じる' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });
  expect(mapMock.userLocation).toMatchObject({ lat: 34.951, lon: 137.171 });
  expect(screen.getByRole('img', { name: '現在地' })).toBeInTheDocument();
  expect(currentPath()).toBe(`/?spot=${spotB.id}#spot-map`);
  for (const value of ['34.95', '137.17'])
    expect(urlAndStorage()).not.toContain(value);
});

it('opens the same spot normally once the filter that hid it is cleared', async () => {
  const geo = stubGeolocation();
  render(<App />);
  await ready();
  const search = screen.getByLabelText('スポット名・場所');
  await userEvent.type(search, '休憩場所A');
  traverseTo(`/?spot=${spotB.id}`);
  await waitFor(() => expect(currentPath()).toBe('/'));
  expect(
    screen.queryByRole('button', { name: 'スポット詳細を閉じる' }),
  ).not.toBeInTheDocument();

  // 絞り込みを外すと、3件に戻り、同じスポットをピンから普通に開ける
  await userEvent.clear(search);
  expect(
    screen.getByRole('button', { name: 'スポット一覧を開く（3件）' }),
  ).toBeInTheDocument();
  expect(currentPath()).toBe('/');
  await userEvent.click(
    screen.getByRole('button', { name: `${spotB.name}を選択` }),
  );
  expect(await placeHeading(spotB.name)).toBeInTheDocument();
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);

  // 共有URLで開いた扱いは残っていない：最初の現在地で起点が移り、選択が外れる
  act(() => geo.located?.(position(FAR)));
  expect(mapMock.origin).toEqual({ lat: 34.95, lon: 137.17 });
  expect(
    screen.queryByRole('button', { name: 'スポット詳細を閉じる' }),
  ).not.toBeInTheDocument();
  expect(currentPath()).toBe('/');
});

it('opens the spot on back and forward once the filter that hid it is cleared', async () => {
  render(<App />);
  await ready();
  const search = screen.getByLabelText('スポット名・場所');
  await userEvent.type(search, '休憩場所A');
  traverseTo(`/?spot=${spotB.id}`);
  await waitFor(() => expect(currentPath()).toBe('/'));
  await userEvent.clear(search);

  traverseTo(`/?spot=${spotB.id}`);
  expect(await placeHeading(spotB.name)).toBeInTheDocument();
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);
  expect(search).toHaveValue('');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('leaves the result list open when back or forward leads to a spot that the current filters hide', async () => {
  render(<App />);
  await ready();
  const search = screen.getByLabelText('スポット名・場所');
  await userEvent.type(search, '休憩場所A');
  await userEvent.click(
    screen.getByRole('button', { name: /スポット一覧を開く/ }),
  );
  expect(screen.getAllByRole('article')).toHaveLength(1);

  traverseTo(`/?utm_source=x&spot=${spotB.id}#spot-map`);
  // spot だけを外し、ほかのクエリとハッシュは残す。一覧と絞り込みはそのまま
  await waitFor(() => expect(currentPath()).toBe('/?utm_source=x#spot-map'));
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(search).toHaveValue('休憩場所A');
  expect(
    screen.queryByRole('button', { name: 'スポット詳細を閉じる' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('shows nothing for a second press while the first share sheet is still open, and still copies after other failures', async () => {
  let finishFirst: () => void = () => undefined;
  const share = vi
    .fn()
    // 1回目：共有シートが開いたまま
    .mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishFirst = resolve;
        }),
    )
    // 2回目：開いている間の二度押し
    .mockRejectedValueOnce(new DOMException('busy', 'InvalidStateError'))
    // 3回目：ほかの理由の失敗（コピーへ進む）
    .mockRejectedValueOnce(new DOMException('blocked', 'NotAllowedError'));
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { share, clipboard: { writeText } });
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await placeHeading(spotB.name);
  const button = screen.getByRole('button', { name: '共有' });

  await userEvent.click(button);
  await userEvent.click(button);
  expect(share).toHaveBeenCalledTimes(2);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(writeText).not.toHaveBeenCalled();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();

  // 1回目の共有が終わっても何も出ない
  await act(async () => {
    finishFirst();
    await Promise.resolve();
  });
  expect(writeText).not.toHaveBeenCalled();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(
    screen.getByRole('heading', { name: spotB.name, level: 2 }),
  ).toBeInTheDocument();
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);

  // 二度押し・やめた以外の失敗は、今までどおりコピーへ進む
  await userEvent.click(button);
  expect(await screen.findByRole('status')).toHaveTextContent(COPIED);
  expect(writeText.mock.calls).toEqual([
    [`${window.location.origin}/?spot=${spotB.id}`],
  ]);
});

// ---- ここから下は、起点（検索の中心）の種類「スポット」と、現在地の更新・再試行の動き（2026-12-07） ----

const NOT_MATCHING =
  '共有されたスポットは、いまの検索条件に合わないため表示していません';
const heading = (name: string) => `${name}から近い順 · 直線距離`;

/** 右下の現在地ボタン。押すと、近い順の一覧が開く（2026-12-19） */
const locateButton = () =>
  document.querySelector<HTMLElement>('[data-locate-button]')!;
async function openList(): Promise<void> {
  await userEvent.click(
    screen.getByRole('button', { name: /スポット一覧を開く/ }),
  );
}
/** 検索条件を開いて、「検索する地域」の選択欄を返す */
async function areaSelect(): Promise<HTMLSelectElement> {
  await userEvent.click(
    screen.getByRole('button', { name: /^検索条件を開く/ }),
  );
  return screen.getByLabelText('検索する地域');
}
function optionLabels(select: HTMLSelectElement): string[] {
  return Array.from(select.options).map((option) => option.textContent ?? '');
}
/** URL のクエリが spot だけで、URL とストレージに座標の数字が無い */
function expectNoCoordinates(values: string[]): void {
  const keys = [...new URL(window.location.href).searchParams.keys()];
  expect(keys.filter((key) => key !== 'spot')).toEqual([]);
  for (const value of values) expect(urlAndStorage()).not.toContain(value);
}

it('names the linked spot as the origin in the list heading and the area select', async () => {
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await placeHeading(spotB.name);
  await openList();
  expect(screen.getByText(heading(spotB.name))).toBeInTheDocument();
  expect(screen.queryByText(/栄から近い順/)).not.toBeInTheDocument();

  const select = await areaSelect();
  expect(select).toHaveValue('spot');
  expect(optionLabels(select)).toContain('選んだスポット');
  // 地域を選ぶと、その地域が起点になり「選んだスポット」は消える
  await userEvent.selectOptions(select, 'yaba');
  expect(screen.getByText(heading('矢場町'))).toBeInTheDocument();
  expect(select).toHaveValue('yaba');
  expect(optionLabels(select)).not.toContain('選んだスポット');
});

it('names the spot chosen from a suggestion as the origin', async () => {
  render(<App />);
  await ready();
  await userEvent.type(screen.getByLabelText('スポット名・場所'), 'カフェ');
  await userEvent.click(
    await screen.findByRole('option', { name: new RegExp(spotB.name) }),
  );
  await placeHeading(spotB.name);
  expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });
  await openList();
  expect(screen.getByText(heading(spotB.name))).toBeInTheDocument();
  expect(screen.queryByText(/栄から近い順/)).not.toBeInTheDocument();
  const select = await areaSelect();
  expect(select).toHaveValue('spot');
  await userEvent.selectOptions(select, 'yaba');
  expect(screen.getByText(heading('矢場町'))).toBeInTheDocument();
  expect(optionLabels(select)).not.toContain('選んだスポット');
});

it('names the spot chosen from the saved places as the origin', async () => {
  window.localStorage.setItem(
    'lespot.favorites.v1',
    JSON.stringify([spotC.id]),
  );
  render(<App />);
  await ready();
  await userEvent.click(
    screen.getByRole('button', { name: /^保存済みの場所/ }),
  );
  await userEvent.click(
    within(screen.getByRole('dialog', { name: '保存済みの場所' })).getByRole(
      'button',
      { name: new RegExp(`^${spotC.name}(?!の保存をやめる)`) },
    ),
  );
  await placeHeading(spotC.name);
  expect(mapMock.origin).toEqual({ lat: spotC.lat, lon: spotC.lon });
  await openList();
  expect(screen.getByText(heading(spotC.name))).toBeInTheDocument();
  expect(await areaSelect()).toHaveValue('spot');
});

it('keeps the origin and its name when a spot is opened from a pin or a list card', async () => {
  render(<App />);
  await ready();
  const originBefore = mapMock.origin;
  await userEvent.click(
    screen.getByRole('button', { name: `${spotB.name}を選択` }),
  );
  await placeHeading(spotB.name);
  await openList();
  expect(screen.getByText(heading('栄'))).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: spotC.name }));
  await placeHeading(spotC.name);
  await openList();
  expect(screen.getByText(heading('栄'))).toBeInTheDocument();
  expect(mapMock.origin).toEqual(originBefore);
  const select = await areaSelect();
  expect(select).toHaveValue('sakae');
  expect(optionLabels(select)).not.toContain('選んだスポット');
});

it.each(['a suggestion', 'the saved places'])(
  'keeps a far spot opened from %s through location updates',
  async (route) => {
    const far = {
      ...spotA,
      id: 'far-away',
      name: '架空テスト用の遠い場所',
      lat: 35.3,
    };
    vi.mocked(loadSpots).mockResolvedValue({
      schemaVersion: 1,
      spots: [...spots, far],
    });
    if (route === 'the saved places')
      window.localStorage.setItem(
        'lespot.favorites.v1',
        JSON.stringify([far.id]),
      );
    const geo = stubGeolocation();
    render(<App />);
    await ready();
    await waitFor(() => expect(geo.located).not.toBeNull());
    act(() => geo.located?.(position(NEAR)));
    await openList();
    expect(screen.getByText(heading('現在地'))).toBeInTheDocument();
    await waitFor(() => expect(geo.watched).not.toBeNull());

    if (route === 'a suggestion') {
      await userEvent.type(screen.getByLabelText('スポット名・場所'), '遠い');
      await userEvent.click(
        await screen.findByRole('option', { name: new RegExp(far.name) }),
      );
    } else {
      await userEvent.click(
        screen.getByRole('button', { name: /^保存済みの場所/ }),
      );
      await userEvent.click(
        within(
          screen.getByRole('dialog', { name: '保存済みの場所' }),
        ).getByRole('button', {
          name: new RegExp(`^${far.name}(?!の保存をやめる)`),
        }),
      );
    }
    await placeHeading(far.name);
    const cameraBefore = mapMock.cameraKey;

    // 現在地の更新が2回届いても、詳細は出たまま、起点はそのスポットのまま
    act(() =>
      geo.watched?.(position({ latitude: 35.1713, longitude: 136.9088 })),
    );
    act(() =>
      geo.watched?.(position({ latitude: 35.1715, longitude: 136.909 })),
    );
    expect(
      screen.getByRole('heading', { name: far.name, level: 2 }),
    ).toBeInTheDocument();
    expect(currentPath()).toBe(`/?spot=${far.id}`);
    expect(mapMock.origin).toEqual({ lat: far.lat, lon: far.lon });
    expect(mapMock.cameraKey).toBe(cameraBefore);
    expect(mapMock.userLocation).toMatchObject({ lat: 35.1715, lon: 136.909 });
    expectNoCoordinates(['35.1711', '35.1713', '35.1715', '136.908']);

    // 閉じた後も、起点はそのスポットのまま
    await userEvent.click(
      screen.getByRole('button', { name: 'スポット詳細を閉じる' }),
    );
    act(() => geo.watched?.(position(NEAR)));
    expect(mapMock.origin).toEqual({ lat: far.lat, lon: far.lon });
    await openList();
    expect(screen.getByText(heading(far.name))).toBeInTheDocument();
  },
);

it('keeps the details chosen from a suggestion when the first location arrives', async () => {
  const geo = stubGeolocation();
  render(<App />);
  await ready();
  await waitFor(() => expect(geo.located).not.toBeNull());
  await userEvent.type(screen.getByLabelText('スポット名・場所'), 'カフェ');
  await userEvent.click(
    await screen.findByRole('option', { name: new RegExp(spotB.name) }),
  );
  await placeHeading(spotB.name);
  const cameraBefore = mapMock.cameraKey;

  // 起動時の最初の現在地（遠く）：印と徒歩の目安だけを更新する
  act(() => geo.located?.(position(FAR)));
  expect(
    screen.getByRole('heading', { name: spotB.name, level: 2 }),
  ).toBeInTheDocument();
  expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });
  expect(mapMock.cameraKey).toBe(cameraBefore);
  expect(mapMock.userLocation).toMatchObject({ lat: 34.95, lon: 137.17 });
  expect(screen.getByRole('img', { name: '現在地' })).toBeInTheDocument();
  expect(screen.getByText(/徒歩約\d+分/)).toBeInTheDocument();
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);
  expectNoCoordinates(['34.95', '137.17']);
});

it('keeps the map area as the origin when the location updates after 「このエリアを検索」', async () => {
  const geo = stubGeolocation();
  render(<App />);
  await ready();
  await waitFor(() => expect(geo.located).not.toBeNull());
  act(() => geo.located?.(position(NEAR)));
  await waitFor(() => expect(geo.watched).not.toBeNull());

  // 地図を動かす（スポットAとBだけが入る範囲）→「このエリアを検索」
  const center = { lat: 35.1714, lon: 136.9084 };
  act(() =>
    mapMock.onViewportChange?.({
      center,
      north: 35.18,
      south: 35.16,
      east: 136.92,
      west: 136.9,
    }),
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'このエリアを検索' }),
  );
  expect(screen.getByText(heading('表示範囲'))).toBeInTheDocument();
  expect(screen.getAllByRole('article')).toHaveLength(2);
  expect(mapMock.origin).toEqual(center);

  act(() =>
    geo.watched?.(position({ latitude: 35.1713, longitude: 136.9088 })),
  );
  act(() => geo.watched?.(position(FAR)));
  expect(screen.getByText(heading('表示範囲'))).toBeInTheDocument();
  expect(screen.queryByText(/現在地から近い順/)).not.toBeInTheDocument();
  expect(screen.getAllByRole('article')).toHaveLength(2);
  expect(mapMock.origin).toEqual(center);
  expect(mapMock.userLocation).toMatchObject({ lat: 34.95, lon: 137.17 });
  const select = await areaSelect();
  expect(select).toHaveValue('map');
  expect(optionLabels(select)).toContain('地図の表示範囲');
});

it.each(['the locate button', '「現在地から探す」 in the filters'])(
  'moves the origin to the current location when %s is pressed over linked details',
  async (control) => {
    const geo = stubGeolocation();
    visit(`/?spot=${spotB.id}`);
    render(<App />);
    await placeHeading(spotB.name);
    // 起動時の最初の現在地は、詳細を出している間は起点を動かさない（取得が終わるとボタンを押せる）
    await waitFor(() => expect(geo.located).not.toBeNull());
    act(() => geo.located?.(position(NEAR)));
    expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });
    if (control === 'the locate button') {
      // 右下の現在地ボタン
      await userEvent.click(locateButton());
    } else {
      await userEvent.click(
        screen.getByRole('button', { name: /^検索条件を開く/ }),
      );
      await userEvent.click(
        within(
          screen.getByRole('region', { name: 'こだわり条件メニュー' }),
        ).getByRole('button', { name: '現在地から探す' }),
      );
    }
    // 押した後の取得の結果を届ける
    act(() => geo.located?.(position(FAR)));
    expect(mapMock.origin).toEqual({ lat: 34.95, lon: 137.17 });
    expect(screen.getByText(heading('現在地'))).toBeInTheDocument();
    expect(screen.queryByText(heading(spotB.name))).not.toBeInTheDocument();
    expectNoCoordinates(['34.95', '137.17']);
  },
);

it('shows the list and says so when a retry finds the linked spot hidden by the current filters', async () => {
  const geo = stubGeolocation();
  vi.mocked(loadSpots)
    .mockReset()
    .mockRejectedValueOnce(new Error())
    .mockResolvedValue({ schemaVersion: 1, spots });
  visit(`/?utm_source=x&spot=${spotB.id}`);
  render(<App />);
  await screen.findByRole('alert');
  // 読み込みに失敗している間に、スポットBが外れる絞り込みを入れる
  const search = screen.getByLabelText('スポット名・場所');
  await userEvent.type(search, '休憩場所A');
  expect(currentPath()).toBe(`/?utm_source=x&spot=${spotB.id}`);
  const originBefore = mapMock.origin;
  const cameraBefore = mapMock.cameraKey;

  await userEvent.click(screen.getByRole('button', { name: '再試行' }));

  // 一覧が出て、知らせが出る。詳細は開かない
  expect(await screen.findByText(NOT_MATCHING)).toBeInTheDocument();
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(
    screen.getByRole('heading', { name: /休憩スポット/, level: 2 }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'スポット詳細を閉じる' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText(NOT_FOUND)).not.toBeInTheDocument();
  // spot だけを外し、絞り込み・起点・カメラは変えない
  await waitFor(() => expect(currentPath()).toBe('/?utm_source=x'));
  expect(search).toHaveValue('休憩場所A');
  expect(mapMock.origin).toEqual(originBefore);
  expect(mapMock.cameraKey).toBe(cameraBefore);
  expect(screen.getByText(heading('栄'))).toBeInTheDocument();

  // 共有URLで開いた扱いは残っていない：最初の現在地で、今までどおり起点が現在地へ移る
  act(() => geo.located?.(position(FAR)));
  expect(mapMock.origin).toEqual({ lat: 34.95, lon: 137.17 });
});

// ---- ここから下は、テスト役が足した確認（2026-12-07。起点の種類の引き継ぎ・現在地の操作・起動時の絞り込み） ----

it('names the spot reached by back or forward as the origin', async () => {
  render(<App />);
  await ready();
  act(() => {
    visit(`/?spot=${spotC.id}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await placeHeading(spotC.name);
  expect(mapMock.origin).toEqual({ lat: spotC.lat, lon: spotC.lon });
  await openList();
  expect(screen.getByText(heading(spotC.name))).toBeInTheDocument();
  expect(screen.queryByText(heading('栄'))).not.toBeInTheDocument();
  expect(await areaSelect()).toHaveValue('spot');
  expectNoCoordinates([]);
});

it('keeps the chosen spot as the origin after its details are closed, and renames it when another spot is chosen', async () => {
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await placeHeading(spotB.name);
  await userEvent.click(
    screen.getByRole('button', { name: 'スポット詳細を閉じる' }),
  );
  expect(currentPath()).toBe('/');
  // 閉じても起点はそのスポットのまま。ピンからほかのスポットを開いても、起点の名前は変わらない
  await userEvent.click(
    screen.getByRole('button', { name: `${spotC.name}を選択` }),
  );
  await placeHeading(spotC.name);
  expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });
  await openList();
  expect(screen.getByText(heading(spotB.name))).toBeInTheDocument();
  expect(screen.queryByText(heading(spotC.name))).not.toBeInTheDocument();

  // 検索候補から別のスポットを選ぶと、起点とその名前が入れ替わる
  await userEvent.type(screen.getByLabelText('スポット名・場所'), '施設C');
  await userEvent.click(
    await screen.findByRole('option', { name: new RegExp(spotC.name) }),
  );
  await placeHeading(spotC.name);
  expect(mapMock.origin).toEqual({ lat: spotC.lat, lon: spotC.lon });
  await openList();
  expect(screen.getByText(heading(spotC.name))).toBeInTheDocument();
  expect(screen.queryByText(heading(spotB.name))).not.toBeInTheDocument();
  const select = await areaSelect();
  expect(select).toHaveValue('spot');
  expect(
    optionLabels(select).filter((label) => label === '選んだスポット'),
  ).toHaveLength(1);
});

it('follows the location again after the locate button moved the origin off a chosen spot', async () => {
  const geo = stubGeolocation();
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await placeHeading(spotB.name);
  await waitFor(() => expect(geo.located).not.toBeNull());
  act(() => geo.located?.(position(NEAR)));
  await waitFor(() => expect(geo.watched).not.toBeNull());
  // 起点がスポットの間は、継続更新で起点が動かない
  act(() => geo.watched?.(position(NEAR)));
  expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });

  await userEvent.click(locateButton());
  act(() => geo.located?.(position(NEAR)));
  expect(mapMock.origin).toEqual({ lat: 35.1711, lon: 136.9086 });
  // 起点が現在地になった後は、継続更新で起点が新しい現在地へ動く
  act(() =>
    geo.watched?.(position({ latitude: 35.1713, longitude: 136.9088 })),
  );
  expect(mapMock.origin).toEqual({ lat: 35.1713, lon: 136.9088 });
  expect(screen.getByText(heading('現在地'))).toBeInTheDocument();
  const select = await areaSelect();
  expect(select).toHaveValue('current');
  expect(optionLabels(select)).not.toContain('選んだスポット');
  expectNoCoordinates(['35.1711', '35.1713', '136.908']);
});

it('moves the origin to the current location from 「現在地から探す」 when the first location had failed', async () => {
  // 最初の取得は失敗し、押した後の取得だけが成功する
  const calls: { success: PositionCallback; error: PositionErrorCallback }[] =
    [];
  vi.stubGlobal('navigator', {
    geolocation: {
      getCurrentPosition: (
        success: PositionCallback,
        error: PositionErrorCallback,
      ) => {
        calls.push({ success, error });
      },
      watchPosition: () => 1,
      clearWatch: () => undefined,
    },
  });
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await placeHeading(spotB.name);
  await waitFor(() => expect(calls).toHaveLength(1));
  act(() => calls[0]?.error({ code: 1 } as GeolocationPositionError));
  expect(mapMock.userLocation).toBeNull();
  const cameraBefore = mapMock.cameraKey;

  await userEvent.click(
    screen.getByRole('button', { name: /^検索条件を開く/ }),
  );
  await userEvent.click(
    within(
      screen.getByRole('region', { name: 'こだわり条件メニュー' }),
    ).getByRole('button', { name: '現在地から探す' }),
  );
  await waitFor(() => expect(calls).toHaveLength(2));
  // 取れるまでは、起点はスポットのまま
  expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });
  act(() => calls[1]?.success(position(FAR)));
  expect(mapMock.origin).toEqual({ lat: 34.95, lon: 137.17 });
  expect(mapMock.cameraKey).toBeGreaterThan(cameraBefore);
  expect(screen.getByText(heading('現在地'))).toBeInTheDocument();
  // 押すと検索条件の面が閉じる（どの幅でも。2026-12-20）ので、開き直して確かめる
  expect(screen.queryByLabelText('検索する地域')).not.toBeInTheDocument();
  await userEvent.click(
    screen.getByRole('button', { name: /^検索条件を開く/ }),
  );
  expect(screen.getByLabelText('検索する地域')).toHaveValue('current');
  expectNoCoordinates(['34.95', '137.17']);
});

it('shows the list and says so when the spots finish loading after a search that hides the linked spot', async () => {
  // 失敗ではなく、読み込みが遅い場合（再試行なし）
  let finish: (value: { schemaVersion: 1; spots: typeof spots }) => void = () =>
    undefined;
  vi.mocked(loadSpots)
    .mockReset()
    .mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  const search = screen.getByLabelText('スポット名・場所');
  await userEvent.type(search, '休憩場所A');
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);
  const originBefore = mapMock.origin;
  await act(async () => {
    finish({ schemaVersion: 1, spots });
    await Promise.resolve();
  });

  expect(await screen.findByText(NOT_MATCHING)).toBeInTheDocument();
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expect(
    screen.queryByRole('button', { name: 'スポット詳細を閉じる' }),
  ).not.toBeInTheDocument();
  await waitFor(() => expect(currentPath()).toBe('/'));
  expect(search).toHaveValue('休憩場所A');
  expect(mapMock.origin).toEqual(originBefore);
  expect(screen.getByText(heading('栄'))).toBeInTheDocument();
});

it('keeps a one-tap filter that hides the linked spot through a retry, and says so', async () => {
  vi.mocked(loadSpots)
    .mockReset()
    .mockRejectedValueOnce(new Error())
    .mockResolvedValue({ schemaVersion: 1, spots });
  visit(`/?spot=${spotB.id}`);
  render(<App />);
  await screen.findByRole('alert');
  // テストのスポットは、どれも電源が不明（「充電」では0件）
  const chip = within(
    screen.getByRole('group', { name: 'ワンタップ絞り込み' }),
  ).getByRole('button', { name: '充電' });
  await userEvent.click(chip);
  expect(chip).toHaveAttribute('aria-pressed', 'true');
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);

  await userEvent.click(screen.getByRole('button', { name: '再試行' }));

  expect(await screen.findByText(NOT_MATCHING)).toBeInTheDocument();
  // 一覧のパネルは出る（何も無い画面にならない）。絞り込みは入れたまま
  expect(
    screen.getByRole('heading', { name: /休憩スポット/, level: 2 }),
  ).toBeInTheDocument();
  expect(screen.queryAllByRole('article')).toHaveLength(0);
  expect(
    screen.queryByRole('button', { name: 'スポット詳細を閉じる' }),
  ).not.toBeInTheDocument();
  expect(chip).toHaveAttribute('aria-pressed', 'true');
  await waitFor(() => expect(currentPath()).toBe('/'));
  expect(screen.getByText(heading('栄'))).toBeInTheDocument();
});

// ---- ここから下は、名前で選んだスポットが絞り込みに合わないときの動き（2026-12-08） ----

const UNFILTERED = '絞り込みを外して表示しました';

function quickChip(name: string): HTMLElement {
  return within(
    screen.getByRole('group', { name: 'ワンタップ絞り込み' }),
  ).getByRole('button', { name });
}
/** 検索欄に文字を入れ、候補からそのスポットを選ぶ */
async function chooseFromSuggestions(
  text: string,
  name: string,
): Promise<void> {
  await userEvent.type(screen.getByLabelText('スポット名・場所'), text);
  await userEvent.click(
    await screen.findByRole('option', { name: new RegExp(name) }),
  );
}
/** 詳細が出て、絞り込みを外した知らせが出ている */
async function expectOpenedUnfiltered(target: {
  id: string;
  name: string;
  lat: number;
  lon: number;
}): Promise<void> {
  expect(await placeHeading(target.name)).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'スポット詳細を閉じる' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(UNFILTERED).closest('[role="status"]'),
  ).not.toBeNull();
  expect(quickChip('充電')).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByLabelText('スポット名・場所')).toHaveValue(target.name);
  expect(currentPath()).toBe(`/?spot=${target.id}`);
  expect(mapMock.origin).toEqual({ lat: target.lat, lon: target.lon });
}

it('opens a spot chosen from the suggestions after dropping a one-tap filter that hides it, and says so', async () => {
  render(<App />);
  await ready();
  // テストのスポットは、どれも電源が不明（「充電」では0件）
  await userEvent.click(quickChip('充電'));
  expect(quickChip('充電')).toHaveAttribute('aria-pressed', 'true');
  expect(
    screen.getByRole('button', { name: 'スポット一覧を開く（0件）' }),
  ).toBeInTheDocument();

  await chooseFromSuggestions('カフェ', spotB.name);

  await expectOpenedUnfiltered(spotB);
  await openList();
  expect(screen.getByText(heading(spotB.name))).toBeInTheDocument();
  expect(screen.getAllByRole('article')).toHaveLength(1);
  expectNoCoordinates([]);
});

it('drops a category that hides the spot chosen from the suggestions, and keeps the radius', async () => {
  render(<App />);
  await ready();
  await areaSelect();
  // スポットBはカフェ。違うカテゴリを選ぶ
  await userEvent.selectOptions(screen.getByLabelText('カテゴリ'), 'rest');
  await userEvent.selectOptions(screen.getByLabelText('直線距離'), '500');

  await chooseFromSuggestions('カフェ', spotB.name);

  await expectOpenedUnfiltered(spotB);
  await areaSelect();
  expect(screen.getByLabelText('カテゴリ')).toHaveValue('all');
  // 半径は今までどおり（いまの値と 10km の大きいほう）
  expect(screen.getByLabelText('直線距離')).toHaveValue('10000');
});

it('opens a spot chosen from the saved places after dropping the filters that hide it', async () => {
  window.localStorage.setItem(
    'lespot.favorites.v1',
    JSON.stringify([spotC.id]),
  );
  render(<App />);
  await ready();
  await userEvent.click(quickChip('充電'));
  await userEvent.click(
    screen.getByRole('button', { name: /^保存済みの場所/ }),
  );
  await userEvent.click(
    within(screen.getByRole('dialog', { name: '保存済みの場所' })).getByRole(
      'button',
      { name: new RegExp(`^${spotC.name}(?!の保存をやめる)`) },
    ),
  );

  await expectOpenedUnfiltered(spotC);
  await openList();
  expect(screen.getByText(heading(spotC.name))).toBeInTheDocument();
});

it('opens the first suggestion on Enter after dropping the filters that hide it', async () => {
  render(<App />);
  await ready();
  await userEvent.click(quickChip('充電'));
  await userEvent.type(
    screen.getByLabelText('スポット名・場所'),
    'カフェ{Enter}',
  );
  await expectOpenedUnfiltered(spotB);
});

it('keeps the unfiltered spot as the origin when the first location arrives, until the locate button is pressed', async () => {
  const geo = stubGeolocation();
  render(<App />);
  await ready();
  await waitFor(() => expect(geo.located).not.toBeNull());
  await userEvent.click(quickChip('充電'));
  await chooseFromSuggestions('カフェ', spotB.name);
  await expectOpenedUnfiltered(spotB);
  const cameraBefore = mapMock.cameraKey;

  // 起動時の最初の現在地（遠く）：詳細は出たまま、起点はスポットのまま、印だけ新しい値
  act(() => geo.located?.(position(FAR)));
  expect(
    screen.getByRole('heading', { name: spotB.name, level: 2 }),
  ).toBeInTheDocument();
  expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });
  expect(mapMock.cameraKey).toBe(cameraBefore);
  expect(mapMock.userLocation).toMatchObject({ lat: 34.95, lon: 137.17 });
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);

  // 詳細を閉じて現在地ボタンを押し、取得の結果が届くと、起点は現在地になる
  await userEvent.click(
    screen.getByRole('button', { name: 'スポット詳細を閉じる' }),
  );
  expect(mapMock.origin).toEqual({ lat: spotB.lat, lon: spotB.lon });
  await userEvent.click(locateButton());
  act(() => geo.located?.(position({ latitude: 34.96, longitude: 137.18 })));
  expect(mapMock.origin).toEqual({ lat: 34.96, lon: 137.18 });
  expect(screen.getByText(heading('現在地'))).toBeInTheDocument();
  expectNoCoordinates(['34.95', '137.17', '34.96', '137.18']);
});

it('keeps a filter that the chosen spot matches, and says nothing', async () => {
  render(<App />);
  await ready();
  // スポットAは無料
  await userEvent.click(quickChip('無料'));
  await chooseFromSuggestions('休憩場所A', spotA.name);
  expect(await placeHeading(spotA.name)).toBeInTheDocument();
  expect(quickChip('無料')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByText(UNFILTERED)).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(currentPath()).toBe(`/?spot=${spotA.id}`);
});

it('says nothing when a spot is chosen from the suggestions or the saved places without filters', async () => {
  window.localStorage.setItem(
    'lespot.favorites.v1',
    JSON.stringify([spotC.id]),
  );
  render(<App />);
  await ready();
  await chooseFromSuggestions('カフェ', spotB.name);
  expect(await placeHeading(spotB.name)).toBeInTheDocument();
  expect(screen.queryByText(UNFILTERED)).not.toBeInTheDocument();

  await userEvent.click(
    screen.getByRole('button', { name: /^保存済みの場所/ }),
  );
  await userEvent.click(
    within(screen.getByRole('dialog', { name: '保存済みの場所' })).getByRole(
      'button',
      { name: new RegExp(`^${spotC.name}(?!の保存をやめる)`) },
    ),
  );
  expect(await placeHeading(spotC.name)).toBeInTheDocument();
  expect(screen.queryByText(UNFILTERED)).not.toBeInTheDocument();
});

// ---- ここから下は、「絞り込みを外して表示しました」の知らせを残さない動き（2026-12-08、修正1周目） ----

/** この長さのタイマーで知らせを消す（現在地の知らせと同じ8秒） */
const NOTICE_MS = 8000;
/** setTimeout を見張り、8秒のタイマーの中身を取り出せるようにする（8秒待たずに確かめるため） */
function watchNoticeTimers() {
  const spy = vi.spyOn(window, 'setTimeout');
  return {
    callbacks: () =>
      spy.mock.calls
        .filter(([, delay]) => delay === NOTICE_MS)
        .map(([callback]) => callback as () => void),
  };
}

/** 保存済みの一覧を開いて、そのスポットを選ぶ */
async function chooseFromSaved(name: string): Promise<void> {
  await userEvent.click(
    screen.getByRole('button', { name: /^保存済みの場所/ }),
  );
  await userEvent.click(
    within(screen.getByRole('dialog', { name: '保存済みの場所' })).getByRole(
      'button',
      { name: new RegExp(`^${name}(?!の保存をやめる)`) },
    ),
  );
}

it('removes the old notice when the next spot chosen by name matches the filters', async () => {
  window.localStorage.setItem(
    'lespot.favorites.v1',
    JSON.stringify([spotB.id, spotC.id]),
  );
  render(<App />);
  await ready();
  await userEvent.click(quickChip('充電'));
  await chooseFromSaved(spotB.name);
  await expectOpenedUnfiltered(spotB);

  // 知らせを閉じず、絞り込みにも触れずに、次のスポットを選ぶ（今回は絞り込みを外さない）
  await chooseFromSaved(spotC.name);
  expect(await placeHeading(spotC.name)).toBeInTheDocument();
  expect(screen.queryByText(UNFILTERED)).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('removes the old notice when the visitor adds a filter and chooses a spot that matches it', async () => {
  render(<App />);
  await ready();
  await userEvent.click(quickChip('充電'));
  await chooseFromSuggestions('カフェ', spotB.name);
  await expectOpenedUnfiltered(spotB);

  // 知らせを閉じずに「無料」を入れ、無料のスポットAを選ぶ
  await userEvent.click(quickChip('無料'));
  await userEvent.clear(screen.getByLabelText('スポット名・場所'));
  await chooseFromSuggestions('休憩場所A', spotA.name);
  expect(await placeHeading(spotA.name)).toBeInTheDocument();
  expect(quickChip('無料')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByText(UNFILTERED)).not.toBeInTheDocument();
});

it.each(['a one-tap filter', 'a filter in the drawer', 'the search text'])(
  'removes the notice when the visitor changes %s',
  async (control) => {
    render(<App />);
    await ready();
    await userEvent.click(quickChip('充電'));
    await chooseFromSuggestions('カフェ', spotB.name);
    await expectOpenedUnfiltered(spotB);

    if (control === 'a one-tap filter') {
      await userEvent.click(quickChip('無料'));
    } else if (control === 'a filter in the drawer') {
      await areaSelect();
      await userEvent.selectOptions(screen.getByLabelText('カテゴリ'), 'cafe');
    } else {
      await userEvent.type(screen.getByLabelText('スポット名・場所'), 'x');
    }
    expect(screen.queryByText(UNFILTERED)).not.toBeInTheDocument();
  },
);

it('removes the notice by itself after eight seconds', async () => {
  const timers = watchNoticeTimers();
  render(<App />);
  await ready();
  await userEvent.click(quickChip('充電'));
  expect(timers.callbacks()).toHaveLength(0);
  await chooseFromSuggestions('カフェ', spotB.name);
  await expectOpenedUnfiltered(spotB);
  expect(timers.callbacks()).toHaveLength(1);

  // 8秒たった（タイマーの中身を動かす）
  act(() => timers.callbacks()[0]?.());
  expect(screen.queryByText(UNFILTERED)).not.toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  // 詳細・絞り込み・URL はそのまま
  expect(
    screen.getByRole('heading', { name: spotB.name, level: 2 }),
  ).toBeInTheDocument();
  expect(quickChip('充電')).toHaveAttribute('aria-pressed', 'false');
  expect(currentPath()).toBe(`/?spot=${spotB.id}`);
});

it('does not remove another notice after eight seconds, even one that replaced the unfiltered notice', async () => {
  const writeText = vi.fn().mockRejectedValue(new Error('denied'));
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const timers = watchNoticeTimers();
  render(<App />);
  await ready();
  await userEvent.click(quickChip('充電'));
  await chooseFromSuggestions('カフェ', spotB.name);
  await expectOpenedUnfiltered(spotB);

  // 別の知らせに置き換わる（「リンクをコピーできませんでした…」は自分では消えない）
  await userEvent.click(screen.getByRole('button', { name: '共有' }));
  expect(await screen.findByRole('status')).toHaveTextContent(COPY_FAILED);
  expect(timers.callbacks()).toHaveLength(1);

  // 前の知らせの8秒がたっても、置き換わった知らせは消さない
  act(() => timers.callbacks()[0]?.());
  expect(screen.getByRole('status')).toHaveTextContent(COPY_FAILED);
});

it('cancels the pending eight seconds when the page goes away', async () => {
  const clear = vi.spyOn(window, 'clearTimeout');
  const set = vi.spyOn(window, 'setTimeout');
  const { unmount } = render(<App />);
  await ready();
  await userEvent.click(quickChip('充電'));
  await chooseFromSuggestions('カフェ', spotB.name);
  await expectOpenedUnfiltered(spotB);
  const index = set.mock.calls.findIndex(([, delay]) => delay === NOTICE_MS);
  const id = set.mock.results[index]?.value as unknown;
  unmount();
  expect(clear.mock.calls.map(([value]) => value as unknown)).toContain(id);
});
