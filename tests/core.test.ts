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
  getSpotAmenityTags,
} from '../src/lib/search';
import { parseDataset, type Spot } from '../src/lib/validation';
import { mapLinks } from '../src/lib/mapLinks';
import { defaultFilters, areas } from '../src/lib/config';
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

// 屋根・電源は、スポットごとに区分を1つ決め、バッジ・ワンタップ・検索条件が同じ判定を使う
describe('roof and power: badges and filters agree', () => {
  const ROOF_LEVELS = ['indoor', 'roofed', 'outdoor'] as const;
  const POWER_LEVELS = [
    'outlet',
    'usb',
    'both',
    'paid_nearby',
    'none',
  ] as const;
  const make = (changes: Record<string, unknown>): Spot =>
    ({ ...spot, facilities: [], ...changes }) as Spot;
  const badge = (s: Spot, kind: 'roof' | 'power') =>
    getKeyBadges(s).find((b) => b.kind === kind)?.label;
  const found = (s: Spot, filters: Partial<Filters>) =>
    searchSpots([s], s, { ...defaultFilters, ...filters }, today).length === 1;
  const roofMatches = (s: Spot) =>
    ROOF_LEVELS.filter((level) => found(s, { roofLevels: [level] }));
  const powerMatches = (s: Spot) =>
    POWER_LEVELS.filter((level) => found(s, { powerLevels: [level] }));

  // [名前, スポットの値, 屋根のバッジ, 電源のバッジ, ワンタップ「屋内」, ワンタップ「充電」]
  const cases: [
    string,
    Record<string, unknown>,
    string,
    string,
    boolean,
    boolean,
  ][] = [
    ['a', { facilities: ['電源あり'] }, '屋根？', '電源あり', false, true],
    ['b', { facilities: ['電源'] }, '屋根？', '電源あり', false, true],
    ['c', { facilities: ['充電可'] }, '屋根？', '電源あり', false, true],
    ['d', { amenities: { power: true } }, '屋根？', '電源あり', false, true],
    ['e', { facilities: ['電源なし'] }, '屋根？', '電源なし', false, false],
    ['f', { amenities: { power: false } }, '屋根？', '電源？', false, false],
    [
      'g',
      { amenities: { power: false }, facilities: ['コンセントあり'] },
      '屋根？',
      '電源あり',
      false,
      true,
    ],
    [
      'h',
      { amenities: { powerLevels: ['none'] } },
      '屋根？',
      '電源なし',
      false,
      false,
    ],
    [
      'i',
      { amenities: { powerLevels: ['paid_nearby'] } },
      '屋根？',
      '有料充電あり',
      false,
      true,
    ],
    ['j', { facilities: ['屋根なし'] }, '屋根なし', '電源？', false, false],
    ['k', { facilities: ['屋根'] }, '屋根あり', '電源？', true, false],
    [
      'l',
      { facilities: ['地下1階の休憩スペース'] },
      '屋根？',
      '電源？',
      false,
      false,
    ],
    [
      'm',
      { facilities: ['地下街の休憩スペース'] },
      '屋内',
      '電源？',
      true,
      false,
    ],
    ['n', { amenities: { indoor: false } }, '屋根？', '電源？', false, false],
    ['o', { amenities: { indoor: true } }, '屋内', '電源？', true, false],
    [
      'p',
      { amenities: { roofLevel: 'outdoor' } },
      '屋根なし',
      '電源？',
      false,
      false,
    ],
    [
      'q',
      { facilities: ['屋内', 'テラス席'] },
      '屋根あり',
      '電源？',
      true,
      false,
    ],
    // 表に無い組み合わせ（打ち消し・有料充電・種類の指定）
    [
      '充電不可',
      { facilities: ['充電不可'] },
      '屋根？',
      '電源なし',
      false,
      false,
    ],
    [
      'コンセントなし',
      { facilities: ['コンセントなし'] },
      '屋根？',
      '電源なし',
      false,
      false,
    ],
    [
      '有料充電',
      { facilities: ['有料充電スポット'] },
      '屋根？',
      '有料充電あり',
      false,
      true,
    ],
    [
      '完全屋外',
      { facilities: ['完全屋外', 'USB'] },
      '屋根なし',
      '電源あり',
      false,
      true,
    ],
    [
      '屋根付き',
      { amenities: { indoor: false }, facilities: ['屋根付きベンチ'] },
      '屋根あり',
      '電源？',
      true,
      false,
    ],
    [
      'outlet',
      { amenities: { powerLevel: 'outlet', roofLevel: 'indoor' } },
      '屋内',
      '電源あり',
      true,
      true,
    ],
  ];

  it.each(cases)(
    'case %s: %j',
    (_name, changes, roof, power, quickIndoor, quickPower) => {
      const s = make(changes);
      expect(badge(s, 'roof')).toBe(roof);
      expect(badge(s, 'power')).toBe(power);
      expect(found(s, { indoor: true })).toBe(quickIndoor);
      expect(found(s, { power: true })).toBe(quickPower);

      // 「屋内・屋根の有無」は、バッジと同じ区分だけに一致する
      expect(roofMatches(s)).toEqual(
        roof === '屋内'
          ? ['indoor']
          : roof === '屋根あり'
            ? ['roofed']
            : roof === '屋根なし'
              ? ['outdoor']
              : [],
      );
      // ワンタップ「屋内」は、バッジが「屋内」「屋根あり」のときだけ
      expect(quickIndoor).toBe(roof === '屋内' || roof === '屋根あり');
      // ワンタップ「充電」は、バッジが「電源あり」「有料充電あり」のときだけ
      expect(quickPower).toBe(power === '電源あり' || power === '有料充電あり');
      // 「充電・電源の有無」の「なし」は、バッジが「電源なし」のときだけ
      expect(found(s, { powerLevels: ['none'] })).toBe(power === '電源なし');
      // バッジが「？」「なし」なら、種類のどれにも一致しない
      if (power === '電源？') expect(powerMatches(s)).toEqual([]);
      if (power === '電源なし') expect(powerMatches(s)).toEqual(['none']);
      if (power === '有料充電あり')
        expect(powerMatches(s)).toEqual(['paid_nearby']);
    },
  );

  it('keeps matching the kind of power from the facility text', () => {
    const s = make({ facilities: ['コンセント', 'USBポート'] });
    expect(powerMatches(s)).toEqual(['outlet', 'usb', 'both']);
    expect(
      powerMatches(make({ amenities: { powerLevels: ['both'] } })),
    ).toEqual(['outlet', 'usb', 'both']);
    // 種類の指定が無い「あり」は、種類のどれにも一致しない（「なし」にも一致しない）
    expect(powerMatches(make({ amenities: { power: true } }))).toEqual([]);
  });
});

