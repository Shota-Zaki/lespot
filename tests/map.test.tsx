import {
  act,
  cleanup,
  render,
  screen,
  fireEvent,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import MapView from '../src/components/map/MapView';
import { spot } from './fixtures';
import type { PublicSubmission } from '../src/lib/submissionRules';
import { ATTRIBUTION } from '../src/lib/roadMapStyle';

const mapState = vi.hoisted(() => ({
  options: null as unknown,
  map: null as unknown,
  markers: [] as { element: HTMLElement; removed: boolean }[],
  attributionOptions: null as unknown,
  /** true のとき、地図のコンストラクタが例外を投げる（WebGL が使えない状態） */
  failConstructor: false,
}));

vi.mock('maplibre-gl', () => ({
  setWorkerUrl: vi.fn(),
  AttributionControl: class {
    constructor(options: unknown) {
      mapState.attributionOptions = options;
    }
  },
  Map: class {
    listeners = new globalThis.Map<string, Set<() => void>>();
    container: HTMLElement;

    constructor(options: unknown) {
      if (mapState.failConstructor) throw new Error('WebGL is not supported');
      mapState.options = options;
      mapState.map = this;
      this.container = (options as { container: HTMLElement }).container;
    }

    addControl() {
      return this;
    }

    on(event: string, callback: () => void) {
      const listeners = this.listeners.get(event) ?? new Set();
      listeners.add(callback);
      this.listeners.set(event, listeners);
      return this;
    }

    off(event: string, callback: () => void) {
      this.listeners.get(event)?.delete(callback);
      return this;
    }

    getCenter() {
      return { lat: spot.lat, lng: spot.lon };
    }

    getBounds() {
      return {
        getNorth: () => spot.lat + 1,
        getSouth: () => spot.lat - 1,
        getEast: () => spot.lon + 1,
        getWest: () => spot.lon - 1,
      };
    }

    zoomLevel = 14;
    dragPan = { disable: vi.fn(), enable: vi.fn() };
    getZoom() {
      return this.zoomLevel;
    }
    setZoom = vi.fn((z: number) => {
      this.zoomLevel = z;
    });
    jumpTo = vi.fn();
    flyTo = vi.fn();
    panTo() {}
    getContainer() {
      return this.container;
    }
    setStyle = vi.fn();
    fire(event: string, data?: unknown) {
      this.listeners
        .get(event)
        ?.forEach((fn) => (fn as (data?: unknown) => void)(data));
    }
    zoomIn = vi.fn();
    zoomOut = vi.fn();
    remove() {}
  },
  Marker: class {
    element: HTMLElement;
    removed = false;
    lat = 0;
    lon = 0;

    constructor(options: { element: HTMLElement }) {
      this.element = options.element;
      mapState.markers.push(this);
    }

    setLngLat([lon, lat]: [number, number]) {
      this.lon = lon;
      this.lat = lat;
      return this;
    }

    addTo() {
      (mapState.map as { container: HTMLElement }).container.appendChild(
        this.element,
      );
      return this;
    }

    getElement() {
      return this.element;
    }

    getLngLat() {
      return { lat: this.lat, lng: this.lon };
    }

    remove() {
      this.removed = true;
      this.element.remove();
      return this;
    }
  },
}));

it('names markers without numbers, shows no spot name on the map, and supports click, keyboard, and selected state', async () => {
  mapState.options = null;
  mapState.map = null;
  mapState.markers = [];
  const onSelect = vi.fn();
  const results = [{ spot, distance: 0 }];
  const { rerender } = render(
    <MapView
      results={results}
      origin={spot}
      selected={null}
      onSelect={onSelect}
    />,
  );
  const marker = screen.getByRole('button', { name: `${spot.name}を選択` });
  // 地図にスポット名は出さない（2026-12-11 オーナー決定）。名前は読み上げ名とマウスを載せたときの表示だけ
  expect(marker.textContent?.trim()).toBe('');
  expect(document.querySelector('[data-pin-label]')).toBeNull();
  expect(marker).not.toHaveAttribute('data-label-side');
  expect(marker).toHaveAttribute(
    'title',
    `${spot.name}（ベンチ・休憩スペース）`,
  );
  expect(marker).toHaveAttribute('aria-pressed', 'false');
  expect(marker.querySelector('svg')).not.toBeNull();

  fireEvent.click(marker);
  expect(onSelect).toHaveBeenCalledWith(spot.id);
  marker.focus();
  await userEvent.keyboard(' ');
  expect(onSelect).toHaveBeenCalledTimes(2);
  rerender(
    <MapView
      results={results}
      origin={spot}
      selected={spot.id}
      onSelect={onSelect}
    />,
  );
  expect(marker).toHaveAttribute('aria-pressed', 'true');
  // 選択中も名前の文字は出さない
  expect(marker.textContent?.trim()).toBe('');
  // MapLibreの.maplibregl-marker（position: absolute）を壊さないため、ピン自身にposition: relative等を設定していないことを保証
  expect(window.getComputedStyle(marker).position).not.toBe('relative');
});

it('draws a different white symbol for each pin genre and has no pin name button', () => {
  mapState.options = null;
  mapState.map = null;
  mapState.markers = [];
  const future = '2099-12-31';
  const categories = ['rest', 'smoking', 'toilet', 'charging', 'cafe'] as const;
  const results = [
    ...categories.map((category, i) => ({
      spot: {
        ...spot,
        id: `g-${category}`,
        name: `種類${i + 1}`,
        category,
        validUntil: future,
      },
      distance: 10 * (i + 1),
    })),
    {
      spot: {
        ...spot,
        id: 'g-stale',
        name: '期限切れ',
        validUntil: '2020-01-01',
      },
      distance: 60,
    },
  ];
  const { container } = render(
    <MapView
      results={results}
      origin={spot}
      selected={null}
      onSelect={vi.fn()}
    />,
  );
  const pins = screen.getAllByRole('button', { name: /を選択$/ });
  expect(pins.map((pin) => pin.getAttribute('data-pin-genre'))).toEqual([
    ...categories,
    'stale',
  ]);
  // 記号のパスは種類ごとに違う（同じ形の種類が無い）
  const symbols = pins.map((pin) =>
    Array.from(pin.querySelectorAll('svg g path'))
      .map((path) => path.getAttribute('d'))
      .join('|'),
  );
  symbols.forEach((symbol) => expect(symbol).not.toBe(''));
  expect(new Set(symbols).size).toBe(symbols.length);
  // どのピンにも名前の文字は無い
  pins.forEach((pin) => expect(pin.textContent?.trim()).toBe(''));
  // 名前の切り替えボタンと、名前の出し方の印は無い
  expect(screen.queryByRole('button', { name: /^ピンの名前/ })).toBeNull();
  expect(container.querySelector('[data-pin-names]')).toBeNull();
});

it('assigns genre data attributes to pins for free, paid, and cafe spots', () => {
  mapState.options = null;
  mapState.map = null;
  mapState.markers = [];
  const future = '2099-12-31';
  const results = [
    {
      spot: {
        ...spot,
        id: 's-free',
        cost: 'free' as const,
        validUntil: future,
      },
      distance: 10,
    },
    {
      spot: {
        ...spot,
        id: 's-paid',
        cost: 'paid' as const,
        validUntil: '2020-01-01',
      },
      distance: 20,
    },
    {
      spot: {
        ...spot,
        id: 's-cafe',
        category: 'cafe' as const,
        cost: 'paid' as const,
        validUntil: future,
      },
      distance: 30,
    },
  ];
  render(
    <MapView
      results={results}
      origin={spot}
      selected={null}
      onSelect={vi.fn()}
    />,
  );
  const buttons = screen.getAllByRole('button', { name: /を選択/ });
  expect(buttons[0]).toHaveAttribute('data-pin-genre', 'rest');
  expect(buttons[1]).toHaveAttribute('data-pin-genre', 'stale');
  expect(buttons[2]).toHaveAttribute('data-pin-genre', 'cafe');
});

type MockMap = {
  setStyle: ReturnType<typeof vi.fn>;
  jumpTo: ReturnType<typeof vi.fn>;
  flyTo: ReturnType<typeof vi.fn>;
  container: HTMLElement;
  fire: (event: string, data?: unknown) => void;
  setZoom: ReturnType<typeof vi.fn>;
  zoomLevel: number;
};

function renderMap() {
  mapState.options = null;
  mapState.map = null;
  mapState.markers = [];
  mapState.attributionOptions = null;
  return render(
    <MapView results={[]} origin={spot} selected={null} onSelect={vi.fn()} />,
  );
}

const WARNING = '地図を読み込めません。一覧と外部地図リンクをご利用ください。';

it('loads the self-hosted style with attribution that survives a style failure, and the slide zoom', () => {
  renderMap();

  const options = mapState.options as Record<string, unknown>;
  expect(options.style).toBe(
    new URL('/map-style.json', window.location.href).href,
  );
  // 画面側でスタイルを書き換えない（public/map-style.json を生成済み）
  expect(options).not.toHaveProperty('transformStyle');
  expect(options.attributionControl).toBe(false);
  expect(mapState.attributionOptions).toEqual({
    compact: true,
    customAttribution: ATTRIBUTION,
  });
  expect(screen.queryByText(WARNING)).not.toBeInTheDocument();

  expect(
    screen.queryByRole('button', { name: '地図を拡大' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: '地図を縮小' }),
  ).not.toBeInTheDocument();
  const slider = screen.getByRole('slider', { name: /地図の拡大縮小スライド/ });
  expect(slider).toBeInTheDocument();
  fireEvent.keyDown(slider, { key: 'ArrowUp' });
  const mapInstance = mapState.map as MockMap;
  expect(mapInstance.setZoom).toHaveBeenCalled();
  expect(mapInstance.zoomLevel).toBeGreaterThan(14);
  fireEvent.keyDown(slider, { key: 'ArrowDown' });
  expect(mapInstance.zoomLevel).toBeCloseTo(14, 1);
});

it('shows a reload button when the style or tiles fail before load, and clears the warning after a clean reload', async () => {
  renderMap();
  const m = mapState.map as MockMap;

  act(() => m.fire('error'));
  expect(screen.getByRole('status')).toHaveTextContent(WARNING);
  const reload = screen.getByRole('button', { name: '地図を再読み込み' });

  // 1回目の再読み込みもエラーなら、警告とボタンは残る
  await userEvent.click(reload);
  expect(m.setStyle).toHaveBeenCalledWith(
    new URL('/map-style.json', window.location.href).href,
    { diff: false },
  );
  act(() => {
    m.fire('error');
    m.fire('idle');
  });
  expect(screen.getByText(WARNING)).toBeInTheDocument();

  // 2回目はエラーなく落ち着いたので、警告を消す
  await userEvent.click(
    screen.getByRole('button', { name: '地図を再読み込み' }),
  );
  expect(m.setStyle).toHaveBeenCalledTimes(2);
  act(() => m.fire('idle'));
  expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: '地図を再読み込み' }),
  ).not.toBeInTheDocument();
});

