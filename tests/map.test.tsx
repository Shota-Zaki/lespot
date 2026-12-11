import { act, render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect, vi } from 'vitest';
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
    jumpTo() {}
    panTo() {}
    setStyle = vi.fn();
    fire(event: string) {
      this.listeners.get(event)?.forEach((fn) => fn());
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
  fire: (event: string) => void;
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
