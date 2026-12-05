import { describe, it, expect } from 'vitest';
import {
  distanceMeters,
  searchSpots,
  type Filters,
  formatDistance,
  calcWalkingMinutes,
  formatWalkingDistance,
  formatWalkingMinutesShort,
  getKeyBadges,
} from '../src/lib/search';
import { parseDataset, type Spot } from '../src/lib/validation';
import { mapLinks } from '../src/lib/mapLinks';
import { defaultFilters, areas } from '../src/lib/config';
import { importCsv, columns } from '../scripts/csv';
import { spot, spots } from './fixtures';
const today = '2026-10-21';
// Sanitized synthetic input used ONLY to exercise validation contracts, never publication.
const record = {
  ...spot,
  id: 'validation-input',
  name: 'Validation input',
  fixture: false,
};
function dataset(changes: Record<string, unknown> = {}) {
  return { schemaVersion: 1, spots: [{ ...record, ...changes }] };
}
function csv(rows: Record<string, unknown>[]) {
  return (
    columns.join(',') +
    '\n' +
    rows
      .map((r) =>
        columns
          .map((c) => '"' + String(r[c] ?? '').replaceAll('"', '""') + '"')
          .join(','),
      )
      .join('\n')
  );
}
describe('distance and filters', () => {
  it('same position and known equatorial distance', () => {
    expect(distanceMeters(spot, spot)).toBe(0);
    expect(distanceMeters({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })).toBeCloseTo(
      111194.93,
      1,
    );
  });
  it('sorts before rounding and breaks ties by ID', () => {
    expect(
      searchSpots([...spots].reverse(), areas[0], defaultFilters, today)[0]
        ?.spot.id,
    ).toBe(spot.id);
    expect(
      searchSpots(
        [
          { ...spot, id: 'b' },
          { ...spot, id: 'a' },
        ],
        spot,
        defaultFilters,
        today,
      ).map((r) => r.spot.id),
    ).toEqual(['a', 'b']);
  });
  it('combines query/category/amenities/seatingType/radius and searches accessNote', () => {
    expect(
      searchSpots(
        spots,
        spot,
        { ...defaultFilters, category: 'rest', seatingType: 'bench' },
        today,
      ),
    ).toHaveLength(2);
    expect(
      searchSpots(
        spots,
        spot,
        { ...defaultFilters, category: 'cafe', query: 'カフェ' },
        today,
      ),
    ).toHaveLength(1);
    expect(
      searchSpots(
        [
          {
            ...spot,
            id: 'spot-with-amenities',
            accessNote: '栄駅2番出口すぐ',
            amenities: {
              indoor: true,
              toilet: true,
              power: true,
              desk: false,
              seatingTypes: ['sofa', 'chair'],
              vendingMachine: true,
            },
          },
          spot,
        ],
        spot,
        {
          ...defaultFilters,
          query: '2番出口',
          indoor: true,
          toilet: true,
          power: true,
          vendingMachine: true,
          seatingType: 'sofa',
        },
        today,
      ),
    ).toHaveLength(1);
    expect(
      searchSpots(spots, spot, { ...defaultFilters, radius: 0 }, today),
    ).toHaveLength(1);
  });
  it('includes exact radius but excludes just below', () => {
    const radius = distanceMeters(spot, spots[1]!);
    expect(
      searchSpots([spots[1]!], spot, { ...defaultFilters, radius }, today),
    ).toHaveLength(1);
    expect(
      searchSpots(
        [spots[1]!],
        spot,
        { ...defaultFilters, radius: radius - 0.01 },
        today,
      ),
    ).toHaveLength(0);
  });
  it('matches facilities fallback when amenities are not explicitly set', () => {
    const res = searchSpots(
      [{ ...spot, facilities: ['屋根付きベンチ', 'トイレ'] }],
      spot,
      { ...defaultFilters, indoor: true, toilet: true },
      today,
    );
    expect(res).toHaveLength(1);
  });
  it('formats straight distances and walking distances (80m = 1 min)', () => {
    expect(formatDistance(0)).toBe('10m未満');
    expect(formatDistance(996)).toBe('約1.0km');
    expect(calcWalkingMinutes(0)).toBe(1);
    expect(calcWalkingMinutes(80)).toBe(1);
    expect(calcWalkingMinutes(210)).toBe(3);
    expect(calcWalkingMinutes(1200)).toBe(15);
    expect(formatWalkingDistance(210)).toBe('ここから210m・徒歩約3分');
    expect(formatWalkingDistance(1200)).toBe('ここから1.2km・徒歩約15分');
  });
});
describe('legacy records', () => {
  it('reads old categories, drops congestion and keeps only exact seat mapping', () => {
    const parsed = parseDataset(
      {
        schemaVersion: 1,
        spots: [
          {
            ...dataset().spots[0],
            id: 'legacy-a',
            category: 'park',
            seatScale: 'many',
            amenities: { crowdLevel: 'quiet', roofLevel: 'outdoor' },
          },
          {
            ...dataset().spots[0],
            id: 'legacy-b',
            category: 'other',
            seatScale: 'few',
          },
        ],
      },
      today,
    ).spots;
    expect(parsed[0]).toMatchObject({ category: 'rest', seatCapacity: '10+' });
    expect(parsed[0]!.amenities).toEqual({ roofLevel: 'outdoor' });
    expect(parsed[1]!.category).toBe('rest');
    expect(parsed[1]!.seatCapacity).toBeUndefined();
    expect('seatScale' in parsed[1]!).toBe(false);
  });
});

