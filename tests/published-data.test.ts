import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isFresh, parseDataset } from '../src/lib/validation';
import { areas, defaultFilters } from '../src/lib/config';
import { searchSpots } from '../src/lib/search';

const data = parseDataset(
  JSON.parse(readFileSync('data/bootstrap-spots.json', 'utf8')),
);

describe('published dataset', () => {
  it('contains no fixture, has evidence, is fresh, and has unique valid IDs', () => {
    expect(data.spots.length).toBeGreaterThan(0);
    for (const spot of data.spots) {
      expect(spot.fixture).toBe(false);
      expect(spot.sourceUrl).toMatch(/^https:\/\//);
      expect(spot.rights.length).toBeGreaterThan(0);
      // Snapshot check: every record was within its recheck window when it was
      // staged (2026-12-05, same content as data/spots/). Short validUntil windows
      // are intentional; expired records are shown with a stale warning in the UI,
      // not hidden.
      expect(isFresh(spot, '2026-12-05')).toBe(true);
    }
  });

  it('finds published spots from the default area and radius and filters by factual seatingTypes', () => {
    const result = searchSpots(
      data.spots,
      areas[0],
      defaultFilters,
      '2026-12-05',
    );
    expect(result.map(({ spot }) => spot.id)).toEqual([
      'osm-bench-5291422940',
      'osm-bench-5291422930',
      'osm-bench-10559301648',
      'osm-bench-10559301646',
      'shirakawa-science-museum-bench',
      'osm-bench-9945170721',
      'osm-bench-6344772940',
      'osm-bench-12135386086',
      'shimozono-park-bench-east',
      'shimozono-park-bench-west',
      'shimozono-park-bench-northwest',
      'osm-bench-5745085309',
      'osm-bench-10015239515',
      'osm-bench-8979383664',
      'nishi-osu-park-bench-east',
      'osm-bench-6944805811',
      'osm-bench-6398525641',
      'tsuruma-park',
      'osm-bench-10031292808',
      'nagoya-subway-station-support-bench',
      'osm-bench-3029248602',
      'meijo-koen-station-support-bench',
      'noritake-garden',
      'osm-bench-12898367449',
    ]);

    const chairSpots = searchSpots(
      data.spots,
      areas[0],
      { ...defaultFilters, seatingType: 'chair' },
      '2026-12-05',
    );
    expect(chairSpots.map(({ spot }) => spot.id)).toEqual(['noritake-garden']);
  });
});
