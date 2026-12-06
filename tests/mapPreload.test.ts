import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  MAP_TILE_ORIGIN,
  mapPreloadTags,
  styleOrigins,
} from '../scripts/mapPreload';

const style: unknown = JSON.parse(
  readFileSync('public/map-style.json', 'utf8'),
);

it('only uses the OpenFreeMap origin from the published style', () => {
  expect(styleOrigins(style)).toEqual([MAP_TILE_ORIGIN]);
});

it('emits exactly one crossorigin preconnect to the tile host and nothing else', () => {
  expect(mapPreloadTags(style)).toEqual([
    {
      tag: 'link',
      attrs: { rel: 'preconnect', href: MAP_TILE_ORIGIN, crossorigin: true },
    },
  ]);
});

it('emits nothing when the style uses other origins or none', () => {
  const other = {
    sources: {
      a: { type: 'vector', url: 'https://example.com/tiles.json' },
      b: { type: 'raster', tiles: ['/local/{z}/{x}/{y}.png'] },
    },
    glyphs: 'https://fonts.example.org/{fontstack}/{range}.pbf',
  };
  expect(styleOrigins(other)).toEqual([
    'https://fonts.example.org',
    'https://example.com',
  ]);
  expect(mapPreloadTags(other)).toEqual([]);
  expect(mapPreloadTags(null)).toEqual([]);
  expect(mapPreloadTags({ sources: { a: { url: 42 } } })).toEqual([]);
});