describe('publication boundary', () => {
  it('accepts valid schema including extended optional fields', () => {
    expect(parseDataset(dataset(), today).spots).toHaveLength(1);
    expect(
      parseDataset(
        dataset({
          accessNote: '栄駅サカエチカ直結',
          seatCapacity: '10+',
          seatDetail: '約9席（ベンチ3台）',
          amenities: {
            indoor: true,
            toilet: true,
            power: false,
            desk: true,
            seatingTypes: ['bench', 'chair'],
            vendingMachine: true,
          },
          photos: [
            {
              url: '/photos/sakae-bench.jpg',
              caption: 'ベンチ外観',
              role: 'spot',
            },
            {
              url: 'https://example.com/photos/landmark.jpg',
              role: 'landmark',
            },
          ],
        }),
        today,
      ).spots,
    ).toHaveLength(1);
  });
  it.each([
    { fixture: true },
    { lat: 136.9, lon: 35.1 },
    { lat: NaN },
    { cost: 'yes' },
    { sourceUrl: 'javascript:alert(1)' },
    { sourceUrl: 'https://user:pass@example.com' },
    { photos: [{ url: 'javascript:alert(1)' }] },
    { photos: [{ url: '/photos/../secret.jpg' }] },
    { photos: [{ url: 'http://example.com/photo.jpg' }] },
    { seatCapacity: 'huge' },
    { smokingArea: 'indoor' },
    { amenities: { seatingTypes: ['bed'] } },
    { published: false },
    { verifiedAt: '2099-01-01' },
    { verifiedAt: '2026-02-30' },
    { validUntil: '2020-01-01' },
    { name: '架空テスト用' },
    { id: 'fixture-a' },
    { extra: 'secret' },
  ])('rejects unsafe input %j', (input) =>
    expect(() => parseDataset(dataset(input), today)).toThrow(),
  );
  it('rejects duplicated IDs and unknown schema', () => {
    expect(() =>
      parseDataset({ schemaVersion: 1, spots: [record, record] }, today),
    ).toThrow();
    expect(() =>
      parseDataset({ schemaVersion: 2, spots: [] }, today),
    ).toThrow();
  });
  it('never includes unpublished rows in CSV output', () => {
    const output = importCsv(
      csv([
        { ...record, facilities: 'ベンチ|トイレ' },
        { id: 'draft', published: false, name: 'private secret' },
      ]),
      today,
    );
    expect(output.spots).toHaveLength(1);
    expect(JSON.stringify(output)).not.toContain('private secret');
  });
  it('handles quoted commas/newlines and BOM', () => {
    expect(
      importCsv(
        '\ufeff' + csv([{ ...record, conditions: 'a,b\n次の行' }]),
        today,
      ).spots[0]?.conditions,
    ).toBe('a,b\n次の行');
  });
  it('rejects empty coordinates, visibility typos, duplicate headers', () => {
    expect(() => importCsv(csv([{ ...record, lat: '' }]), today)).toThrow();
    expect(() =>
      importCsv(csv([{ ...record, published: 'yes' }]), today),
    ).toThrow();
    expect(() => importCsv('id,id\na,b')).toThrow();
  });
  it('rejects fixtures from CSV', () =>
    expect(() => importCsv(csv([spot]), today)).toThrow());
});
describe('external maps', () => {
  it('uses fixed HTTPS domains, encodes text, excludes origin', () => {
    for (const l of mapLinks({ ...spot, name: 'A & B # 駅' })) {
      const u = new URL(l.href);
      expect(['www.google.com', 'maps.apple.com']).toContain(u.host);
      expect(u.protocol).toBe('https:');
      expect(u.searchParams.has('origin')).toBe(false);
      expect(u.hash).toBe('');
    }
    expect(
      new URL(mapLinks(spot)[1]!.href).searchParams.get('destination'),
    ).toBe('35.1709,136.9084');
    expect(new URL(mapLinks(spot)[2]!.href).searchParams.get('viewpoint')).toBe(
      '35.1709,136.9084',
    );
  });
});