it('keeps the reload button outside the status message', () => {
  renderMap();
  const m = mapState.map as MockMap;
  act(() => m.fire('error'));
  const status = screen.getByRole('status');
  expect(status.tagName).toBe('P');
  expect(status).toHaveTextContent(WARNING);
  expect(status).not.toContainElement(
    screen.getByRole('button', { name: '地図を再読み込み' }),
  );
});

it('moves focus from the reload button to the map when a reload succeeds', async () => {
  renderMap();
  const m = mapState.map as MockMap;
  act(() => m.fire('error'));
  const reload = screen.getByRole('button', { name: '地図を再読み込み' });
  await userEvent.click(reload);
  expect(reload).toHaveFocus();
  act(() => m.fire('idle'));
  expect(reload).not.toBeInTheDocument();
  // canvas がない（テストの代わりの地図）ときは、地図の要素を tabIndex=-1 でフォーカスする
  const host = screen.getByLabelText('休憩スポットの地図');
  expect(host).toHaveFocus();
  expect(host).toHaveAttribute('tabindex', '-1');
});

it('focuses the keyboard-focusable map canvas when it exists', async () => {
  renderMap();
  const m = mapState.map as MockMap & { getCanvas?: () => HTMLCanvasElement };
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  screen.getByLabelText('休憩スポットの地図').appendChild(canvas);
  m.getCanvas = () => canvas;
  act(() => m.fire('error'));
  await userEvent.click(
    screen.getByRole('button', { name: '地図を再読み込み' }),
  );
  act(() => m.fire('idle'));
  expect(canvas).toHaveFocus();
});

