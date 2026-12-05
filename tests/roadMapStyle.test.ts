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
