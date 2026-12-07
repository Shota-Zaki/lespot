import type { StyleSpecification } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ATTRIBUTION,
  MAP_STYLE_SOURCE_URL,
  buildMapStyle,
  googleLikeMapStyle,
} from '../src/lib/roadMapStyle';

const rankFilter = [
  'all',
  ['match', ['geometry-type'], ['MultiPoint', 'Point'], true, false],
  ['>=', ['get', 'rank'], 20],
];

function styleWith(layers: unknown[]): StyleSpecification {
  return {
    version: 8,
    sources: {
      openmaptiles: {
        type: 'vector',
        url: 'https://tiles.openfreemap.org/planet',
      },
    },
    layers,
  } as StyleSpecification;
}

function filterOf(style: StyleSpecification, id: string): unknown {
  const layer = style.layers.find((item) => item.id === id);
  return layer && 'filter' in layer ? layer.filter : undefined;
}

/** 施設のレイヤーに足す「出さない施設」の条件（駐車場とバス停）。新しい書き方 */
const notHidden = [
  ['!=', ['get', 'class'], 'parking'],
  ['!=', ['get', 'subclass'], 'parking'],
  ['!=', ['get', 'class'], 'bus'],
  ['!=', ['get', 'subclass'], 'bus_stop'],
];
/** 同じ条件の古い書き方 */
const notHiddenLegacy = [
  ['!=', 'class', 'parking'],
  ['!=', 'subclass', 'parking'],
  ['!=', 'class', 'bus'],
  ['!=', 'subclass', 'bus_stop'],
];

it('hides parking and bus stops from the facility symbol layers and keeps other filters', () => {
  const styled = googleLikeMapStyle(
    styleWith([
      {
        id: 'poi_r20',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'poi',
        filter: rankFilter,
      },
      {
        id: 'poi_plain',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'poi',
      },
      {
        id: 'poi_legacy',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'poi',
        filter: ['all', ['==', '$type', 'Point'], ['>=', 'rank', 20]],
      },
      {
        id: 'label_town',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        filter: ['==', ['get', 'class'], 'town'],
      },
    ]),
  );

  expect(filterOf(styled, 'poi_r20')).toEqual([
    'all',
    rankFilter,
    ...notHidden,
  ]);
  expect(filterOf(styled, 'poi_plain')).toEqual(['all', ...notHidden]);
  expect(filterOf(styled, 'poi_legacy')).toEqual([
    'all',
    ['all', ['==', '$type', 'Point'], ['>=', 'rank', 20]],
    ...notHiddenLegacy,
  ]);
  // 施設以外のレイヤーは変えない
  expect(filterOf(styled, 'label_town')).toEqual([
    '==',
    ['get', 'class'],
    'town',
  ]);
});

it('never mixes the old and new filter syntax when hiding facilities', () => {
  const poi = (id: string, filter: unknown) => ({
    id,
    type: 'symbol',
    source: 'openmaptiles',
    'source-layer': 'poi',
    filter,
  });
  const styled = googleLikeMapStyle(
    styleWith([
      // get も geometry-type も使わない式（以前は古い書き方と取り違えていた）
      poi('zoom_only', ['all', ['>=', ['zoom'], 14]]),
      poi('has_name', ['has', 'name']),
      poi('in_literal', ['in', ['get', 'class'], ['literal', ['a', 'b']]]),
      poi('always', true),
      // 古い書き方
      poi('legacy_in', ['in', 'class', 'shop', 'cafe']),
      poi('legacy_none', ['none', ['==', 'class', 'bus']]),
      poi('legacy_inside_all', ['all', ['has', 'name'], ['==', 'rank', 1]]),
      // 形が分からないものは変えない
      poi('unknown_shape', 'not-a-filter'),
    ]),
  );
  const modern = notHidden;
  const legacy = notHiddenLegacy;
  expect(filterOf(styled, 'zoom_only')).toEqual([
    'all',
    ['all', ['>=', ['zoom'], 14]],
    ...modern,
  ]);
  expect(filterOf(styled, 'has_name')).toEqual([
    'all',
    ['has', 'name'],
    ...modern,
  ]);
  expect(filterOf(styled, 'in_literal')).toEqual([
    'all',
    ['in', ['get', 'class'], ['literal', ['a', 'b']]],
    ...modern,
  ]);
  expect(filterOf(styled, 'always')).toEqual(['all', true, ...modern]);
  expect(filterOf(styled, 'legacy_in')).toEqual([
    'all',
    ['in', 'class', 'shop', 'cafe'],
    ...legacy,
  ]);
  expect(filterOf(styled, 'legacy_none')).toEqual([
    'all',
    ['none', ['==', 'class', 'bus']],
    ...legacy,
  ]);
  expect(filterOf(styled, 'legacy_inside_all')).toEqual([
    'all',
    ['all', ['has', 'name'], ['==', 'rank', 1]],
    ...legacy,
  ]);
  expect(filterOf(styled, 'unknown_shape')).toBe('not-a-filter');
});

