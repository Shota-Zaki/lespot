import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isFresh, parseDataset } from '../src/lib/validation';

const prepared = parseDataset(
  JSON.parse(readFileSync('data/prepared-spots.json', 'utf8')),
  '2026-12-05',
);

describe('prepared registration dataset', () => {
  it('passes the admin save validation and is fresh on the re-verification date', () => {
    expect(prepared.spots.length).toBe(25);
    for (const spot of prepared.spots) {
      expect(spot.fixture).toBe(false);
      expect(spot.verifiedAt).toBe('2026-12-05');
      expect(isFresh(spot, '2026-12-05')).toBe(true);
    }
  });

  it('keeps unknown cost for mapped benches and cites OpenStreetMap', () => {
    for (const spot of prepared.spots.filter((s) =>
      s.id.startsWith('osm-bench-'),
    )) {
      expect(spot.cost).toBe('unknown');
      expect(spot.rights).toContain('OpenStreetMap contributors');
      expect(spot.sourceUrl).toBe(
        `https://www.openstreetmap.org/node/${spot.id.slice('osm-bench-'.length)}`,
      );
    }
  });
});