// テスト役が足した確認（2026-12-07）：amenities と設備の文の矛盾、種類の混在、全角・半角、文の組み合わせ
describe('roof and power: precedence and combinations', () => {
  const ROOF_LEVELS = ['indoor', 'roofed', 'outdoor'] as const;
  const POWER_LEVELS = [
    'outlet',
    'usb',
    'both',
    'paid_nearby',
    'none',
  ] as const;
  const ROOF_OF: Record<string, readonly string[]> = {
    屋内: ['indoor'],
    屋根あり: ['roofed'],
    屋根なし: ['outdoor'],
    '屋根？': [],
  };
  const make = (changes: Record<string, unknown>): Spot =>
    ({ ...spot, facilities: [], ...changes }) as Spot;
  const view = (s: Spot) => {
    const found = (filters: Partial<Filters>) =>
      searchSpots([s], s, { ...defaultFilters, ...filters }, today).length ===
      1;
    const label = (kind: 'roof' | 'power') =>
      getKeyBadges(s).find((b) => b.kind === kind)?.label ?? '';
    return {
      roof: label('roof'),
      power: label('power'),
      quickIndoor: found({ indoor: true }),
      quickPower: found({ power: true }),
      roofMatches: ROOF_LEVELS.filter((lv) => found({ roofLevels: [lv] })),
      powerMatches: POWER_LEVELS.filter((lv) => found({ powerLevels: [lv] })),
      tags: getSpotAmenityTags(s),
    };
  };
  /** バッジ・ワンタップ・検索条件・設備タグが、同じ区分を見ている */
  const expectAgreement = (s: Spot) => {
    const v = view(s);
    expect(Object.keys(ROOF_OF)).toContain(v.roof);
    expect(v.roofMatches).toEqual(ROOF_OF[v.roof]);
    expect(v.quickIndoor).toBe(v.roof === '屋内' || v.roof === '屋根あり');
    expect(v.tags.includes('屋内')).toBe(v.quickIndoor);
    expect(['電源あり', '有料充電あり', '電源なし', '電源？']).toContain(
      v.power,
    );
    expect(v.quickPower).toBe(
      v.power === '電源あり' || v.power === '有料充電あり',
    );
    expect(v.tags.includes('充電')).toBe(v.quickPower);
    expect(v.powerMatches.includes('none')).toBe(v.power === '電源なし');
    if (v.power === '電源？') expect(v.powerMatches).toEqual([]);
    if (v.power === '電源なし') expect(v.powerMatches).toEqual(['none']);
    if (v.power === '有料充電あり')
      expect(v.powerMatches).toEqual(['paid_nearby']);
    // コンセント・USB の絞り込みに出るのは、バッジが「電源あり」のスポットだけ
    if (v.powerMatches.some((lv) => lv !== 'paid_nearby' && lv !== 'none'))
      expect(v.power).toBe('電源あり');
    return v;
  };

  // [スポットの値, 屋根のバッジ, 電源のバッジ]
  const cases: [Record<string, unknown>, string, string][] = [
    // 屋根：種類の指定（roofLevel）が indoor より先。設備の文と矛盾すれば不明（2026-12-07 に変更）
    [
      { amenities: { roofLevel: 'outdoor' }, facilities: ['屋内'] },
      '屋根？',
      '電源？',
    ],
    [
      { amenities: { roofLevel: 'indoor' }, facilities: ['屋根なし'] },
      '屋根？',
      '電源？',
    ],
    [
      { amenities: { roofLevel: 'indoor' }, facilities: ['屋内ではない'] },
      '屋根？',
      '電源？',
    ],
    [
      { amenities: { roofLevel: 'roofed' }, facilities: ['屋根なし'] },
      '屋根？',
      '電源？',
    ],
    // 矛盾しない設備の文は、種類の指定を変えない
    [
      { amenities: { roofLevel: 'outdoor' }, facilities: ['屋根なし'] },
      '屋根なし',
      '電源？',
    ],
    [
      { amenities: { roofLevel: 'indoor' }, facilities: ['テラス席'] },
      '屋内',
      '電源？',
    ],
    [
      { amenities: { roofLevel: 'roofed' }, facilities: ['屋内ではない'] },
      '屋根あり',
      '電源？',
    ],
    [
      { amenities: { roofLevel: 'outdoor', indoor: true } },
      '屋根なし',
      '電源？',
    ],
    [
      { amenities: { roofLevel: 'roofed', indoor: false } },
      '屋根あり',
      '電源？',
    ],
    // 屋根：indoor: true と設備の文の打ち消しが両方あれば不明（2026-12-07 に変更）。「屋根あり」は indoor: true より先
    [
      { amenities: { indoor: true }, facilities: ['屋根なし'] },
      '屋根？',
      '電源？',
    ],
    [
      { amenities: { indoor: true }, facilities: ['屋内ではない'] },
      '屋根？',
      '電源？',
    ],
    [
      { amenities: { indoor: true }, facilities: ['テラス席'] },
      '屋根あり',
      '電源？',
    ],
    // 肯定と打ち消しが両方あれば不明（2026-12-07 に変更）
    [{ facilities: ['屋根なし', '屋内'] }, '屋根？', '電源？'],
    [{ facilities: ['屋根なしベンチ', '屋根付き東屋'] }, '屋根？', '電源？'],
    [{ facilities: ['屋根付き東屋', '屋根なしベンチ'] }, '屋根？', '電源？'],
    // かっこを含む節は決まった形に合わないので不明（2026-12-08 に変更。変更前は「屋根なし」）
    [{ facilities: ['屋外（屋根なし）'] }, '屋根？', '電源？'],
    [{ facilities: ['屋外(屋根なし)'] }, '屋根？', '電源？'],
    [{ facilities: ['半屋外'] }, '屋根あり', '電源？'],
    [{ facilities: ['高架下のベンチ'] }, '屋根あり', '電源？'],
    [{ facilities: ['館内の休憩スペース'] }, '屋内', '電源？'],
    // 屋根：「屋外」「地下」だけでは決めない（indoor: false が付いていても不明）
    [{ facilities: ['屋外'] }, '屋根？', '電源？'],
    [
      { amenities: { indoor: false }, facilities: ['屋外'] },
      '屋根？',
      '電源？',
    ],
    [
      { amenities: { indoor: false }, facilities: ['地下'] },
      '屋根？',
      '電源？',
    ],
    [{ amenities: {} }, '屋根？', '電源？'],
    // 電源：種類の指定（powerLevels・powerLevel）が power より先。設備の文と矛盾すれば不明（2026-12-07 に変更）
    [
      { amenities: { powerLevels: ['none'] }, facilities: ['コンセントあり'] },
      '屋根？',
      '電源？',
    ],
    [
      { amenities: { powerLevel: 'none' }, facilities: ['有料充電スポット'] },
      '屋根？',
      '電源？',
    ],
    [
      {
        amenities: { powerLevels: ['paid_nearby'] },
        facilities: ['電源なし'],
      },
      '屋根？',
      '電源？',
    ],
    // 矛盾しない設備の文は、種類の指定を変えない
    [
      { amenities: { powerLevels: ['none'] }, facilities: ['電源なし'] },
      '屋根？',
      '電源なし',
    ],
    [
      { amenities: { powerLevels: ['outlet'] }, facilities: ['有料充電なし'] },
      '屋根？',
      '電源あり',
    ],
    [
      {
        amenities: { powerLevels: ['paid_nearby'] },
        facilities: ['コンセントあり'],
      },
      '屋根？',
      '有料充電あり',
    ],
    [
      { amenities: { powerLevels: ['none'], power: true } },
      '屋根？',
      '電源なし',
    ],
    [
      {
        amenities: { powerLevels: ['outlet'] },
        facilities: ['コンセントなし'],
      },
      '屋根？',
      '電源？',
    ],
    [{ amenities: { powerLevel: 'none' } }, '屋根？', '電源なし'],
    [{ amenities: { powerLevel: 'usb', power: false } }, '屋根？', '電源あり'],
    // 電源：種類の混在。コンセント・USB → 有料充電 → なし の順
    [{ amenities: { powerLevels: ['none', 'outlet'] } }, '屋根？', '電源あり'],
    [
      { amenities: { powerLevels: ['none', 'paid_nearby'] } },
      '屋根？',
      '有料充電あり',
    ],
    [
      { amenities: { powerLevels: ['paid_nearby', 'usb'] } },
      '屋根？',
      '電源あり',
    ],
    [{ amenities: { powerLevels: ['both', 'none'] } }, '屋根？', '電源あり'],
    // 電源：空の powerLevels は指定なしと同じ
    [{ amenities: { powerLevels: [] } }, '屋根？', '電源？'],
    [{ amenities: { powerLevels: [], power: false } }, '屋根？', '電源？'],
    [{ amenities: { powerLevels: [], power: true } }, '屋根？', '電源あり'],
    [
      { amenities: { powerLevels: [], powerLevel: 'none' } },
      '屋根？',
      '電源なし',
    ],
    [
      { amenities: { powerLevels: ['usb'], powerLevel: 'none' } },
      '屋根？',
      '電源あり',
    ],
    // 電源：power: true と設備の文の打ち消しが両方あれば不明（2026-12-07 に変更）。power: false は設備の文を打ち消さない
    [
      { amenities: { power: true }, facilities: ['電源なし'] },
      '屋根？',
      '電源？',
    ],
    [
      { amenities: { power: true }, facilities: ['コンセント使用不可'] },
      '屋根？',
      '電源？',
    ],
    [
      { amenities: { power: true }, facilities: ['有料充電なし'] },
      '屋根？',
      '電源あり',
    ],
    [
      { amenities: { power: false }, facilities: ['電源あり'] },
      '屋根？',
      '電源あり',
    ],
    [
      { amenities: { power: false }, facilities: ['電源なし'] },
      '屋根？',
      '電源なし',
    ],
    // 電源：肯定と打ち消しが両方あれば不明（2026-12-07 に変更）
    [{ facilities: ['電源なし', 'コンセントあり'] }, '屋根？', '電源？'],
    [{ facilities: ['コンセントなし', 'USBあり'] }, '屋根？', '電源？'],
    [{ facilities: ['USBあり', 'コンセントなし'] }, '屋根？', '電源？'],
    [{ facilities: ['電源なし', '有料充電スポットあり'] }, '屋根？', '電源？'],
    // 電源：「有料充電なし」は、電源が無いとは言っていない
    [{ facilities: ['有料充電なし'] }, '屋根？', '電源？'],
    [{ facilities: ['有料充電なし', 'コンセントあり'] }, '屋根？', '電源あり'],
    [{ facilities: ['有料充電なし', '電源なし'] }, '屋根？', '電源なし'],
    // 電源：設備の文は コンセント・USB → 有料充電 → 電源・充電 の順
    [{ facilities: ['充電なし'] }, '屋根？', '電源なし'],
    [{ facilities: ['コンセント', '有料充電スポット'] }, '屋根？', '電源あり'],
    [{ facilities: ['有料充電スポット', 'USB'] }, '屋根？', '電源あり'],
    [
      { facilities: ['電源あり', '有料充電スポット'] },
      '屋根？',
      '有料充電あり',
    ],
    [{ facilities: ['ChargeSPOT'] }, '屋根？', '有料充電あり'],
    [{ facilities: ['チャージスポット設置'] }, '屋根？', '有料充電あり'],
    // 全角・半角・大文字小文字
    [{ facilities: ['ｺﾝｾﾝﾄ'] }, '屋根？', '電源あり'],
    [{ facilities: ['ｺﾝｾﾝﾄなし'] }, '屋根？', '電源なし'],
    [{ facilities: ['ＵＳＢ'] }, '屋根？', '電源あり'],
    [{ facilities: ['usbポート'] }, '屋根？', '電源あり'],
    [{ facilities: ['ＣｈａｒｇｅＳＰＯＴ'] }, '屋根？', '有料充電あり'],
    [{ facilities: ['chargespot'] }, '屋根？', '有料充電あり'],
    // 屋根と電源は別々に決まる
    [{ facilities: ['屋根なし', 'コンセントあり'] }, '屋根なし', '電源あり'],
    [{ facilities: ['屋内', '電源なし'] }, '屋内', '電源なし'],
    [
      {
        amenities: { indoor: false, power: false },
        facilities: ['テスト用ベンチ'],
      },
      '屋根？',
      '電源？',
    ],
  ];

  it.each(cases)('%j → %s・%s', (changes, roof, power) => {
    const v = expectAgreement(make(changes));
    expect(v.roof).toBe(roof);
    expect(v.power).toBe(power);
  });

  it('never matches a kind of power for a spot whose text only denies it', () => {
    const only = expectAgreement(make({ facilities: ['コンセントなし'] }));
    expect(only.power).toBe('電源なし');
    expect(only.powerMatches).toEqual(['none']);
    expect(only.quickPower).toBe(false);
    // 「あり」と「なし」が両方書いてあれば不明：種類にも「なし」にも一致しない（2026-12-07 に変更。変更前は「電源なし」）
    for (const facilities of [
      ['コンセントなし', 'USBポート'],
      ['USB', '充電不可'],
      ['有料充電スポット', '電源なし'],
    ]) {
      const v = expectAgreement(make({ facilities }));
      expect(v.power).toBe('電源？');
      expect(v.powerMatches).toEqual([]);
      expect(v.quickPower).toBe(false);
    }
  });

  // レビューの指摘（2026-12-07）：打ち消しの書き方の違いで「あり」と出さない
  const ROOF_DENIED = [
    '屋根無し',
    '屋根ナシ',
    '屋根はなし',
    '屋根はありません',
    '屋根がありません',
    '屋根がない',
    '屋根不可',
    '屋根：なし',
    '屋根:なし',
    '屋根×',
    '屋根なしベンチ',
    '完全屋外',
  ];
  const ROOF_UNCLEAR = [
    '屋根は一部のみ',
    'テラスなし',
    'ひさしなし',
    '屋内ではない',
    '屋内ではありません',
    '屋内なし',
    '館内利用不可',
    '地下街ではない',
    '屋根？',
    // 空白・かっこをはさむ形は決まった形に合わないので不明（2026-12-08 に変更。変更前は「屋根なし」）
    '屋根 なし',
    '屋根(なし)',
    '屋外(屋根なし)',
  ];
  const POWER_DENIED = [
    '電源なし',
    '電源無し',
    '電源ナシ',
    '電源はなし',
    '電源はありません',
    '電源がありません',
    '電源がない',
    '電源不可',
    '電源使用不可',
    '電源利用不可',
    '電源：なし',
    '電源:なし',
    '電源×',
    '充電不可',
    '充電無し',
    '充電できません',
    '充電はできません',
    '充電禁止',
    'コンセント無し',
    'コンセント不可',
    'コンセント使用不可',
    'コンセント使用禁止',
    'コンセント利用不可',
    'コンセントはありません',
    'コンセント利用禁止',
    'USBなし',
    'USB無し',
    'USB不可',
    'USBポートなし',
  ];
  const POWER_UNCLEAR = [
    '充電器の貸出なし',
    '電源タップ持込不可',
    'チャージスポットなし',
    '有料充電なし',
    'コンセントは一部席のみ',
    // 語だけが一致する文は、根拠にしない
    '充電式ライト',
    '電源コード持参',
    // 空白・かっこをはさむ形は決まった形に合わないので不明（2026-12-08 に変更。変更前は「電源なし」）
    '電源 なし',
    '電源(なし)',
  ];

  it.each(ROOF_DENIED)('reads %j as no roof', (text) => {
    const v = expectAgreement(make({ facilities: [text] }));
    expect(v.roof).toBe('屋根なし');
    expect(v.quickIndoor).toBe(false);
    expect(v.roofMatches).toEqual(['outdoor']);
    expect(v.power).toBe('電源？');
  });

  it.each(ROOF_UNCLEAR)('reads %j as unknown roof', (text) => {
    const v = expectAgreement(make({ facilities: [text] }));
    expect(v.roof).toBe('屋根？');
    expect(v.quickIndoor).toBe(false);
    expect(v.roofMatches).toEqual([]);
    expect(v.tags).not.toContain('屋内');
  });

  it.each(POWER_DENIED)('reads %j as no power', (text) => {
    const v = expectAgreement(make({ facilities: [text] }));
    expect(v.power).toBe('電源なし');
    expect(v.quickPower).toBe(false);
    expect(v.powerMatches).toEqual(['none']);
    expect(v.roof).toBe('屋根？');
  });

  it.each(POWER_UNCLEAR)('reads %j as unknown power', (text) => {
    const v = expectAgreement(make({ facilities: [text] }));
    expect(v.power).toBe('電源？');
    expect(v.quickPower).toBe(false);
    expect(v.powerMatches).toEqual([]);
    expect(v.tags).not.toContain('充電');
  });

  // 設備の文1件は、節のすべてが屋根・電源の決まった形に合うときだけ読む
  it.each<[string[], string, string]>([
    [['屋根なし・電源あり'], '屋根なし', '電源あり'],
    [['屋根あり・電源なし'], '屋根あり', '電源なし'],
    [['屋根あり・電源あり'], '屋根あり', '電源あり'],
    [['コンセント USB'], '屋根？', '電源あり'],
    [['屋内／コンセントあり'], '屋内', '電源あり'],
    [['電源無料'], '屋根？', '電源あり'],
    // 別の文（設備の1件）に書いた、屋根・電源でない打ち消しは影響しない
    [['段差なし', '電源'], '屋根？', '電源あり'],
    [['電源', 'Wi-Fiなし'], '屋根？', '電源あり'],
    [['屋根あり', '有料駐車場あり'], '屋根あり', '電源？'],
    [['年中無休', '電源あり'], '屋根？', '電源あり'],
    // 形に合わない節が混ざる文は不明（2026-12-08 の3周目に変更。変更前は「あり」「屋内」。
    // 後ろの節が電源・屋根にかかるかを区別する基準が作れないため）
    [['段差なし・電源あり'], '屋根？', '電源？'],
    [['Wi-Fiなし・電源あり'], '屋根？', '電源？'],
    [['電源あり Wi-Fiなし'], '屋根？', '電源？'],
    [['Wi-Fiなし、コンセントあり'], '屋根？', '電源？'],
    [['禁煙・屋根あり'], '屋根？', '電源？'],
    [['段差なし・屋根付きベンチ'], '屋根？', '電源？'],
    [['屋根付きベンチ 背もたれなし'], '屋根？', '電源？'],
    [['屋内ベンチ／トイレなし'], '屋根？', '電源？'],
    [['屋根あり・壁なし'], '屋根？', '電源？'],
    [['電源あり・Wi-Fiなし'], '屋根？', '電源？'],
    // 「充電スポット」は、有料と書いてあるときだけ読む（3周目に変更。変更前は「電源あり」）
    [['充電スポット'], '屋根？', '電源？'],
    [['充電スポットあり'], '屋根？', '電源？'],
    // かっこを含む節・語だけの節の後ろの打ち消しは不明（2026-12-08 に変更。変更前は「あり」「屋内」）
    [['電源あり（Wi-Fiなし）'], '屋根？', '電源？'],
    [['屋根付きベンチ（背もたれなし）'], '屋根？', '電源？'],
    [['屋内／トイレなし'], '屋根？', '電源？'],
  ])('%j → %s・%s', (facilities, roof, power) => {
    const v = expectAgreement(make({ facilities }));
    expect(v.roof).toBe(roof);
    expect(v.power).toBe(power);
  });

  it('turns a denial into unknown when anything else affirms it', () => {
    for (const denied of ROOF_DENIED) {
      for (const changes of [
        { facilities: [denied, '屋根付き東屋'] },
        { facilities: ['屋内', denied] },
        { facilities: [denied], amenities: { indoor: true } },
        { facilities: [denied], amenities: { roofLevel: 'indoor' } },
        { facilities: [denied], amenities: { roofLevel: 'roofed' } },
      ]) {
        const v = expectAgreement(make(changes));
        expect(v.roof).toBe('屋根？');
        expect(v.quickIndoor).toBe(false);
      }
      expect(
        expectAgreement(
          make({ facilities: [denied], amenities: { roofLevel: 'outdoor' } }),
        ).roof,
      ).toBe('屋根なし');
    }
    for (const denied of POWER_DENIED) {
      for (const changes of [
        { facilities: [denied, 'USBあり'] },
        { facilities: ['有料充電スポットあり', denied] },
        { facilities: [denied], amenities: { power: true } },
        { facilities: [denied], amenities: { powerLevels: ['outlet'] } },
        { facilities: [denied], amenities: { powerLevel: 'paid_nearby' } },
      ]) {
        const v = expectAgreement(make(changes));
        expect(v.power).toBe('電源？');
        expect(v.quickPower).toBe(false);
        expect(v.powerMatches).toEqual([]);
      }
      expect(
        expectAgreement(
          make({ facilities: [denied], amenities: { powerLevels: ['none'] } }),
        ).power,
      ).toBe('電源なし');
    }
  });

  it('agrees for every pair of facility texts under every amenities value', () => {
    const texts = [
      '屋根',
      '屋根あり',
      '屋根付きベンチ',
      '屋根なし',
      '完全屋外',
      '屋外',
      '屋外（屋根なし）',
      '半屋外',
      '屋内',
      '完全屋内',
      '室内',
      '館内',
      '地下',
      '地下街',
      'テラス席',
      'ひさし',
      '高架下',
      '電源',
      '電源あり',
      '電源なし',
      '充電可',
      '充電なし',
      '充電不可',
      'コンセント',
      'コンセントなし',
      'ｺﾝｾﾝﾄ',
      'USB',
      'ＵＳＢ',
      '有料充電スポット',
      'ChargeSPOT',
      'チャージスポット',
      'テスト用ベンチ',
      // 打ち消し・限定の書き方（2026-12-07 に追加）
      '屋根はありません',
      '屋根 なし',
      '屋根は一部のみ',
      '屋内ではない',
      'テラスなし',
      '電源はありません',
      '電源：なし',
      '充電できません',
      'コンセント使用不可',
      'USBなし',
      '有料充電なし',
      '充電器の貸出なし',
      '段差なし・電源あり',
      '禁煙・屋根あり',
      // 決まった形に合わない文・有料・語の前の印（2026-12-08 に追加）
      '屋根（未確認）',
      '屋根・壁なし',
      '屋根・電源なし',
      '〇屋根 ×電源',
      '屋根裏',
      '屋内/屋外',
      'コンセントあり（現在使用不可）',
      'コンセント有料',
      '有料の充電器あり',
      '電源無制限で利用可',
      'USB Type-Cなし',
      'なし',
      '故障中',
      '× 電源',
    ];
    const amenitiesList: (Record<string, unknown> | undefined)[] = [
      undefined,
      {},
      { indoor: true },
      { indoor: false },
      { roofLevel: 'indoor' },
      { roofLevel: 'roofed' },
      { roofLevel: 'outdoor' },
      { power: true },
      { power: false },
      { powerLevel: 'outlet' },
      { powerLevel: 'none' },
      { powerLevels: [] },
      { powerLevels: ['none'] },
      { powerLevels: ['usb'] },
      { powerLevels: ['both'] },
      { powerLevels: ['paid_nearby'] },
      { powerLevels: ['none', 'outlet'] },
      { powerLevels: ['none', 'paid_nearby'] },
      { indoor: false, power: false },
      {
        indoor: true,
        power: true,
        roofLevel: 'outdoor',
        powerLevels: ['none'],
      },
    ];
    let checked = 0;
    for (const amenities of amenitiesList)
      for (const first of texts)
        for (const second of texts) {
          const facilities = first === second ? [first] : [first, second];
          expectAgreement(
            make({ facilities, ...(amenities ? { amenities } : {}) }),
          );
          checked += 1;
        }
    expect(checked).toBe(amenitiesList.length * texts.length * texts.length);
  }, 30_000);

  // 再レビューの指摘（2026-12-08）：決まった形に合わない節は「あり」にも「なし」にもしない
  const UNREADABLE = [
    // 空白・かっこ・記号の後ろ
    '屋根（未確認）',
    '屋根 不明',
    '屋根: 不明',
    '電源（不明）',
    'コンセント 未確認',
    '屋根（一部のみ）',
    '屋根 - なし',
    '屋根 → なし',
    'コンセントあり（現在使用不可）',
    '電源あり（使用禁止）',
    '屋根あり（未確認）',
    'USB Type-Cなし',
    'コンセント 2口 使用不可',
    // 区切りで別れる
    '屋根・壁なし',
    '電源・Wi-Fiなし',
    '屋根は、ありません',
    'コンセントは、ありません',
    '屋根\nなし',
    '電源（故障中・使用不可）',
    '電源あり 現在使用不可',
    '電源あり・故障中',
    '屋根あり 未確認',
    // 語の前の印
    '〇屋根 ×電源',
    '×屋根',
    '×コンセント',
    '× 電源',
    'なし 屋根',
    'NG:電源',
    'なし：屋根',
    '未確認：屋根あり',
    '非屋内',
    '無電源',
    // 一覧に無い言い方
    '屋根がなく',
    '屋根はなく開放的',
    '屋根は未設置',
    '屋根撤去済み',
    '屋根設置予定',
    '屋根工事中',
    '屋根ありかも',
    '屋根の有無',
    '屋根△',
    '屋根❌',
    '屋内ではなく屋外',
    'コンセントはなく',
    'コンセント使用厳禁',
    'コンセントの使用はご遠慮ください',
    'コンセント未設置',
    'コンセント故障中',
    'コンセント撤去済み',
    '充電できず',
    '充電できなくなりました',
    '電源の有無',
    '充電可否は現地で確認',
    '電源設置予定',
    // 別の語
    '屋根裏',
    'USBメモリ',
    'USB扇風機',
    '非常用電源',
    'EV充電器',
    '充電器',
    '館内図',
    '屋内喫煙所あり',
    '地下街へ徒歩1分',
    '半屋内',
    '屋内/屋外',
    '屋内外にベンチ',
    'ひさしぶりに開放',
    // 「なし」とも出さない
    '電源無制限で利用可',
    '充電無制限',
    '電源無償提供',
    '電源不可欠',
    '電源のない席もあり',
    'コンセントなしの席あり',
    '屋根のない席もあり',
    '屋根なしの区画あり',
    '一部屋根なし',
    '屋根:なし（一部あり）',
    '屋根がないわけではない',
    // 有料と書いてあるが、有料充電の決まった形ではない
    'コンセント（有料）',
  ];

  it.each(UNREADABLE)('reads %j as unknown roof and power', (text) => {
    const v = expectAgreement(make({ facilities: [text] }));
    expect(v.roof).toBe('屋根？');
    expect(v.power).toBe('電源？');
    expect(v.quickIndoor).toBe(false);
    expect(v.quickPower).toBe(false);
    expect(v.roofMatches).toEqual([]);
    expect(v.powerMatches).toEqual([]);
  });

  it.each(UNREADABLE)(
    'keeps %j unknown next to indoor: true and power: true',
    (text) => {
      const v = expectAgreement(
        make({ facilities: [text], amenities: { indoor: true, power: true } }),
      );
      // 屋根の語を含む文は屋根を、電源の語を含む文は電源を「？」にする（屋根・電源で同じ向き）
      const hasRoofTerm = /屋[根内外]|館内|地下街|ひさし/.test(text);
      const hasPowerTerm = /コンセント|USB|電源|充電/.test(text);
      expect(v.roof).toBe(hasRoofTerm ? '屋根？' : '屋内');
      expect(v.power).toBe(hasPowerTerm ? '電源？' : '電源あり');
    },
  );

  // 片方だけ読める文・有料・別の文に分かれた打ち消し
  it.each<[string[], Record<string, unknown> | undefined, string, string]>([
    [['屋根・電源なし'], undefined, '屋根？', '電源なし'],
    [['屋根／電源：×'], undefined, '屋根？', '電源なし'],
    [['屋根', 'なし'], undefined, '屋根？', '電源？'],
    [['電源あり', '故障中'], undefined, '屋根？', '電源？'],
    [['屋根なし 一部あり'], undefined, '屋根？', '電源？'],
    // 「有料」と書いた電源は「電源あり」にしない
    [['コンセント有料'], undefined, '屋根？', '有料充電あり'],
    [['コンセントは有料'], undefined, '屋根？', '有料充電あり'],
    [['充電は有料'], undefined, '屋根？', '有料充電あり'],
    [['有料の充電器あり'], undefined, '屋根？', '有料充電あり'],
    [['有料充電あり'], undefined, '屋根？', '有料充電あり'],
    // 限定・決められない節があれば、power: true・indoor: true でも「？」
    [['コンセントは一部席のみ'], { power: true }, '屋根？', '電源？'],
    [['屋根は一部のみ'], { indoor: true }, '屋根？', '電源？'],
    // 種類を選んである値は、はっきり矛盾する文があるときだけ「？」
    [['屋根は一部のみ'], { roofLevel: 'indoor' }, '屋内', '電源？'],
    [['屋外'], { roofLevel: 'indoor' }, '屋根？', '電源？'],
    [['屋外'], { roofLevel: 'roofed' }, '屋根あり', '電源？'],
    [['屋外'], { indoor: true }, '屋根？', '電源？'],
    [
      ['コンセントは一部席のみ'],
      { powerLevels: ['outlet'] },
      '屋根？',
      '電源あり',
    ],
    [['充電式ライト'], { powerLevels: ['none'] }, '屋根？', '電源なし'],
    // 決められない文が1つでもあれば、ほかの文が「あり」「なし」でも「？」
    [['コンセントあり', '充電式ライト'], undefined, '屋根？', '電源？'],
    [['屋根付きベンチ', '屋根（一部のみ）'], undefined, '屋根？', '電源？'],
    [['屋根なし', '屋根の有無'], undefined, '屋根？', '電源？'],
    // 素直な形
    [['屋根付き'], undefined, '屋根あり', '電源？'],
    [['屋根のあるベンチ'], undefined, '屋根あり', '電源？'],
    [['屋内休憩スペース'], undefined, '屋内', '電源？'],
    [['完全屋内'], undefined, '屋内', '電源？'],
    [['コンセント席あり'], undefined, '屋根？', '電源あり'],
    [['USB充電ポートあり'], undefined, '屋根？', '電源あり'],
    [['充電できます'], undefined, '屋根？', '電源あり'],
    [['コンセント利用可'], undefined, '屋根？', '電源あり'],
    [['コンセント・USBあり'], undefined, '屋根？', '電源あり'],
  ])('%j %j → %s・%s', (facilities, amenities, roof, power) => {
    const v = expectAgreement(
      make({ facilities, ...(amenities ? { amenities } : {}) }),
    );
    expect(v.roof).toBe(roof);
    expect(v.power).toBe(power);
    // 有料の電源は good の色にしない
    if (power === '有料充電あり') {
      expect(
        getKeyBadges(make({ facilities })).find((b) => b.kind === 'power')
          ?.tone,
      ).toBe('caution');
    }
  });

  // 一覧方式の漏れを防ぐ：語＋語尾の組み合わせは、下の表（決まった形）に無ければ必ず「？」
  it('reads a term with any ending as unknown unless it is one of the fixed forms', () => {
    const HAS = ['', 'あり', '有り', '有', 'あります', 'ある'];
    const table = (endings: string[], label: string) =>
      Object.fromEntries(endings.map((ending) => [ending, label]));
    const roofed = table(HAS, '屋根あり');
    const indoor = table(HAS, '屋内');
    const ROOF: Record<string, Record<string, string>> = {
      屋根: {
        ...table(
          [
            ...HAS,
            '付き',
            'つき',
            '付',
            '完備',
            '設置済み',
            ':あり',
            '：有',
            'があります',
            'がある',
          ],
          '屋根あり',
        ),
        ...table(
          [
            'なし',
            '無し',
            'ナシ',
            'ない',
            '無い',
            'ありません',
            '不可',
            '×',
            'NG',
            'はなし',
            'はありません',
            'がない',
            'がありません',
            ':なし',
            '：なし',
            'なしです',
            'はないです',
          ],
          '屋根なし',
        ),
      },
      半屋外: roofed,
      高架下: roofed,
      テラス: roofed,
      テラス席: roofed,
      ひさし: roofed,
      屋内: indoor,
      室内: indoor,
      館内: indoor,
      地下街: indoor,
      完全屋外: { '': '屋根なし' },
      屋外: {},
    };
    const power = {
      ...table(
        [
          ...HAS,
          '付き',
          'つき',
          '完備',
          '設置済み',
          '可',
          '可能',
          'OK',
          'できます',
          '無料',
          '利用可',
          '使用可',
          'は利用可',
          'の使用可',
          ':あり',
          'があります',
          'がある',
          'できる',
          '使える',
          '使えます',
          'が使える',
          '○',
          '◎',
          '2口',
        ],
        '電源あり',
      ),
      ...table(
        [
          'なし',
          '無し',
          'ナシ',
          'ない',
          '無い',
          'ありません',
          '不可',
          '禁止',
          '×',
          'NG',
          'できません',
          'できない',
          'はなし',
          'はありません',
          'がない',
          'がありません',
          ':なし',
          '：なし',
          '使用不可',
          '利用不可',
          '使用禁止',
          'の使用不可',
          'なしです',
          'は使えません',
          '使えない',
        ],
        '電源なし',
      ),
      ...table(['有料', 'は有料'], '有料充電あり'),
    };
    const paid = table(
      [...HAS, '設置', '設置済み', 'スポット', '器'],
      '有料充電あり',
    );
    const POWER: Record<string, Record<string, string>> = {
      コンセント: power,
      USB: power,
      電源: power,
      充電: power,
      有料充電: paid,
      ChargeSPOT: paid,
      チャージスポット: paid,
    };
    // 決まった形に無い語尾（未知の文字列を含む）
    const UNKNOWN_ENDINGS = [
      'かも',
      'ありかも',
      'あり?',
      '？',
      'の有無',
      '有無',
      '△',
      '❌',
      '○',
      'x',
      'ゼロ',
      '裏',
      'メモリ',
      '扇風機',
      '図',
      '式ライト',
      'がなく',
      'はなく開放的',
      'は未設置',
      '未設置',
      '撤去済み',
      '設置予定',
      '工事中',
      '故障中',
      '使用厳禁',
      'の使用はご遠慮ください',
      'は使えません',
      'できず',
      'できなくなりました',
      '可否は現地で確認',
      '無制限',
      '無償提供',
      '不可欠',
      'のない席もあり',
      'なしの席あり',
      'なしの区画あり',
      'がないわけではない',
      'ではなく屋外',
      '喫煙所あり',
      'へ徒歩1分',
      '外にベンチ',
      'ぶりに開放',
      'タップ持込不可',
      'コード持参',
      'の貸出なし',
      '（有料）',
      '（未確認）',
      '（一部のみ）',
      '（なし）',
      '(あり)',
      'zzz',
      'あり zzz 不明',
      // 区切りの後ろの、主語の無い打ち消し・状態
      ' なし',
      ' 不明',
      ': 不明',
      ' - なし',
      ' → なし',
      '\nなし',
      'は、ありません',
      '・未確認',
      ' 現在使用不可',
      '・故障中',
      // 区切りの後ろの、別の語の打ち消し（語だけの節の後ろでは決められない）
      '・壁なし',
      '・Wi-Fiなし',
    ];
    // 語の前に付く印・別の語
    const PREFIXES = [
      '×',
      '× ',
      'なし ',
      'なし:',
      '未確認：',
      '非',
      '無',
      '一部',
      'EV',
      '非常用',
      'zzz',
    ];
    // 読めた形の後ろに続くと「決められない」になる節
    const TAILS = [
      ' なし',
      '・未確認',
      ' 現在使用不可',
      '（未確認）',
      '\n故障中',
    ];

    const wrong: string[] = [];
    let checked = 0;
    let readable = 0;
    const check = (text: string, kind: 'roof' | 'power', expected: string) => {
      const v = expectAgreement(make({ facilities: [text] }));
      checked += 1;
      if (v[kind] !== expected)
        wrong.push(`${JSON.stringify(text)} → ${v[kind]}（期待：${expected}）`);
    };
    for (const [kind, forms, unknown] of [
      ['roof', ROOF, '屋根？'],
      ['power', POWER, '電源？'],
    ] as const) {
      const known = [
        ...new Set(Object.values(forms).flatMap((f) => Object.keys(f))),
      ];
      for (const [term, endings] of Object.entries(forms)) {
        for (const ending of [...known, ...UNKNOWN_ENDINGS]) {
          const expected = endings[ending] ?? unknown;
          check(term + ending, kind, expected);
          if (expected !== unknown) {
            readable += 1;
            for (const tail of TAILS)
              check(term + ending + tail, kind, unknown);
          }
          // 語の前に何か付いた節は、決まった形に合わない
          if (Object.hasOwn(endings, ending))
            for (const prefix of PREFIXES)
              check(prefix + term + ending, kind, unknown);
        }
      }
    }
    expect(wrong).toEqual([]);
    // 読めた形（「あり」「なし」「有料充電あり」）は一部だけで、残りはすべて「？」
    expect(readable).toBeGreaterThan(100);
    expect(checked).toBeGreaterThan(readable * 10);
  }, 30_000);

  // 3回目の検証の指摘（2026-12-08）：読めた節の前後に、区切りをはさんで別の節・別の文がある
  // [設備の文, amenities, 屋根, 電源]
  type Row = [string[], Record<string, unknown> | undefined, string, string];
  const invisible = (code: number) => String.fromCharCode(code);
  const one = (texts: string[], roof = '屋根？', power = '電源？'): Row[] =>
    texts.map((text) => [[text], undefined, roof, power]);

  it.each<Row>([
    // F1：「あり」と出さない
    ...one([
      '電源あり （故障中）',
      '電源あり (未確認)',
      '電源あり ※故障中',
      '電源あり 利用できません',
      'コンセントあり、現在は利用できません',
      '電源あり ただし使用不可',
      '電源あり・ベンチにはなし',
      '電源あり 実際はなし',
      '電源あり 2024年に撤去',
      '電源あり 詳細不明',
      '電源あり 【故障中】',
      '屋根あり （未確認）',
      '屋根あり ※一部のみ',
      '屋根あり 入口のみ',
      '屋根付き 駐輪場のみ',
      '屋根付きベンチ （撤去済み）',
      '屋根付きベンチ 現在はありません',
      '屋根あり。（未確認）',
      '屋根あり ：なし',
      '電源あり →なし',
    ]),
    [['電源あり', '※現在故障中'], undefined, '屋根？', '電源？'],
    [['電源あり', '（未確認）'], undefined, '屋根？', '電源？'],
    [['コンセントあり', '現在利用できません'], undefined, '屋根？', '電源？'],
    [['電源あり （故障中）'], { power: true }, '屋根？', '電源？'],
    [['屋根あり 入口のみ'], { indoor: true }, '屋根？', '電源？'],
    // F2：「なし」と出さない
    ...one([
      '電源なし （2階はあり）',
      '電源なし 2階はあり',
      '電源なし カウンター席はあり',
      '電源なし ※一部席あり',
      'コンセントなし 窓側の席のみあり',
      '充電不可 カウンター席は可',
      '電源なし （未確認）',
      '屋根なし （一部あり）',
      '屋根なし ただし東屋あり',
      '屋根なし （未確認）',
      '完全屋外の東屋',
      '屋根なしの東屋',
      '完全屋外の待合室',
    ]),
    [['電源なし', '※カウンター席はあり'], undefined, '屋根？', '電源？'],
    [['屋根なし', '（一部あり）'], undefined, '屋根？', '電源？'],
    // F3：有料と書いた電源を、good の「電源あり」にしない
    ...one([
      'コンセント 有料',
      'コンセント （有料）',
      'コンセントあり 有料',
      'コンセントあり・有料',
      '電源あり、有料',
      '充電スポット 有料',
      '充電可 有料',
      '有料 充電',
      '有料・コンセントあり',
      '電源 1時間100円',
      '電源あり、1時間100円',
      '電源あり 別料金',
      '充電スポット',
      '充電スポットあり',
    ]),
    [['コンセントあり', '有料'], undefined, '屋根？', '電源？'],
    [['電源あり', '1時間100円'], undefined, '屋根？', '電源？'],
    [['充電スポット有料'], undefined, '屋根？', '有料充電あり'],
    [['有料コンセント'], undefined, '屋根？', '有料充電あり'],
    // その電源そのものが有料と書いた文と、無料と読める根拠が両方あれば「？」
    [['コンセントは有料', 'コンセントあり'], undefined, '屋根？', '電源？'],
    [['コンセント有料', 'USBあり'], undefined, '屋根？', '電源？'],
    [['コンセント有料'], { power: true }, '屋根？', '電源？'],
    // F4：有料充電の指定と、有料充電の打ち消しの文は矛盾する
    [['有料充電なし'], { powerLevels: ['paid_nearby'] }, '屋根？', '電源？'],
    [
      ['チャージスポットなし'],
      { powerLevels: ['paid_nearby'] },
      '屋根？',
      '電源？',
    ],
    [['有料充電なし'], { powerLevels: ['outlet'] }, '屋根？', '電源あり'],
    // 語だけ＋印
    ...one([
      '電源 無',
      '電源 x',
      '電源 ✘',
      '電源 -',
      '電源 0口',
      '電源 ゼロ',
      '電源 no',
      '電源 要確認',
      'コンセント 準備中',
      'コンセント0口',
      '屋根 無',
      '屋根 修理中',
    ]),
    [['屋根', '無'], undefined, '屋根？', '電源？'],
    [['電源', '-'], undefined, '屋根？', '電源？'],
    [['なし', '屋根あり'], undefined, '屋根？', '電源？'],
    // 状態・別のもの
    ...one([
      '電源あり 壊れています',
      '電源あり 宿泊者専用',
      '屋内 閉鎖',
      '駐輪場 屋根あり',
      'バス停 屋根付き',
      '屋内 喫煙所あり',
      '館内 レストラン',
      '近くに 地下街',
      '地下街 入口付近',
      'コンセント 現在は使えない状態',
      'コンセント 無印良品前',
    ]),
    // 見えない文字（U+200B・U+00AD・U+2060・U+200E）は取り除いてから読む
    ...one([
      `屋根${invisible(0x200b)}なし（一部あり）`,
      `電源${invisible(0xad)}あり（故障中）`,
      `屋${invisible(0x2060)}根裏`,
      `電源あり${invisible(0x200e)} 故障中`,
      `USB${invisible(0x200b)}メモリ`,
    ]),
    [[`屋根${invisible(0x200b)}なし`], undefined, '屋根なし', '電源？'],
    [[`電${invisible(0xad)}源あり`], undefined, '屋根？', '電源あり'],
    [[`屋${invisible(0x2060)}内`], undefined, '屋内', '電源？'],
    [[`コンセント${invisible(0x200e)}なし`], undefined, '屋根？', '電源なし'],
    // 3周目に足した素直な形
    ...one(
      ['屋根：あり', '屋根:有', '屋根: あり', '屋根があります', '屋根がある'],
      '屋根あり',
    ),
    ...one(['屋根なしです', '屋根はないです', '屋根: なし'], '屋根なし'),
    ...one(
      [
        'コンセント：あり',
        '電源：あり',
        'コンセントが使える',
        'コンセント使えます',
        '電源使用できます',
        '充電利用できます',
        '充電できる',
        '各席にコンセントあり',
        '全席コンセントあり',
        'カウンター席にコンセントあり',
        'コンセント付き席',
        'コンセント2口',
        '電源○',
        '電源◎',
        '充電無料',
      ],
      '屋根？',
      '電源あり',
    ),
    ...one(
      ['電源なしです', 'コンセントは使えません', '電源: なし'],
      '屋根？',
      '電源なし',
    ),
  ])('%j %j → %s・%s', (facilities, amenities, roof, power) => {
    const v = expectAgreement(
      make({ facilities, ...(amenities ? { amenities } : {}) }),
    );
    expect(v.roof).toBe(roof);
    expect(v.power).toBe(power);
  });

  // 形に合う文の前後に、区切りをはさんで何かを足したら、足したものが形の一覧に無い限り必ず「？」
  it('reads a fixed form as unknown once anything else is written before or after it', () => {
    // テスト側に手書きした、形に合う文（実装の表とは別に持つ）
    const READABLE: [text: string, roof: string, power: string][] = [
      ['屋根', '屋根あり', '電源？'],
      ['屋根あり', '屋根あり', '電源？'],
      ['屋根:あり', '屋根あり', '電源？'],
      ['屋根があります', '屋根あり', '電源？'],
      ['屋根付きベンチ', '屋根あり', '電源？'],
      ['テラス席', '屋根あり', '電源？'],
      ['高架下のベンチ', '屋根あり', '電源？'],
      ['半屋外', '屋根あり', '電源？'],
      ['ひさしあり', '屋根あり', '電源？'],
      ['屋内', '屋内', '電源？'],
      ['完全屋内', '屋内', '電源？'],
      ['館内の休憩スペース', '屋内', '電源？'],
      ['地下街', '屋内', '電源？'],
      ['屋根なし', '屋根なし', '電源？'],
      ['屋根はありません', '屋根なし', '電源？'],
      ['屋根なしです', '屋根なし', '電源？'],
      ['屋根なしベンチ', '屋根なし', '電源？'],
      ['完全屋外', '屋根なし', '電源？'],
      ['コンセント', '屋根？', '電源あり'],
      ['コンセントあり', '屋根？', '電源あり'],
      ['各席にコンセントあり', '屋根？', '電源あり'],
      ['コンセント2口', '屋根？', '電源あり'],
      ['コンセント付き席', '屋根？', '電源あり'],
      ['USB', '屋根？', '電源あり'],
      ['USBポートあり', '屋根？', '電源あり'],
      ['電源', '屋根？', '電源あり'],
      ['電源あり', '屋根？', '電源あり'],
      ['電源○', '屋根？', '電源あり'],
      ['充電可', '屋根？', '電源あり'],
      ['充電できます', '屋根？', '電源あり'],
      ['電源無料', '屋根？', '電源あり'],
      ['電源なし', '屋根？', '電源なし'],
      ['電源はありません', '屋根？', '電源なし'],
      ['コンセント使用不可', '屋根？', '電源なし'],
      ['コンセントは使えません', '屋根？', '電源なし'],
      ['USBなし', '屋根？', '電源なし'],
      ['充電不可', '屋根？', '電源なし'],
      ['有料充電スポット', '屋根？', '有料充電あり'],
      ['ChargeSPOT', '屋根？', '有料充電あり'],
      ['チャージスポット設置', '屋根？', '有料充電あり'],
      ['コンセント有料', '屋根？', '有料充電あり'],
      ['有料の充電器あり', '屋根？', '有料充電あり'],
      ['屋根あり・電源あり', '屋根あり', '電源あり'],
      ['屋根なし・電源なし', '屋根なし', '電源なし'],
    ];
    const SEPARATORS = [' ', '　', '、', '。', '・', '/', '\n', ''];
    // 形の一覧に無い節（屋根・電源の語は含まない）
    const OTHERS = [
      '（故障中）',
      '(未確認)',
      '※故障中',
      '利用できません',
      '現在は利用できません',
      'ただし使用不可',
      'ベンチにはなし',
      '実際はなし',
      '2024年に撤去',
      '詳細不明',
      '【故障中】',
      '※一部のみ',
      '入口のみ',
      '駐輪場のみ',
      '（撤去済み）',
      '現在はありません',
      '→なし',
      '（2階はあり）',
      '2階はあり',
      'カウンター席はあり',
      '※一部席あり',
      '窓側の席のみあり',
      'カウンター席は可',
      '（一部あり）',
      'ただし東屋あり',
      '有料',
      '（有料）',
      '1時間100円',
      '別料金',
      '無',
      'x',
      '✘',
      '-',
      '0口',
      'ゼロ',
      'no',
      '要確認',
      '準備中',
      '修理中',
      '壊れています',
      '宿泊者専用',
      '閉鎖',
      '喫煙所あり',
      'レストラン',
      '入口付近',
      '駐輪場',
      'バス停',
      'Wi-Fiなし',
      '段差なし',
      '壁なし',
      '背もたれなし',
      '禁煙',
      'トイレあり',
      'ベンチ',
      'zzz',
      '無印良品前',
    ];
    // 区切りなしでつなぐと、別の決まった形になるもの（「屋内ベンチ」「コンセント有料」「有料コンセント」「電源利用できません」）
    const GLUE_MAKES_A_FORM = new Set(['ベンチ', '有料', '利用できません']);

    // 前提：形に合う文は、単独ならそのとおりに読める
    for (const [text, roof, power] of READABLE) {
      const v = expectAgreement(make({ facilities: [text] }));
      expect([text, v.roof, v.power]).toEqual([text, roof, power]);
    }
    const wrong: string[] = [];
    let checked = 0;
    for (const [text] of READABLE)
      for (const separator of SEPARATORS)
        for (const other of OTHERS) {
          if (separator === '' && GLUE_MAKES_A_FORM.has(other)) continue;
          for (const facility of [
            text + separator + other,
            other + separator + text,
          ]) {
            const v = expectAgreement(make({ facilities: [facility] }));
            checked += 1;
            if (v.roof !== '屋根？' || v.power !== '電源？')
              wrong.push(`${JSON.stringify(facility)} → ${v.roof}・${v.power}`);
          }
        }
    expect(wrong).toEqual([]);
    expect(OTHERS.length).toBeGreaterThanOrEqual(50);
    expect(checked).toBeGreaterThan(30000);
  }, 30_000);

  it('does not show roof or power as present, absent or matching when nothing says so', () => {
    for (const changes of [
      {},
      { facilities: ['テスト用ベンチ', 'トイレ', '自販機'] },
      { amenities: { indoor: false, power: false } },
      { amenities: { toilet: true, desk: true, wifiLevel: 'yes' } },
      { facilities: ['地下1階', '屋外'] },
    ]) {
      const v = expectAgreement(make(changes));
      expect(v.roof).toBe('屋根？');
      expect(v.power).toBe('電源？');
      expect(v.quickIndoor).toBe(false);
      expect(v.quickPower).toBe(false);
      expect(v.roofMatches).toEqual([]);
      expect(v.powerMatches).toEqual([]);
    }
  });
});