describe('key badges (roof / seats / power / smoking / cost)', () => {
  const labels = (s: Spot) =>
    getKeyBadges(s).map((b) => `${b.kind}:${b.label}:${b.tone}`);

  it('never turns missing evidence into yes/free', () => {
    expect(labels({ ...spot, cost: 'unknown', facilities: [] })).toEqual([
      'roof:屋根？:unknown',
      'seats:座れる人数？:unknown',
      'power:電源？:unknown',
      'cost:料金？:unknown',
    ]);
  });

  it('uses explicit amenities first', () => {
    expect(
      labels({
        ...spot,
        seatCapacity: '3-5',
        amenities: {
          roofLevel: 'roofed',
          powerLevels: ['paid_nearby'],
          costTier: 'conditional_free',
        },
      } as Spot),
    ).toEqual([
      'roof:屋根あり:good',
      'seats:3〜5人座れる:good',
      'power:有料充電あり:caution',
      'cost:条件付き無料:caution',
    ]);
  });

  it('falls back to facility text', () => {
    expect(
      labels({ ...spot, cost: 'paid', facilities: ['屋内', 'コンセント'] }),
    ).toEqual([
      'roof:屋内:good',
      'seats:座れる人数？:unknown',
      'power:電源あり:good',
      'cost:有料:neutral',
    ]);
    expect(labels({ ...spot, facilities: ['屋根なし'] })[0]).toBe(
      'roof:屋根なし:neutral',
    );
  });

  it('shows indoor/outdoor only from the smoking area itself', () => {
    const smoking = (smokingArea?: 'indoor' | 'outdoor') =>
      getKeyBadges({
        ...spot,
        category: 'smoking',
        ...(smokingArea ? { smokingArea } : {}),
      } as Spot).find((b) => b.kind === 'smoking')?.label;
    expect(smoking('outdoor')).toBe('喫煙所・屋外');
    expect(smoking('indoor')).toBe('喫煙所・屋内');
    expect(smoking()).toBe('喫煙所・屋内外？');
    // 施設全体の屋根から喫煙区画の屋内外を推測しない
    expect(
      getKeyBadges({
        ...spot,
        amenities: { smokingLevel: 'allowed', roofLevel: 'indoor' },
      } as Spot).find((b) => b.kind === 'smoking')?.label,
    ).toBe('喫煙所・屋内外？');
    expect(getKeyBadges(spot).some((b) => b.kind === 'smoking')).toBe(false);
  });

  it('filters smoking areas and seat capacity without guessing unknowns', () => {
    const base = { ...spot, fixture: false } as Spot;
    const list = [
      { ...base, id: 'a', category: 'smoking', smokingArea: 'indoor' },
      { ...base, id: 'b', category: 'smoking' },
      { ...base, id: 'c', seatCapacity: '6-10' },
      { ...base, id: 'd' },
    ] as Spot[];
    const ids = (f: Partial<Filters>) =>
      searchSpots(list, spot, { ...defaultFilters, ...f }).map(
        (r) => r.spot.id,
      );
    expect(ids({ smokingAreas: ['indoor'] })).toEqual(['a']);
    expect(ids({ seatCapacities: ['6-10'] })).toEqual(['c']);
  });

  it('formats short walking minutes at 80m/min', () => {
    expect(formatWalkingMinutesShort(0)).toBe('約1分');
    expect(formatWalkingMinutesShort(240)).toBe('約3分');
    expect(formatWalkingMinutesShort(241)).toBe('約4分');
  });
});