it('adds terrain layers, Google Maps-like colors, and Japanese labels while keeping OpenFreeMap glyphs and sprites', () => {
  const styled = googleLikeMapStyle({
    ...styleWith([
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
        layout: { 'text-field': ['get', 'name'] },
      },
    ]),
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sprite: 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm',
  });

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
  const minor = styled.layers.find(({ id }) => id === 'highway-minor');
  expect(minor?.paint).toHaveProperty('line-color', '#ffffff');
});

it('removes bus stops from the transit layer but keeps bus terminals and railway stations', () => {
  const styled = googleLikeMapStyle(
    styleWith([
      {
        id: 'poi_transit',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'poi',
        filter: [
          'match',
          ['get', 'class'],
          ['airport', 'bus', 'rail'],
          true,
          false,
        ],
      },
    ]),
  );
  const filter = filterOf(styled, 'poi_transit');
  expect(filter).toEqual([
    'all',
    ['match', ['get', 'class'], ['airport', 'bus', 'rail'], true, false],
    ...notHidden,
  ]);
  // バス停とバスターミナル（class: bus）はまとめて外し、駅（class: railway）を外す条件は足さない
  const text = JSON.stringify(filter);
  expect(text).not.toContain('railway');
  expect(text).toContain('["!=",["get","class"],"bus"]');
});

it('builds the style with its source, fetch date, and attribution recorded', () => {
  const built = buildMapStyle(
    styleWith([
      {
        id: 'highway-minor',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
      },
    ]),
    '2026-12-06',
  );
  expect(built.metadata).toMatchObject({
    'lespot:source': MAP_STYLE_SOURCE_URL,
    'lespot:fetchedOn': '2026-12-06',
  });
  expect(built.sources.openmaptiles).toHaveProperty('attribution', ATTRIBUTION);
  expect(built.layers.map(({ id }) => id)).toContain('highway-minor');
});

describe('public/map-style.json (npm run map:style の生成物)', () => {
  const style = JSON.parse(
    readFileSync('public/map-style.json', 'utf8'),
  ) as StyleSpecification & { metadata: Record<string, string> };
  const ROAD_CLASSES = [
    'motorway',
    'trunk',
    'primary',
    'secondary',
    'tertiary',
    'minor',
    'service',
    'track',
    'path',
  ];

  it('draws road lines for every road class from motorway to path', () => {
    const roadLines = style.layers.filter(
      (layer) =>
        layer.type === 'line' &&
        'source-layer' in layer &&
        layer['source-layer'] === 'transportation',
    );
    expect(roadLines.length).toBeGreaterThanOrEqual(30);
    const text = JSON.stringify(
      roadLines.map((layer) => ('filter' in layer ? layer.filter : null)),
    );
    for (const roadClass of ROAD_CLASSES)
      expect(text, roadClass).toContain(`"${roadClass}"`);
  });

  it('hides bus stops and parking in every facility layer', () => {
    const poiLayers = style.layers.filter(
      (layer) => 'source-layer' in layer && layer['source-layer'] === 'poi',
    );
    expect(poiLayers.length).toBeGreaterThan(0);
    for (const layer of poiLayers) {
      const filter = 'filter' in layer ? layer.filter : undefined;
      expect(Array.isArray(filter) && filter[0], layer.id).toBe('all');
      for (const condition of notHidden)
        expect(filter, layer.id).toContainEqual(condition);
    }
    // バス停専用のレイヤーや、バス停を出す条件を持つレイヤーがない
    for (const layer of style.layers) {
      expect(layer.id).not.toMatch(/bus/);
      const filter = JSON.stringify('filter' in layer ? layer.filter : null);
      expect(
        filter.replace(
          /\["!=",\["get","(sub)?class"\],"(bus_stop|bus|parking)"\]/g,
          '',
        ),
      ).not.toMatch(/bus_stop|parking/);
    }
  });

  it('uses only OpenFreeMap for tiles, glyphs, and sprites', () => {
    const urls = [
      style.glyphs,
      typeof style.sprite === 'string' ? style.sprite : '',
      ...Object.values(style.sources).flatMap((source) => [
        'url' in source ? source.url : undefined,
        ...('tiles' in source && source.tiles ? source.tiles : []),
      ]),
    ].filter((url): url is string => typeof url === 'string');
    expect(urls.length).toBeGreaterThanOrEqual(4);
    for (const url of urls)
      expect(url).toMatch(/^https:\/\/tiles\.openfreemap\.org\//);
  });

  it('carries the attribution and where it was generated from', () => {
    expect(style.sources.openmaptiles).toHaveProperty(
      'attribution',
      ATTRIBUTION,
    );
    expect(ATTRIBUTION).toContain('OpenFreeMap');
    expect(ATTRIBUTION).toContain('OpenMapTiles');
    expect(ATTRIBUTION).toContain('OpenStreetMap contributors');
    expect(style.metadata['lespot:source']).toBe(MAP_STYLE_SOURCE_URL);
    expect(style.metadata['lespot:fetchedOn']).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
