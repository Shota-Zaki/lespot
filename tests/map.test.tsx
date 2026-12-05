import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect, vi } from 'vitest';
import type { StyleSpecification } from 'maplibre-gl';
import MapView from '../src/components/map/MapView';
import { spot } from './fixtures';

const mapState = vi.hoisted(() => ({
  options: null as unknown,
  map: null as unknown,
  markers: [] as { element: HTMLElement; removed: boolean }[],
}));

vi.mock('maplibre-gl', () => ({
  setWorkerUrl: vi.fn(),
  AttributionControl: class {},
  Map: class {
    listeners = new globalThis.Map<string, Set<() => void>>();
    container: HTMLElement;

    constructor(options: unknown) {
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

it('names markers without numbers, displays spot name label on the right by default, and supports click, keyboard, and selected state', async () => {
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
  expect(marker).toHaveTextContent(spot.name);
  expect(marker.textContent).not.toMatch(/^\d+/);
  expect(marker).toHaveAttribute('data-label-side', 'right');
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
  // MapLibreの.maplibregl-marker（position: absolute）を壊さないため、ピン自身にposition: relative等を設定していないことを保証
  expect(window.getComputedStyle(marker).position).not.toBe('relative');
});

it('switches pin label to the left side only when space on the right is constrained', () => {
  mapState.options = null;
  mapState.map = null;
  mapState.markers = [];
  const results = [
    {
      spot: { ...spot, id: 'center-spot', name: '中央のスポット', lon: 136.9 },
      distance: 10,
    },
    {
      spot: { ...spot, id: 'edge-spot', name: '右端のスポット', lon: 136.98 },
      distance: 20,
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
  const mapInstance = mapState.map as {
    project?: (lngLat: [number, number]) => { x: number; y: number };
    listeners: globalThis.Map<string, Set<() => void>>;
  };
  mapInstance.project = ([lng]) => ({
    x: lng > 136.95 ? 980 : 400,
    y: 300,
  });
  mapInstance.listeners.get('move')?.forEach((fn) => fn());

  const centerPin = screen.getByRole('button', {
    name: '中央のスポットを選択',
  });
  const edgePin = screen.getByRole('button', { name: '右端のスポットを選択' });
  expect(centerPin).toHaveAttribute('data-label-side', 'right');
  expect(edgePin).toHaveAttribute('data-label-side', 'left');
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

it('loads OpenFreeMap bright style with Google Maps-like colors, terrain layers, and Japanese labels', () => {
  mapState.options = null;
  mapState.map = null;
  mapState.markers = [];
  render(
    <MapView results={[]} origin={spot} selected={null} onSelect={vi.fn()} />,
  );

  const options = mapState.options as {
    style: string;
    transformStyle: (
      previous: StyleSpecification | undefined,
      next: StyleSpecification,
    ) => StyleSpecification;
  };
  expect(options.style).toBe('https://tiles.openfreemap.org/styles/bright');
  const styled = options.transformStyle(undefined, {
    version: 8,
    sources: {
      openmaptiles: {
        type: 'vector',
        url: 'https://tiles.openfreemap.org/planet',
      },
    },
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sprite: 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm',
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: { 'background-color': '#f8f4f0' },
      },
      {
        id: 'park',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'park',
        paint: { 'fill-color': '#d8e8c8' },
      },
      {
        id: 'water',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: { 'fill-color': '#AECFE2' },
      },
      {
        id: 'highway-minor',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        paint: { 'line-color': '#eee' },
      },
      {
        id: 'label_town',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        layout: {
          'text-field': ['get', 'name'],
        },
      },
    ],
  } as StyleSpecification);

  expect(styled.layers.map(({ id }) => id)).toEqual([
    'background',
    'park',
    'terrain-relief',
    'landcover-rock',
    'landcover-wetland',
    'water',
    'highway-minor',
    'label_town',
    'mountain-peak-label',
  ]);
  expect(styled.sources).toHaveProperty('ne2_shaded');
  expect(styled.glyphs).toBe(
    'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  );
  expect(styled.sprite).toBe(
    'https://tiles.openfreemap.org/sprites/ofm_f384/ofm',
  );
  const labelLayer = styled.layers.find(({ id }) => id === 'label_town');
  expect(labelLayer?.layout).toHaveProperty('text-field', [
    'coalesce',
    ['get', 'name:ja'],
    ['get', 'name:nonlatin'],
    ['get', 'name'],
  ]);
  expect(styled.sources.openmaptiles).toHaveProperty('attribution');
  expect(
    screen.queryByRole('button', { name: '地図を拡大' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: '地図を縮小' }),
  ).not.toBeInTheDocument();
  const slider = screen.getByRole('slider', { name: /地図の拡大縮小スライド/ });
  expect(slider).toBeInTheDocument();
  fireEvent.keyDown(slider, { key: 'ArrowUp' });
  const mapInstance = mapState.map as {
    setZoom: ReturnType<typeof vi.fn>;
    zoomLevel: number;
  };
  expect(mapInstance.setZoom).toHaveBeenCalled();
  expect(mapInstance.zoomLevel).toBeGreaterThan(14);
  fireEvent.keyDown(slider, { key: 'ArrowDown' });
  expect(mapInstance.zoomLevel).toBeCloseTo(14, 1);
});