it('does not move focus to the map when the reload button was not focused', async () => {
  renderMap();
  const m = mapState.map as MockMap;
  act(() => m.fire('error'));
  await userEvent.click(
    screen.getByRole('button', { name: '地図を再読み込み' }),
  );
  const slider = screen.getByRole('slider', { name: /地図の拡大縮小スライド/ });
  act(() => slider.focus());
  act(() => m.fire('idle'));
  expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
  expect(slider).toHaveFocus();
});

it('keeps the warning for tile errors after load until the map is reloaded', () => {
  renderMap();
  const m = mapState.map as MockMap;
  act(() => {
    m.fire('load');
    m.fire('idle');
    m.fire('error');
  });
  expect(screen.getByText(WARNING)).toBeInTheDocument();
  // 再読み込みを押していなければ、idle だけでは消さない（欠けたタイルが残っているため）
  act(() => m.fire('idle'));
  expect(screen.getByText(WARNING)).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: '地図を再読み込み' }),
  ).toBeInTheDocument();
});

it('marks the first load and idle for measurement without breaking the reload flow', () => {
  performance.clearMarks();
  const { container } = renderMap();
  const m = mapState.map as MockMap;
  const wrapper = container.querySelector('[data-map-state]');
  expect(wrapper).toHaveAttribute('data-map-state', 'loading');
  expect(performance.getEntriesByName('lespot:map-load')).toHaveLength(0);

  act(() => m.fire('load'));
  expect(wrapper).toHaveAttribute('data-map-state', 'loaded');
  expect(performance.getEntriesByName('lespot:map-load')).toHaveLength(1);
  expect(performance.getEntriesByName('lespot:map-idle')).toHaveLength(0);

  // 最初の idle だけを記録する
  act(() => {
    m.fire('idle');
    m.fire('idle');
  });
  expect(performance.getEntriesByName('lespot:map-idle')).toHaveLength(1);
  // 再試行の扱い（idle で警告を消す）は変わらない
  act(() => m.fire('error'));
  expect(screen.getByText(WARNING)).toBeInTheDocument();
  expect(wrapper).toHaveAttribute('data-map-state', 'loaded');
  performance.clearMarks();
});

