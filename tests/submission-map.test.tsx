import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import MapView from '../src/components/map/MapView';
import type { PublicSubmission } from '../src/lib/submissionRules';
import { spot } from './fixtures';

// 地図（MapLibre）の代わり。ピンの要素を地図の入れ物に足すだけの最小限のもの。
const mapState = vi.hoisted(() => ({
  container: null as HTMLElement | null,
  center: { lat: 35.1709, lng: 136.9084 },
  listeners: new Map<string, Set<() => void>>(),
  jumps: [] as unknown[],
}));

vi.mock('maplibre-gl', () => ({
  setWorkerUrl: vi.fn(),
  AttributionControl: class {},
  Map: class {
    constructor(options: { container: HTMLElement }) {
      mapState.container = options.container;
    }
    addControl() {
      return this;
    }
    on(event: string, callback: () => void) {
      const set = mapState.listeners.get(event) ?? new Set();
      set.add(callback);
      mapState.listeners.set(event, set);
      return this;
    }
    off(event: string, callback: () => void) {
      mapState.listeners.get(event)?.delete(callback);
      return this;
    }
    getCenter() {
      return mapState.center;
    }
    getBounds() {
      return {
        getNorth: () => 36,
        getSouth: () => 34,
        getEast: () => 138,
        getWest: () => 136,
      };
    }
    getZoom() {
      return 16;
    }
    jumpTo(target: unknown) {
      mapState.jumps.push(target);
    }
    panTo() {}
    remove() {}
  },
  Marker: class {
    element: HTMLElement;
    position = { lat: 0, lng: 0 };
    constructor(options: { element: HTMLElement }) {
      this.element = options.element;
    }
    setLngLat([lng, lat]: [number, number]) {
      this.position = { lat, lng };
      return this;
    }
    addTo() {
      mapState.container?.appendChild(this.element);
      return this;
    }
    getElement() {
      return this.element;
    }
    getLngLat() {
      return this.position;
    }
    remove() {
      this.element.remove();
      return this;
    }
  },
}));

const submission: PublicSubmission = {
  id: 'sub-1',
  name: '架空テスト用の投稿ベンチ',
  category: 'rest',
  lat: 35.171,
  lon: 136.909,
  cost: 'unknown',
  note: '',
  authorName: 'のだ',
  publishedBy: 'users',
};

it('draws user posts as their own kind of pin, apart from operator spots', () => {
  const onSelect = vi.fn();
  const onSelectSubmission = vi.fn();
  const base = {
    results: [{ spot, distance: 0 }],
    origin: spot,
    selected: null,
    onSelect,
    submissions: [submission],
    onSelectSubmission,
  };
  const { rerender } = render(<MapView {...base} />);

  const spotPin = screen.getByRole('button', { name: `${spot.name}を選択` });
  const postPin = screen.getByRole('button', {
    name: '架空テスト用の投稿ベンチ（利用者の投稿）を選択',
  });
  // 見た目を分ける（別のクラス、しずく形のアイコンなし）
  expect(postPin.className).not.toBe(spotPin.className);
  expect(postPin.querySelector('svg')).toBeNull();
  expect(postPin).toHaveAttribute('title', expect.stringContaining('利用者'));

  fireEvent.click(postPin);
  expect(onSelectSubmission).toHaveBeenCalledWith('sub-1');
  expect(onSelect).not.toHaveBeenCalled();

  rerender(<MapView {...base} selectedSubmission="sub-1" />);
  expect(postPin).toHaveAttribute('aria-pressed', 'true');
  expect(spotPin).toHaveAttribute('aria-pressed', 'false');

  rerender(<MapView {...base} submissions={[]} />);
  expect(
    screen.queryByRole('button', { name: /利用者の投稿/ }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: `${spot.name}を選択` }),
  ).toBeInTheDocument();
});

it('reports the map center after every move and jumps to a previewed place', () => {
  const onCenterChange = vi.fn();
  const base = {
    results: [],
    origin: spot,
    selected: null,
    onSelect: vi.fn(),
    onCenterChange,
  };
  const { rerender } = render(<MapView {...base} />);
  expect(onCenterChange).toHaveBeenLastCalledWith({
    lat: 35.1709,
    lon: 136.9084,
  });

  // 操作によらない移動（ピンを選んだときなど）でも、中心は伝える
  mapState.center = { lat: 35.18, lng: 136.92 };
  mapState.listeners.get('moveend')?.forEach((listener) => listener());
  expect(onCenterChange).toHaveBeenLastCalledWith({ lat: 35.18, lon: 136.92 });

  mapState.jumps = [];
  rerender(<MapView {...base} preview={{ lat: 35.16, lon: 136.9 }} />);
  expect(mapState.jumps).toEqual([{ center: [136.9, 35.16], zoom: 17 }]);
});

it('names the current location marker as an image', () => {
  // 役割の無い div に aria-label を付けると axe の aria-prohibited-attr になる
  render(
    <MapView
      results={[]}
      origin={spot}
      selected={null}
      onSelect={vi.fn()}
      userLocation={{ lat: 35.16543, lon: 136.90217, accuracy: 20 }}
    />,
  );
  const marker = screen.getByRole('img', { name: '現在地' });
  expect(marker).toHaveAttribute('role', 'img');
  expect(marker).toHaveAttribute('aria-label', '現在地');
  expect(marker.tagName).toBe('DIV');
});
