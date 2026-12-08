import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isFresh, parseDataset } from '../src/lib/validation';
import { areas, defaultFilters } from '../src/lib/config';
import {
  getKeyBadges,
  getSpotAmenityTags,
  searchSpots,
  type Filters,
} from '../src/lib/search';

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

  it('shows roof and power as unknown for every published spot and matches none of them in those filters', () => {
    for (const spot of data.spots) {
      const labels = getKeyBadges(spot).map((badge) => badge.label);
      expect(labels).toContain('屋根？');
      expect(labels).toContain('電源？');
    }
    const count = (filters: Partial<Filters>): number =>
      searchSpots(
        data.spots,
        areas[0],
        { ...defaultFilters, radius: 250000, ...filters },
        '2026-12-05',
      ).length;
    expect(count({})).toBe(data.spots.length);
    expect(count({ indoor: true })).toBe(0);
    expect(count({ power: true })).toBe(0);
    for (const level of ['indoor', 'roofed', 'outdoor'] as const)
      expect(count({ roofLevels: [level] })).toBe(0);
    for (const level of [
      'outlet',
      'usb',
      'both',
      'paid_nearby',
      'none',
    ] as const)
      expect(count({ powerLevels: [level] })).toBe(0);
  });

  it('shows no toilet, desk or vending machine for any published spot and matches none of them in those filters', () => {
    // 公開中の25件は、トイレ・机・自販機の語も amenities の値も持たない（2026-12-08 の打ち消しの読み方の前後で同じ）
    expect(data.spots.length).toBe(25);
    for (const spot of data.spots) {
      const tags = getSpotAmenityTags(spot);
      for (const tag of ['トイレ', '机', '自販機'])
        expect([spot.id, tags.includes(tag)]).toEqual([spot.id, false]);
    }
    const count = (filters: Partial<Filters>): number =>
      searchSpots(
        data.spots,
        areas[0],
        { ...defaultFilters, radius: 250000, ...filters },
        '2026-12-05',
      ).length;
    // 0件が検索範囲の外のせいでないことを先に確かめる（条件なしなら25件すべてが出る）
    expect(count({})).toBe(25);
    expect(count({ toilet: true })).toBe(0);
    expect(count({ desk: true })).toBe(0);
    expect(count({ vendingMachine: true })).toBe(0);
    for (const level of ['yes', 'side_table', 'no'] as const)
      expect(count({ deskLevels: [level] })).toBe(0);
  });

  it('keeps reading added roof and power lines next to the published facility lines, except free-form ones', () => {
    // 公開中の設備の文は、屋根・電源の語を含まない。設備の項目の形に合う文（中立）は、足した「屋根あり」「電源あり」を変えない。
    // noritake-garden の文（「噴水ひろば・せせらぎ周辺に椅子・ベンチ…」）だけは形に合わないので、屋根・電源とも「？」のまま
    const freeForm = ['noritake-garden'];
    expect(data.spots.length).toBe(25);
    for (const spot of data.spots) {
      const labels = getKeyBadges({
        ...spot,
        facilities: [...spot.facilities, '屋根あり', '電源あり'],
      }).map((badge) => badge.label);
      const unknown = freeForm.includes(spot.id);
      expect([
        spot.id,
        labels.includes(unknown ? '屋根？' : '屋根あり'),
      ]).toEqual([spot.id, true]);
      expect([
        spot.id,
        labels.includes(unknown ? '電源？' : '電源あり'),
      ]).toEqual([spot.id, true]);
    }
  });
});