it('shows the warning without a reload button when the map cannot be created', async () => {
  mapState.failConstructor = true;
  try {
    renderMap();
    expect(await screen.findByText(WARNING)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: '地図を再読み込み' }),
    ).not.toBeInTheDocument();
  } finally {
    mapState.failConstructor = false;
  }
});

it('keeps spot pins free of names next to user submission pins', () => {
  mapState.options = null;
  mapState.map = null;
  mapState.markers = [];
  const results = [
    {
      spot: { ...spot, id: 'lone', name: 'ひとつのスポット', lon: 136.9 },
      distance: 10,
    },
  ];
  const post = (id: string, lon: number): PublicSubmission => ({
    id,
    name: `投稿${id}`,
    category: 'rest',
    lat: spot.lat,
    lon,
    cost: 'unknown',
    note: '',
    authorName: '検証',
    publishedBy: 'users',
  });
  const view = (submissions: PublicSubmission[]) => (
    <MapView
      results={results}
      origin={spot}
      selected={null}
      onSelect={vi.fn()}
      submissions={submissions}
    />
  );
  const { rerender } = render(view([]));
  const pin = screen.getByRole('button', { name: 'ひとつのスポットを選択' });
  expect(pin.textContent?.trim()).toBe('');

  // 投稿のピンが並んでも、スポットのピンに名前の文字は出ない。投稿のピンは今までどおり
  rerender(view([post('r', 136.91), post('l', 136.89)]));
  expect(pin.textContent?.trim()).toBe('');
  expect(document.querySelector('[data-pin-label]')).toBeNull();
  expect(
    screen.getByRole('button', { name: '投稿r（利用者の投稿）を選択' }),
  ).toHaveAttribute('data-submission-id', 'r');
  expect(
    screen.getByRole('button', { name: '投稿l（利用者の投稿）を選択' }),
  ).toHaveAttribute('aria-pressed', 'false');
});

