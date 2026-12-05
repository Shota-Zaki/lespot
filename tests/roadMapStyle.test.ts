import type { StyleSpecification } from 'maplibre-gl';
import { expect, it } from 'vitest';
import { googleLikeMapStyle } from '../src/lib/roadMapStyle';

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

it('hides parking from the facility symbol layers and keeps other filters', () => {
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

  const notParking = [
    ['!=', ['get', 'class'], 'parking'],
    ['!=', ['get', 'subclass'], 'parking'],
  ];
  expect(filterOf(styled, 'poi_r20')).toEqual([
    'all',
    rankFilter,
    ...notParking,
  ]);
  expect(filterOf(styled, 'poi_plain')).toEqual(['all', ...notParking]);
  expect(filterOf(styled, 'poi_legacy')).toEqual([
    'all',
    ['all', ['==', '$type', 'Point'], ['>=', 'rank', 20]],
    ['!=', 'class', 'parking'],
    ['!=', 'subclass', 'parking'],
  ]);
  // 施設以外のレイヤーは変えない
  expect(filterOf(styled, 'label_town')).toEqual([
    '==',
    ['get', 'class'],
    'town',
  ]);
});

it('never mixes the old and new filter syntax when hiding parking', () => {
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
  const modern = [
    ['!=', ['get', 'class'], 'parking'],
    ['!=', ['get', 'subclass'], 'parking'],
  ];
  const legacy = [
    ['!=', 'class', 'parking'],
    ['!=', 'subclass', 'parking'],
  ];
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