describe('初期表示の合わせ込み（起点を中心に、近いピンが入るズーム）', () => {
  const sakae = { lat: 35.1709, lon: 136.9084 };
  // 栄の北東 約1.2km。ズーム16では画面に入らない
  const far = { ...spot, id: 'far', lat: 35.18, lon: 136.918 };
  const near = { ...spot, id: 'near', lat: 35.1712, lon: 136.9086 };
  const results = [
    { spot: near, distance: 40 },
    { spot: far, distance: 1300 },
  ];

  function renderFit(props: Partial<Parameters<typeof MapView>[0]> = {}) {
    mapState.options = null;
    mapState.map = null;
    mapState.markers = [];
    const view = (extra: Partial<Parameters<typeof MapView>[0]>) => (
      <MapView
        results={results}
        origin={sakae}
        selected={null}
        onSelect={vi.fn()}
        {...props}
        {...extra}
      />
    );
    const utils = render(view({}));
    const m = mapState.map as MockMap;
    // jsdom は大きさを持たないので、地図の入れ物を 1280×800 にする
    Object.defineProperty(m.container, 'clientWidth', { value: 1280 });
    Object.defineProperty(m.container, 'clientHeight', { value: 800 });
    return {
      m,
      rerender: (extra: Partial<Parameters<typeof MapView>[0]>) =>
        utils.rerender(view(extra)),
    };
  }

  it('読み込みが終わったときに1回だけ、アニメーションなし（jumpTo）で栄を中心のままズームを下げる', () => {
    const { m, rerender } = renderFit();
    expect(m.jumpTo).not.toHaveBeenCalled();

    rerender({ fitReady: true });
    expect(m.flyTo).not.toHaveBeenCalled();
    expect(m.jumpTo).toHaveBeenCalledTimes(1);
    const [{ center, zoom }] = m.jumpTo.mock.calls[0] as [
      { center: [number, number]; zoom: number },
    ];
    expect(center).toEqual([sakae.lon, sakae.lat]);
    expect(zoom).toBeGreaterThanOrEqual(13);
    expect(zoom).toBeLessThan(16);
    // 利用者の移動として数えない（「このエリアを検索」を出さない）
    expect(m.jumpTo.mock.calls[0]?.[1]).toEqual({ originalEvent: undefined });
    expect(m.jumpTo.mock.calls[0]?.[1]).toHaveProperty('originalEvent');

    // 絞り込みの変更（結果が変わる）では、もう動かさない
    rerender({ fitReady: true, results: [{ spot: near, distance: 40 }] });
    rerender({ fitReady: true, results: [] });
    expect(m.jumpTo).toHaveBeenCalledTimes(1);
    expect(m.flyTo).not.toHaveBeenCalled();
  });

  it('読み込み前に利用者が地図を動かしていたら、合わせ込みをしない', () => {
    const { m, rerender } = renderFit();
    act(() => m.fire('dragstart', { originalEvent: new MouseEvent('mouse') }));
    rerender({ fitReady: true });
    expect(m.jumpTo).not.toHaveBeenCalled();
    expect(m.flyTo).not.toHaveBeenCalled();
  });

  it('スポットへの移動（共有URL・検索候補）はズーム16で、その後の合わせ込みもしない', () => {
    const { m, rerender } = renderFit();
    rerender({ cameraKey: 1, cameraFit: false, origin: far });
    expect(m.flyTo).toHaveBeenCalledTimes(1);
    expect(m.flyTo.mock.calls[0]?.[0]).toMatchObject({
      center: [far.lon, far.lat],
      zoom: 16,
    });
    // スポットへの移動は今までどおり（第2引数なし）
    expect(m.flyTo.mock.calls[0]?.[1]).toBeUndefined();
    rerender({ cameraKey: 1, cameraFit: false, origin: far, fitReady: true });
    expect(m.jumpTo).not.toHaveBeenCalled();
  });

  it('地図を作る前にスポットへ動かす指示が出ていたら、合わせ込みをしない', () => {
    const { m } = renderFit({ cameraKey: 1, cameraFit: false, fitReady: true });
    expect(m.jumpTo).not.toHaveBeenCalled();
    expect(m.flyTo).not.toHaveBeenCalled();
  });

  it('現在地・地域へ動かすときは、起点を中心に近いピンが入るズームにする', () => {
    const { m, rerender } = renderFit({ fitReady: true });
    rerender({ fitReady: true, cameraKey: 1, cameraFit: true });
    expect(m.flyTo).toHaveBeenCalledTimes(1);
    const [{ center, zoom }] = m.flyTo.mock.calls[0] as [
      { center: [number, number]; zoom: number },
    ];
    expect(center).toEqual([sakae.lon, sakae.lat]);
    expect(zoom).toBeGreaterThanOrEqual(13);
    expect(zoom).toBeLessThan(16);
    expect(m.flyTo.mock.calls[0]?.[1]).toEqual({ originalEvent: undefined });
    expect(m.flyTo.mock.calls[0]?.[1]).toHaveProperty('originalEvent');

    // 近くにピンが無ければ、ズーム16のまま
    rerender({ fitReady: true, cameraKey: 2, cameraFit: true, results: [] });
    expect(m.flyTo.mock.calls[1]?.[0]).toMatchObject({ zoom: 16 });
  });

  it('一覧が開いているときの合わせ込みは、一覧の分も避けてズームを下げる', () => {
    // 栄の西 約370m（ズーム16）。PC の左の一覧（左16px・幅412px）に掛かる
    const west = {
      ...spot,
      id: 'west',
      lat: sakae.lat,
      lon: sakae.lon - 0.004,
    };
    const list = [{ spot: west, distance: 370 }];
    const { m, rerender } = renderFit({ fitReady: true, results: list });
    rerender({ fitReady: true, results: list, cameraKey: 1, cameraFit: true });
    rerender({
      fitReady: true,
      results: list,
      cameraKey: 2,
      cameraFit: true,
      fitAvoidPanel: true,
    });
    const plain = (m.flyTo.mock.calls[0]?.[0] as { zoom: number }).zoom;
    const withList = (m.flyTo.mock.calls[1]?.[0] as { zoom: number }).zoom;
    expect(plain).toBe(16);
    expect(withList).toBeLessThan(16);
  });

  it('起動時に一覧が開いていれば、起動時の合わせ込みも一覧の分を避ける', () => {
    const west = {
      ...spot,
      id: 'west',
      lat: sakae.lat,
      lon: sakae.lon - 0.004,
    };
    const list = [{ spot: west, distance: 370 }];
    // 一覧が閉じていれば16のまま
    const closed = renderFit({ results: list });
    closed.rerender({ results: list, fitReady: true });
    expect((closed.m.jumpTo.mock.calls[0]?.[0] as { zoom: number }).zoom).toBe(
      16,
    );
    cleanup();
    // 読み込み中に一覧を開いていた
    const open = renderFit({ results: list, fitAvoidPanel: true });
    open.rerender({ results: list, fitAvoidPanel: true, fitReady: true });
    expect(open.m.jumpTo).toHaveBeenCalledTimes(1);
    expect(
      (open.m.jumpTo.mock.calls[0]?.[0] as { zoom: number }).zoom,
    ).toBeLessThan(16);
  });
});
