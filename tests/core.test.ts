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
const DESK_LEVELS = ['yes', 'side_table', 'no'] as const;
/** トイレ・机・自販機のワンタップ・設備タグ・検索条件「机の有無」が、同じ区分を見ている（2026-12-08） */
function expectItemAgreement(s: Spot) {
  const found = (filters: Partial<Filters>) =>
    searchSpots([s], s, { ...defaultFilters, ...filters }, today).length === 1;
  const tags = getSpotAmenityTags(s);
  const v = {
    toilet: found({ toilet: true }),
    vendingMachine: found({ vendingMachine: true }),
    desk: found({ desk: true }),
    deskMatches: DESK_LEVELS.filter((lv) => found({ deskLevels: [lv] })),
  };
  expect(tags.includes('トイレ')).toBe(v.toilet);
  expect(tags.includes('自販機')).toBe(v.vendingMachine);
  expect(tags.includes('机')).toBe(v.desk);
  // 机の区分は1つだけ。「机あり」と「机なし」が同時に一致することはない
  expect(v.deskMatches.length).toBeLessThanOrEqual(1);
  expect(v.desk).toBe(
    v.deskMatches.includes('yes') || v.deskMatches.includes('side_table'),
  );
  return v;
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
    expectItemAgreement(s);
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
    // 文の全体が「語＋空白＋なし」の2つだけなら、空白を取り除いて読む（2026-12-08 の2回目に変更。変更前は「屋根？」）
    '屋根 なし',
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
    // かっこをはさむ形は決まった形に合わないので不明（2026-12-08 に変更。変更前は「屋根なし」）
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
    // 文の全体が「語＋空白＋なし」の2つだけなら、空白を取り除いて読む（2026-12-08 の2回目に変更。変更前は「電源？」）
    '電源 なし',
  ];
  // 「USBなし」は USB が無いとだけ読む（2026-12-08 の2回目に変更。変更前は「電源なし」）
  const USB_DENIED = ['USBなし', 'USB無し', 'USB不可', 'USBポートなし'];
  const POWER_UNCLEAR = [
    '充電器の貸出なし',
    '電源タップ持込不可',
    'チャージスポットなし',
    '有料充電なし',
    'コンセントは一部席のみ',
    // 語だけが一致する文は、根拠にしない
    '充電式ライト',
    '電源コード持参',
    // かっこをはさむ形は決まった形に合わないので不明（2026-12-08 に変更。変更前は「電源なし」）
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

  it.each(USB_DENIED)('reads %j as unknown power (no USB only)', (text) => {
    const v = expectAgreement(make({ facilities: [text] }));
    expect(v.power).toBe('電源？');
    expect(v.quickPower).toBe(false);
    expect(v.powerMatches).toEqual([]);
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
    // 営業時間・曜日の文は、電源の時間限定（「平日のみ」）と区別できないので不明（2026-12-08 の2回目に変更。変更前は「電源あり」）
    [['年中無休', '電源あり'], '屋根？', '電源？'],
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
    // 「USBなし」は、USB があるという根拠とだけ矛盾する。ほかの根拠には影響しない（2026-12-08 の2回目に変更）
    for (const denied of USB_DENIED) {
      for (const [changes, power] of [
        [{ facilities: [denied, 'USBあり'] }, '電源？'],
        [{ facilities: ['有料充電スポットあり', denied] }, '有料充電あり'],
        [{ facilities: [denied], amenities: { power: true } }, '電源あり'],
        [
          { facilities: [denied], amenities: { powerLevels: ['outlet'] } },
          '電源あり',
        ],
        [
          { facilities: [denied], amenities: { powerLevels: ['usb'] } },
          '電源？',
        ],
        [
          { facilities: [denied], amenities: { powerLevels: ['both'] } },
          '電源？',
        ],
        [
          { facilities: [denied], amenities: { powerLevel: 'paid_nearby' } },
          '有料充電あり',
        ],
        [
          { facilities: [denied], amenities: { powerLevels: ['none'] } },
          '電源なし',
        ],
      ] as const) {
        const v = expectAgreement(make(changes));
        expect([changes, v.power]).toEqual([changes, power]);
      }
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
      // 読めない文は、屋根の語・電源の語のどちらを含んでいても、屋根・電源の両方を「？」にする
      // （2026-12-08 の修正1周目に変更。変更前は、語を含む側だけ「？」で、もう片方は「屋内」「電源あり」）
      expect(v.roof).toBe('屋根？');
      // 「屋内/屋外」は節が2つとも屋根の決まった形で、屋根どうしが矛盾するだけなので、電源は変えない
      expect(v.power).toBe(text === '屋内/屋外' ? '電源あり' : '電源？');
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
            // 語＋空白＋なし（2026-12-08 の2回目に変更。変更前は「屋根？」）
            ' なし',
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
    const powerAffirmed = {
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
      ...table(['有料', 'は有料'], '有料充電あり'),
    };
    const power = {
      ...powerAffirmed,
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
          // 語＋空白＋なし（2026-12-08 の2回目に変更。変更前は「電源？」）
          ' なし',
        ],
        '電源なし',
      ),
    };
    const paid = table(
      [...HAS, '設置', '設置済み', 'スポット', '器'],
      '有料充電あり',
    );
    const POWER: Record<string, Record<string, string>> = {
      コンセント: power,
      // USB の打ち消しは「USB が無い」とだけ読むので、どの語尾でも「？」（2026-12-08 の2回目に変更。変更前は「電源なし」）
      USB: powerAffirmed,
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
            // 語だけ＋「 なし」だけは、語＋空白＋なしの形として読む（ほかの組は「？」）
            for (const tail of TAILS)
              check(
                term + ending + tail,
                kind,
                ending === '' && tail === ' なし'
                  ? (endings[' なし'] ?? unknown)
                  : unknown,
              );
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
      // 「USBなし」は USB が無いとだけ読む（2026-12-08 の2回目に変更。変更前は「電源なし」）
      ['USBなし', '屋根？', '電源？'],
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

  // 2026-12-08 の2回目：別の文に書いた注記、USBなし、語と語尾の間の空白、東屋、スマホ充電
  const many = (
    lists: string[][],
    amenities?: Record<string, unknown>,
    roof = '屋根？',
    power = '電源？',
  ): Row[] => lists.map((facilities) => [facilities, amenities, roof, power]);

  it.each<Row>([
    // T-A：屋根・電源の語を含まず、設備の項目の形に合わない文が1つでもあれば、屋根・電源とも「？」
    ...many([
      ['電源あり', '有料(1時間100円)'],
      ['電源あり', '1回100円'],
      ['コンセントあり', '使用料あり'],
      ['コンセントあり', '利用はできません'],
      ['コンセントあり', 'ご利用いただけません'],
      ['電源あり', '【注意】故障中'],
      ['電源あり', '2024年撤去'],
      ['コンセント', 'なさそう'],
      ['電源あり', '宿泊者専用'],
      ['電源あり', '平日のみ'],
      ['電源あり', '10時〜18時'],
      ['電源あり', 'Wi-Fiあり', '※どちらも故障中'],
      ['電源あり', 'ベンチ', 'トイレ', '故障中'],
      ['屋根あり', '入口のみ'],
      ['屋根あり', '有料(1時間100円)'],
      ['屋内', 'コンセントあり', '現在閉鎖中'],
      ['電源なし', '2階はあり'],
      ['屋根なし', '一部あり'],
      ['年中無休', '電源あり'],
      ['電源あり', '※現在故障中'],
      ['屋根', 'なし'],
      ['コンセントあり', '一部席のみ'],
      ['コンセントあり', '席によっては使えません'],
      ['コンセントあり', '会員専用席'],
      ['コンセントあり', '一部ベンチ'],
      ['屋根あり', 'ベンチ 故障中'],
      ['屋根あり', '（ベンチ）'],
      ['屋根あり', 'OSM上のタグ：未確認'],
      ['屋根あり', 'トイレなし・現在工事中'],
      ['有料(1時間100円)'],
      // 場所・「専用」の付いた設備・かっこだけ
      ['2階', '屋根あり'],
      ['電源あり', '宿泊者専用ベンチ'],
      ['電源あり', 'ベンチ（背もたれあり）（故障中）'],
    ]),
    // T-B：注記の文と amenities。種類を選んである値は変えない（オーナー判断待ちのまま）
    [['故障中'], { power: true }, '屋根？', '電源？'],
    [['故障中'], { indoor: true }, '屋根？', '電源？'],
    [['テスト用ベンチ'], { power: true, indoor: true }, '屋内', '電源あり'],
    [['故障中'], { powerLevels: ['outlet'] }, '屋根？', '電源あり'],
    [['故障中'], { roofLevel: 'roofed' }, '屋根あり', '電源？'],
    // T-C：設備の項目の形に合う文（中立）は、「あり」「なし」を変えない
    [['段差なし', '電源'], undefined, '屋根？', '電源あり'],
    [['電源', 'Wi-Fiなし'], undefined, '屋根？', '電源あり'],
    [['屋根あり', '有料駐車場あり'], undefined, '屋根あり', '電源？'],
    [['屋根付きベンチ', 'トイレ'], undefined, '屋根あり', '電源？'],
    [['電源あり', 'ベンチ（背もたれあり）'], undefined, '屋根？', '電源あり'],
    [
      [
        '屋根あり',
        'ベンチ（OSM上の記録。現物・空席は未確認）',
        'OSM上のタグ：背もたれなし・金属製・2席（現物未確認）',
      ],
      undefined,
      '屋根あり',
      '電源？',
    ],
    [
      ['屋根あり', '親子ベンチ（交通局の設置案内あり。現況・空席は未確認）'],
      undefined,
      '屋根あり',
      '電源？',
    ],
    [
      ['屋根あり', 'ベンチ（地図上の記録。現在の状態・空席は未確認）'],
      undefined,
      '屋根あり',
      '電源？',
    ],
    [
      [
        'コンセントあり',
        'テーブル席',
        '自販機あり',
        '多目的トイレ',
        '禁煙',
        'フリーWi-Fi',
        'ベンチ3台',
        '木製ベンチ',
        '冷暖房完備',
      ],
      undefined,
      '屋根？',
      '電源あり',
    ],
    [['コンセントあり', 'カウンター席'], undefined, '屋根？', '電源あり'],
    [['屋根あり', '駐輪場'], undefined, '屋根あり', '電源？'],
    // かっこの中身が決まった形に合わない文は注記（修正1周目に変更。変更前は「屋根あり」）
    [['屋根あり', 'トイレ（故障中）'], undefined, '屋根？', '電源？'],
    [['Wi-Fi', '電源あり'], undefined, '屋根？', '電源あり'],
    // 読めない文は、どちらの語を含んでいても両方「？」（修正1周目に変更。変更前は、語を含まない側が「あり」）
    [['屋根は故障中', '電源あり'], undefined, '屋根？', '電源？'],
    [['電源は故障中', '屋根あり'], undefined, '屋根？', '電源？'],
    // 修正1周目：屋根の語を含む注記で「電源あり」「電源なし」と出さない（逆も同じ）
    ...many([
      ['電源あり', '屋内は有料'],
      ['電源あり', '館内利用者のみ'],
      ['コンセントあり', '館内工事中'],
      ['コンセントあり', 'テラス席のみ'],
      ['電源あり', '屋根の下のみ'],
      ['コンセントあり', '※館内は宿泊者専用'],
      ['コンセントあり', '（屋内のみ）'],
      ['有料充電スポット', '館内撤去済み'],
      ['電源なし', '屋内はあり'],
      ['屋根あり', '電源工事のため閉鎖中'],
      ['屋根あり・電源は故障中'],
      ['屋根あり・電源あり・故障中'],
      ['屋根あり', '電源あり・故障中'],
      ['屋内', 'USBメモリ'],
      ['USBなし', 'USB有料'],
      ['USB有料', 'USBなし'],
    ]),
    [['館内工事中'], { power: true }, '屋根？', '電源？'],
    [['充電器の貸出なし'], { indoor: true }, '屋根？', '電源？'],
    // 種類を選んであるスポットは変えない
    [['館内工事中'], { powerLevels: ['outlet'] }, '屋根？', '電源あり'],
    [['電源工事中'], { roofLevel: 'roofed' }, '屋根あり', '電源？'],
    // 読める形だけの文は、今までどおり語ごとに決める
    [['屋根・電源なし'], undefined, '屋根？', '電源なし'],
    [['USB有料'], undefined, '屋根？', '有料充電あり'],
    // 「電源は有料」は有料の電源の決まった形なので読める（good の「電源あり」にはしない）
    [['屋根あり・電源は有料'], undefined, '屋根あり', '有料充電あり'],
    [['電源なし', 'カウンター席あり'], undefined, '屋根？', '電源なし'],
    // 中立の境目：通るもの
    ...many(
      [
        ['屋根あり', '2席'],
        ['屋根あり', '約3席'],
        ['屋根あり', 'カウンター1席'],
        ['屋根あり', '席なし'],
        ['屋根あり', '有料トイレ'],
        ['屋根あり', '無料駐輪場あり'],
        ['屋根あり', '無料Wi-Fi'],
        ['屋根あり', '車椅子用トイレ'],
        ['屋根あり', '子供用ベンチ'],
        ['屋根あり', '喫煙可'],
        ['屋根あり', 'ベンチ（木製・3人掛け）'],
        ['屋根あり', 'ベンチ（現物未確認）'],
        ['屋根あり', 'ベンチ（OpenStreetMap上の記録。現物は未確認）'],
      ],
      undefined,
      '屋根あり',
    ),
    [
      ['屋根あり', '噴水ひろば・せせらぎ周辺に椅子・ベンチ（空席は未確認）'],
      undefined,
      '屋根？',
      '電源？',
    ],
    [['屋根あり', '', '  '], undefined, '屋根あり', '電源？'],
    // T-D：「USBなし」は USB が無いとだけ読む
    ...many([
      ['USBなし'],
      ['USBポートなし'],
      ['USB不可'],
      ['USB無し'],
      ['USBは使えません'],
      ['USBあり', 'USBなし'],
      ['コンセント・USBなし'],
    ]),
    ...many(
      [
        ['コンセントあり', 'USBなし'],
        ['電源あり', 'USBなし'],
      ],
      undefined,
      '屋根？',
      '電源あり',
    ),
    ...many(
      [
        ['コンセントなし', 'USBなし'],
        ['電源なし', 'USBなし'],
      ],
      undefined,
      '屋根？',
      '電源なし',
    ),
    [['有料充電スポット', 'USBなし'], undefined, '屋根？', '有料充電あり'],
    [['USBなし'], { power: true }, '屋根？', '電源あり'],
    [['USBなし'], { powerLevels: ['outlet'] }, '屋根？', '電源あり'],
    [['USBなし'], { powerLevels: ['usb'] }, '屋根？', '電源？'],
    [['USBなし'], { powerLevels: ['both'] }, '屋根？', '電源？'],
    [['USBなし'], { powerLevels: ['paid_nearby'] }, '屋根？', '有料充電あり'],
    [['USBなし'], { powerLevels: ['none'] }, '屋根？', '電源なし'],
    // T-E：文の全体が「語＋空白＋あり・なし」の2つだけのとき、空白を取り除いて読む
    ...many([['屋根 あり'], ['屋根　あり']], undefined, '屋根あり'),
    [['屋根 なし'], undefined, '屋根なし', '電源？'],
    [['コンセント あり'], undefined, '屋根？', '電源あり'],
    [['電源 なし'], undefined, '屋根？', '電源なし'],
    ...many([
      ['USB なし'],
      ['屋根\nなし'],
      ['屋根 無'],
      ['屋根 不明'],
      ['屋根 あり なし'],
      ['屋根 あり 入口のみ'],
      ['屋内 あり'],
      ['コンセント 有料'],
      ['電源 可'],
      ['屋根 あり', '故障中'],
    ]),
    // T-F：東屋・スマホ充電
    ...many(
      [
        ['東屋'],
        ['東屋あり'],
        ['あずまや'],
        ['東屋のベンチ'],
        ['屋根付き東屋'],
      ],
      undefined,
      '屋根あり',
    ),
    ...many([
      ['東屋なし'],
      ['近くに東屋'],
      ['東屋（改修中）'],
      ['東屋', '屋根なし'],
      ['屋根なしの東屋'],
    ]),
    [['東屋'], { roofLevel: 'outdoor' }, '屋根？', '電源？'],
    ...many(
      [['スマホ充電可'], ['スマホ充電できます'], ['携帯充電可']],
      undefined,
      '屋根？',
      '電源あり',
    ),
    ...many([
      ['スマホ充電'],
      ['スマホ充電器'],
      ['スマホ充電不可'],
      ['スマホ充電可（有料）'],
      ['スマホ充電可', '有料'],
    ]),
    // T-G：変えないこと
    ...many([
      ['Wi-Fi・電源あり'],
      ['屋内・冷暖房あり'],
      ['充電スポット'],
      ['充電スポットあり'],
      ['電源あり 有料(1時間100円)'],
      ['コンセントあり 利用はできません'],
    ]),
    [['充電スポット有料'], undefined, '屋根？', '有料充電あり'],
    [['電源あり'], undefined, '屋根？', '電源あり'],
    [['電源なし'], undefined, '屋根？', '電源なし'],
    [['屋根あり・電源あり'], undefined, '屋根あり', '電源あり'],
  ])('%j %j → %s・%s', (facilities, amenities, roof, power) => {
    const changes = { facilities, ...(amenities ? { amenities } : {}) };
    const v = expectAgreement(make(changes));
    expect(v.roof).toBe(roof);
    expect(v.power).toBe(power);
    if (power === '有料充電あり')
      expect(
        getKeyBadges(make(changes)).find((b) => b.kind === 'power')?.tone,
      ).toBe('caution');
  });

  it('reads "USBなし" alone as unknown, not as no power', () => {
    const only = expectAgreement(make({ facilities: ['USBなし'] }));
    expect(only.power).toBe('電源？');
    expect(only.powerMatches).not.toContain('none');
    const both = expectAgreement(
      make({ facilities: ['コンセントなし', 'USBなし'] }),
    );
    expect(both.power).toBe('電源なし');
    expect(both.powerMatches).toEqual(['none']);
    // コンセントはあるが USB は無い：USB の絞り込みには出さない
    const outlet = expectAgreement(
      make({ facilities: ['コンセントあり', 'USBなし'] }),
    );
    expect(outlet.powerMatches).toEqual(['outlet']);
  });

  // 一覧方式の漏れを防ぐ：語を含まない文は、下の「中立の文」に無ければ、どこに置いても屋根・電源とも「？」
  it('turns roof and power unknown for any separate line that is not a plain facility item', () => {
    // テスト側に手書きした、形に合う文（実装の表とは別に持つ）
    const READABLE: [text: string, roof: string, power: string][] = [
      ['屋根', '屋根あり', '電源？'],
      ['屋根あり', '屋根あり', '電源？'],
      ['屋根付きベンチ', '屋根あり', '電源？'],
      ['テラス席', '屋根あり', '電源？'],
      ['東屋', '屋根あり', '電源？'],
      ['屋根 あり', '屋根あり', '電源？'],
      ['屋内', '屋内', '電源？'],
      ['館内の休憩スペース', '屋内', '電源？'],
      ['屋根なし', '屋根なし', '電源？'],
      ['屋根はありません', '屋根なし', '電源？'],
      ['完全屋外', '屋根なし', '電源？'],
      ['コンセント', '屋根？', '電源あり'],
      ['コンセントあり', '屋根？', '電源あり'],
      ['USBポートあり', '屋根？', '電源あり'],
      ['電源あり', '屋根？', '電源あり'],
      ['充電可', '屋根？', '電源あり'],
      ['スマホ充電可', '屋根？', '電源あり'],
      ['電源なし', '屋根？', '電源なし'],
      ['コンセント使用不可', '屋根？', '電源なし'],
      ['充電不可', '屋根？', '電源なし'],
      ['有料充電スポット', '屋根？', '有料充電あり'],
      ['コンセント有料', '屋根？', '有料充電あり'],
      ['屋根あり・電源あり', '屋根あり', '電源あり'],
      ['屋根なし・電源なし', '屋根なし', '電源なし'],
    ];
    // 中立の文（設備の名前・数・あり／なしだけ）
    const NEUTRAL = [
      '喫煙所あり',
      '駐輪場',
      'Wi-Fiなし',
      '段差なし',
      '背もたれなし',
      '禁煙',
      'トイレあり',
      'ベンチ',
      'ベンチ3台',
      '木製ベンチ',
      '3人掛けベンチ',
      'テスト用ベンチ',
      '親子ベンチ',
      '多目的トイレ',
      'フリーWi-Fi',
      '自販機',
      '冷暖房完備',
      '有料駐車場あり',
      'テーブル席',
      'カウンター席',
      '金属製',
      '2席',
      '約3席',
      'カウンター1席',
      '席なし',
      'カウンター席あり',
      '有料トイレ',
      '無料Wi-Fi',
      '車椅子用トイレ',
      '子供用ベンチ',
      '喫煙可',
      'ベンチ（木製・3人掛け）',
      'ベンチ（背もたれあり）',
      'トイレ・自販機',
      'OSM上のタグ：背もたれなし・金属製・2席（現物未確認）',
    ];
    // 語を含まない、中立でない文（注記・場所・時間・料金・無意味な文字列）
    const REMARKS = [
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
      'レストラン',
      '入口付近',
      'バス停',
      '壁なし',
      'zzz',
      '無印良品前',
      // 表 T-A の注記
      '有料(1時間100円)',
      '1回100円',
      '使用料あり',
      '利用はできません',
      'ご利用いただけません',
      '【注意】故障中',
      '2024年撤去',
      'なさそう',
      '平日のみ',
      '10時〜18時',
      '※どちらも故障中',
      '故障中',
      '現在閉鎖中',
      '一部あり',
      '年中無休',
      '※現在故障中',
      'なし',
      'あり',
      '一部席のみ',
      '席によっては使えません',
      '会員専用席',
      '一部ベンチ',
      'ベンチ 故障中',
      '（ベンチ）',
      'OSM上のタグ：未確認',
      'トイレなし・現在工事中',
      // 場所・時間・人・無意味な文字列
      '2階',
      '地下1階',
      '北口',
      '土日祝',
      '24時間',
      '夜間',
      '店舗利用者のみ',
      '子ども用',
      '宿泊者専用ベンチ',
      '一部使用ベンチ',
      'ベンチは撤去',
      'ベンチ（背もたれあり）（故障中）',
      'ロッカー',
      '？',
      '!!',
      'abc123',
      'あいうえお',
      '・',
      // 修正1周目：屋根・電源の語を含む、読めない文
      '屋内は有料',
      '館内利用者のみ',
      '館内工事中',
      'テラス席のみ',
      '屋根の下のみ',
      '※館内は宿泊者専用',
      '（屋内のみ）',
      '館内撤去済み',
      '屋内はあり',
      '電源工事のため閉鎖中',
      '屋根は故障中',
      '電源は故障中',
      '充電式ライト',
      // 「〇〇用」は決めた語だけ
      '会員用テーブル',
      '宿泊者用カウンター',
      '平日用ベンチ',
      '夜間用照明',
      '故障中用ベンチ',
      '撤去予定用ベンチ',
      '会員限定用ベンチ',
      '予約者用テーブル',
      '有料会員用デスク',
      '来館者用ベンチ',
      // 席・座るもの・机の語尾は「あり」「なし」と数だけ
      'カウンター席可',
      'カウンター席不可',
      'テーブル席不可',
      'テーブル席×',
      '席不可',
      '席×',
      'カウンター不可',
      '机不可',
      '座席不可',
      'ベンチ○',
      'トイレ不可',
      // 「有料」は駐車場・駐輪場・トイレの前だけ
      '有料テーブル',
      '有料カウンター',
      '有料デスク',
      '有料の机',
      '有料ベンチ',
      '無料ベンチ',
      '有料Wi-Fi',
      // かっこの中身は決まった形だけ
      '席（一部のみ）',
      'カウンター席（平日のみ）',
      'テーブル（有料・1時間100円）',
      'カウンター（宿泊者専用）',
      '机（予約制）',
      'カウンター席(使用不可)',
      'テーブル席（宿泊者のみ・1時間100円）',
      'カウンター席（電気は使えません）',
      'ベンチ（有料）',
      'トイレ（故障中）',
      'ベンチ（）',
      'ベンチ（背もたれあり・故障中）',
      'ベンチ（未確認）',
    ];
    const labels = (facilities: string[]) => {
      const v = expectAgreement(make({ facilities }));
      return `${v.roof}・${v.power}`;
    };
    const arrangements = (text: string, other: string) => [
      [other, text],
      [text, other],
      [text, 'ベンチ', other],
    ];
    const wrong: string[] = [];
    let checked = 0;
    for (const [text, roof, power] of READABLE) {
      expect([text, labels([text])]).toEqual([text, `${roof}・${power}`]);
      for (const [others, expected] of [
        [NEUTRAL, `${roof}・${power}`],
        [REMARKS, '屋根？・電源？'],
      ] as const)
        for (const other of others)
          for (const facilities of arrangements(text, other)) {
            const got = labels(facilities);
            checked += 1;
            if (got !== expected)
              wrong.push(`${JSON.stringify(facilities)} → ${got}`);
          }
    }
    expect(wrong).toEqual([]);
    expect(REMARKS.length).toBeGreaterThanOrEqual(50);
    expect(checked).toBeGreaterThan(5000);
  }, 30_000);

  // テスト役が足した確認（2026-12-08 の2回目）：計画の表に無い書き方の注記
  const TESTER_POWER = [
    '電源あり',
    'コンセントあり',
    'USBポートあり',
    '充電可',
    'スマホ充電可',
    '電源 あり',
    '各席にコンセントあり',
    '有料充電スポット',
    '電源なし',
  ];
  const TESTER_ROOF = [
    '屋根あり',
    '屋内',
    '東屋',
    '屋根付きベンチ',
    '屋根 あり',
    'テラス席',
    '屋根なし',
  ];
  // 屋根・電源の語を含まない注記（料金・利用不可・故障・時間・一部・人の限定・工事・撤去・予約・未確認）
  const TESTER_REMARKS = [
    '有料です',
    'ゆうりょう',
    'ユウリョウ',
    'ﾕｳﾘｮｳ',
    '有 料',
    '１時間１００円',
    '100円/時',
    '￥１００',
    'コイン式',
    'ワンドリンク制',
    '利用不可',
    '使用不可',
    'つかえません',
    '使用禁止',
    'ＮＧ',
    '×',
    'ダメ',
    'こしょう中',
    'コショウ中',
    '故障してます',
    '破損',
    '停止中',
    '10:00〜18:00',
    '10-18時',
    '平日限定',
    '土日のみ',
    '夜間不可',
    '営業時間内のみ',
    '期間限定',
    '一部',
    '窓際のみ',
    '奥の席だけ',
    '数席のみ',
    '2席のみ',
    'カウンターのみ',
    'カウンター席のみ',
    'テーブル席限定',
    '宿泊者限定',
    '会員のみ',
    '関係者以外不可',
    '要会員登録',
    '工事中',
    '改修中',
    '改装のため閉鎖',
    '立入禁止',
    '撤去済み',
    '撤去予定',
    '廃止',
    'サービス終了',
    'なくなりました',
    '予約制',
    '要予約',
    '受付で申請',
    '未調査',
    '多分あり',
    'あるかも',
    // 設備の項目の形に近いが、合わないもの
    '有料席',
    '有料の席',
    '専用ベンチ',
    '親子専用ベンチ',
    '多目的専用トイレ',
    '有料専用駐車場',
    '一部用ベンチ',
    'ベンチ(故障中',
    'ベンチ故障中)',
    'ベンチ[故障中]',
    'ベンチ【故障中】',
    'ベンチ「故障中」',
    'ベンチ((故障中))',
    'ベンチ(a)(b)',
    '（故障中）ベンチ',
    'ベンチ（故障中）あり',
    'ベンチ:故障中',
    'ベンチ→故障中',
    'ベンチ※故障中',
    'ベンチは故障中',
    'ベンチも有料',
    'ベンチ有料',
    'ベンチのみ',
    'ベンチ専用',
    'トイレ、有料',
    'ベンチ/有料',
    'ベンチ|故障中',
    'ベンチ\n有料',
    'ベンチ\t故障中',
    'OSM上のタグ：故障中',
    'OSM上のタグ：',
    'OSM上のタグ：OSM上のタグ：ベンチ',
    // 設備の項目の修飾・語尾だけ
    '無料',
    'フリー',
    '多目的',
    '親子',
    '可',
    '不可',
    '○',
    '設置済み',
    // 屋根・電源に近いが、語に入っていないもの
    '軒下',
    'アーケード内',
    '庇あり',
    '雨天時は不可',
    '地下',
    'モバイルバッテリーレンタル',
    '給電可',
    'タップあり',
    '停電中',
  ];

  it('tester: turns roof and power unknown for remark lines written in other notations, wherever they are placed', () => {
    const wrong: string[] = [];
    let checked = 0;
    const check = (facilities: string[], amenities?: object) => {
      const v = expectAgreement(
        make({ facilities, ...(amenities ? { amenities } : {}) }),
      );
      checked += 1;
      if (v.roof !== '屋根？' || v.power !== '電源？')
        wrong.push(`${JSON.stringify(facilities)} → ${v.roof}・${v.power}`);
    };
    for (const remark of TESTER_REMARKS) {
      for (const text of [...TESTER_POWER, ...TESTER_ROOF]) {
        check([text, remark]);
        check([remark, text]);
        check([text, 'ベンチ', 'トイレあり', remark]);
      }
      check(['屋根あり', '電源あり', remark]);
      check([remark], { power: true, indoor: true });
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(5000);
  }, 30_000);

  it('tester: never reads a line once a remark is written into the same line', () => {
    const JOINS = [
      '',
      ' ',
      '　',
      '・',
      '、',
      '/',
      '|',
      ':',
      '※',
      ' ※',
      '-',
      '→',
      '\n',
      '\t',
      'は',
      'ですが',
    ];
    const WRAPS = [
      ['(', ')'],
      ['（', '）'],
      ['[', ']'],
      ['【', '】'],
      ['「', '」'],
      [' (', ')'],
    ];
    // 「有料」＋「電源あり」などは有料充電の形に合うので、ここでは料金以外の注記だけを使う
    const remarks = TESTER_REMARKS.filter(
      (remark) => !/^(?:有料|無料|フリー|可|不可|○|×|設置済み)/.test(remark),
    );
    const wrong: string[] = [];
    let checked = 0;
    for (const [texts, kind] of [
      [TESTER_POWER, 'power'],
      [TESTER_ROOF, 'roof'],
    ] as const)
      for (const text of texts)
        for (const remark of remarks) {
          const lines = [
            ...JOINS.flatMap((join) => [
              text + join + remark,
              remark + join + text,
            ]),
            ...WRAPS.flatMap(([open, close]) => [
              text + open + remark + close,
              open + remark + close + text,
            ]),
          ];
          for (const line of lines) {
            const v = expectAgreement(make({ facilities: [line] }));
            checked += 1;
            const got = kind === 'power' ? v.power : v.roof;
            if (got !== (kind === 'power' ? '電源？' : '屋根？'))
              wrong.push(`${JSON.stringify(line)} → ${got}`);
          }
        }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(30000);
  }, 60_000);

  it.each<Row>([
    // 語と語尾の間が空白でないもの・後ろに何か付くものは読まない
    ...many([
      ['屋根\tあり'],
      ['屋根 あり。', '故障中'],
      ['屋根 あり（一部）'],
      ['電源 あり?'],
      ['電源 あり？'],
      ['電源 あり※'],
      ['電源 なし?'],
      ['電源 有料'],
      ['電源 あり 有料'],
      ['有料 充電 あり'],
      ['テラス あり'],
      ['東屋 あり'],
      ['屋根 あり', '屋根 なし'],
      ['電源 あり', '電源 なし'],
    ]),
    [['屋根  あり'], undefined, '屋根あり', '電源？'],
    [['電源 ありません'], undefined, '屋根？', '電源なし'],
    [['屋根 ありません'], undefined, '屋根なし', '電源？'],
    // 東屋：決まった形以外は読まない
    ...many([
      ['東屋風ベンチ'],
      ['東屋跡'],
      ['旧東屋'],
      ['東屋撤去'],
      ['東屋（屋根なし）'],
      ['東屋あり', '屋根はありません'],
      ['屋外の東屋'],
      ['完全屋外の東屋'],
      ['あずまやなし'],
      ['東屋', '屋外'],
      ['アズマヤ'],
      ['四阿'],
    ]),
    [['東屋'], { indoor: true }, '屋根あり', '電源？'],
    // スマホ充電：肯定の語尾だけ
    ...many([
      ['スマホ充電有'],
      ['スマホ充電可?'],
      ['スマホ充電可(1時間100円)'],
      ['スマホ充電可・有料'],
      ['有料スマホ充電可'],
      ['スマホ充電可能性あり'],
      ['スマホ充電可能か不明'],
      ['スマホ充電器貸出あり'],
      ['スマホ充電できません'],
      ['スマホ充電は有料'],
      ['スマホ充電可', '電源なし'],
      ['携帯ショップで充電可'],
      ['PC充電可'],
    ]),
    [['スマホ充電可'], { powerLevels: ['none'] }, '屋根？', '電源？'],
    // USBなし：USB があるという根拠とだけ矛盾する
    ...many([
      ['USBなし', 'USB充電可'],
      ['USBなし', 'USBなし'],
      ['usb無し', 'ｕｓｂポートあり'],
    ]),
    [['USBなし'], { powerLevel: 'usb' }, '屋根？', '電源？'],
    [['USBなし'], { powerLevels: ['outlet', 'usb'] }, '屋根？', '電源？'],
    [['USBなし', '故障中'], { power: true }, '屋根？', '電源？'],
    [['USBなし', 'コンセント有料'], undefined, '屋根？', '有料充電あり'],
  ])('tester: %j %j → %s・%s', (facilities, amenities, roof, power) => {
    const changes = { facilities, ...(amenities ? { amenities } : {}) };
    const v = expectAgreement(make(changes));
    expect(v.roof).toBe(roof);
    expect(v.power).toBe(power);
  });

  // docs/ADDING_SPOTS.md・docs/GEMINI_SPOT_PROMPT.md の「屋根・電源の書き方」に載せた例
  it.each<Row>([
    [['屋根あり', 'Wi-Fiあり'], undefined, '屋根あり', '電源？'],
    [['屋根あり・Wi-Fiあり'], undefined, '屋根？', '電源？'],
    ...many(
      [['屋根あり'], ['屋根付きベンチ'], ['東屋']],
      undefined,
      '屋根あり',
    ),
    [['屋内'], undefined, '屋内', '電源？'],
    [['屋根なし'], undefined, '屋根なし', '電源？'],
    ...many(
      [
        ['コンセントあり'],
        ['USBポートあり'],
        ['電源あり'],
        ['充電可'],
        ['スマホ充電可'],
      ],
      undefined,
      '屋根？',
      '電源あり',
    ),
    [['電源なし'], undefined, '屋根？', '電源なし'],
    ...many(
      [['有料充電スポット'], ['コンセント有料']],
      undefined,
      '屋根？',
      '有料充電あり',
    ),
    ...many([
      ['屋根付きベンチ（3人掛け）'],
      ['Wi-Fi・電源あり'],
      ['充電スポット'],
      ['USBなし'],
      ['コンセントあり ※1時間100円'],
      ['コンセントあり', '1時間100円'],
      ['屋根あり', '電源あり', '2階'],
      ['屋根あり', '電源あり', '平日のみ'],
      ['屋根あり', '電源あり', '入口付近'],
    ]),
    // 読めない文があれば屋根も「？」（修正1周目に変更。変更前は「屋根あり」）
    [['屋根あり', 'コンセントあり ※1時間100円'], undefined, '屋根？', '電源？'],
    ...many([
      ['屋根あり', '電源あり', 'ロッカー'],
      ['屋根あり', '電源あり', 'ベンチ（有料）'],
      ['屋根あり', '電源あり', 'ベンチ（平日のみ）'],
    ]),
    ...many(
      [
        ['屋根あり', '電源あり', 'ベンチ3台'],
        ['屋根あり', '電源あり', 'トイレあり'],
        ['屋根あり', '電源あり', '自販機'],
        ['屋根あり', '電源あり', '背もたれなし'],
        ['屋根あり', '電源あり', 'ベンチ（背もたれあり）'],
      ],
      undefined,
      '屋根あり',
      '電源あり',
    ),
    [[], { roofLevel: 'roofed' }, '屋根あり', '電源？'],
    [[], { powerLevels: ['outlet'] }, '屋根？', '電源あり'],
    [['屋根なし'], { roofLevel: 'indoor' }, '屋根？', '電源？'],
    [['電源なし'], { powerLevels: ['outlet'] }, '屋根？', '電源？'],
  ])(
    'tester: documented example %j %j → %s・%s',
    (facilities, amenities, roof, power) => {
      const changes = { facilities, ...(amenities ? { amenities } : {}) };
      const v = expectAgreement(make(changes));
      expect(v.roof).toBe(roof);
      expect(v.power).toBe(power);
    },
  );

  it('tester: reads 20 lines of 600 characters within a second', () => {
    for (const unit of ['ベンチ', '(', ' ', '宿泊者用', '背もたれなし', '1']) {
      const line = unit.repeat(600).slice(0, 596) + '用ベンチ';
      const started = performance.now();
      getKeyBadges(make({ facilities: Array<string>(20).fill(line) }));
      expect(performance.now() - started).toBeLessThan(1000);
    }
  });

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

// 2026-12-08：トイレ・机・自販機の文の打ち消しと注記（屋根・電源と同じ考え方。NEXT_WORK.md 候補10）
describe('toilet, desk and vending machine: negation and remarks', () => {
  const make = (changes: Record<string, unknown>): Spot =>
    ({ ...spot, facilities: [], ...changes }) as Spot;
  type ItemRow = [
    facilities: string[],
    amenities: Record<string, unknown> | undefined,
    toilet: boolean,
    vendingMachine: boolean,
    desk: (typeof DESK_LEVELS)[number] | null,
  ];
  const each = (
    list: string[][],
    amenities: Record<string, unknown> | undefined,
    toilet: boolean,
    vendingMachine: boolean,
    desk: ItemRow[4],
  ): ItemRow[] =>
    list.map((facilities) => [
      facilities,
      amenities,
      toilet,
      vendingMachine,
      desk,
    ]);
  it.each<ItemRow>([
    // A1 トイレなし
    [['トイレなし'], undefined, false, false, null],
    // A2
    ...each(
      [['トイレ'], ['トイレあり'], ['多目的トイレ'], ['公衆トイレ']],
      undefined,
      true,
      false,
      null,
    ),
    // A3 肯定と打ち消しの両方
    [['トイレあり', 'トイレなし'], undefined, false, false, null],
    // A4 注記付き・ほかの語と1行
    ...each(
      [
        ['トイレ（故障中）'],
        ['トイレなし・現在工事中'],
        ['屋根あり・トイレあり'],
      ],
      undefined,
      false,
      false,
      null,
    ),
    // A5 どの項目の語も含まない読めない行（判断1の既定の案）
    ...each(
      [
        ['トイレあり', '故障中'],
        ['トイレあり', 'ロッカー'],
      ],
      undefined,
      false,
      false,
      null,
    ),
    // A7 語だけの節の後ろに打ち消し
    [['トイレ・自販機なし'], undefined, false, false, null],
    // A8・A9
    ...each(
      [['自販機なし'], ['自動販売機なし']],
      undefined,
      false,
      false,
      null,
    ),
    ...each([['自販機'], ['自動販売機あり']], undefined, false, true, null),
    // A10〜A14 机
    ...each(
      [['机なし'], ['テーブルなし'], ['デスクなし']],
      undefined,
      false,
      false,
      'no',
    ),
    ...each(
      [
        ['机あり'],
        ['テーブル席'],
        ['テーブル3卓'],
        ['テスト用の机（現物は未確認）'],
      ],
      undefined,
      false,
      false,
      'yes',
    ),
    [['サイドテーブルあり'], undefined, false, false, 'side_table'],
    [['サイドテーブルなし'], undefined, false, false, null],
    [['机あり', '机なし'], undefined, false, false, null],
    // A15〜A22 amenities の値と文
    [['トイレなし'], { toilet: true }, false, false, null],
    [['故障中'], { toilet: true }, true, false, null],
    [['トイレあり'], { toilet: false }, false, false, null],
    [['自販機なし'], { vendingMachine: true }, false, false, null],
    [['机あり'], { deskLevel: 'no' }, false, false, null],
    [[], { deskLevel: 'yes', desk: false }, false, false, null],
    [[], { desk: false }, false, false, 'no'],
    [[], { toilet: true, vendingMachine: true, desk: true }, true, true, 'yes'],
    // 実装で決めた順・追加の確認
    [['机あり', 'サイドテーブルあり'], undefined, false, false, 'yes'],
    [
      ['サイドテーブルあり', 'サイドテーブルなし'],
      undefined,
      false,
      false,
      null,
    ],
    [['机あり', 'サイドテーブルなし'], undefined, false, false, 'yes'],
    [['サイドテーブルなし'], { deskLevel: 'side_table' }, false, false, null],
    [['サイドテーブルなし'], { deskLevel: 'yes' }, false, false, 'yes'],
    [['机・椅子なし'], undefined, false, false, null],
    [['テーブルなし'], { desk: true }, false, false, null],
    [['机あり'], { desk: false }, false, false, null],
    [['机なし'], { desk: false }, false, false, 'no'],
    [['トイレ'], { toilet: false }, false, false, null],
    [['トイレなし'], { toilet: false }, false, false, null],
    [[], { toilet: false, vendingMachine: false }, false, false, null],
    // 修正1周目：指定値が「あり」でも、その項目の行が注記付きなら不明（故障中を利用可としない）
    [['トイレ（故障中）'], { toilet: true }, false, false, null],
    [['机（故障中）'], { desk: true }, false, false, null],
    [['机（故障中）'], { deskLevel: 'side_table' }, false, false, null],
    [['自販機（故障中）'], { vendingMachine: true }, false, false, null],
    // 読めない行がどの項目の語も含まなければ、指定値は変えない（A16 と同じ）
    [['故障中'], { desk: true, vendingMachine: true }, false, true, 'yes'],
    // 指定値「なし」は、注記付きの行では変えない
    [['机（故障中）'], { desk: false }, false, false, 'no'],
    // 修正1周目：修飾・数の付いた節の後ろに打ち消しが続けば、その項目は不明
    [['多目的トイレ・自販機なし'], undefined, false, false, null],
    [['トイレ3か所・自販機なし'], undefined, false, false, null],
    [['多目的トイレ・自販機なし'], { toilet: true }, false, false, null],
    [['テーブル席・椅子なし'], undefined, false, false, null],
    // 肯定の語尾が明記されていれば、後ろの打ち消しにかかわらず「あり」
    [['トイレあり・自販機なし'], undefined, true, false, null],
    [['多目的トイレあり・自販機なし'], undefined, true, false, null],
    [['自販機設置・トイレなし'], undefined, false, true, null],
    [['机あり・椅子なし'], undefined, false, false, 'yes'],
    // 修正1周目：屋根・電源と同じ「は・が・も」とコロン
    ...each(
      [
        ['トイレ：あり'],
        ['トイレ:あり'],
        ['トイレがあります'],
        ['トイレもあり'],
      ],
      undefined,
      true,
      false,
      null,
    ),
    [['自販機:あり'], undefined, false, true, null],
    [['机はありません'], undefined, false, false, 'no'],
    [['テーブル:なし'], undefined, false, false, 'no'],
    [['サイドテーブルはあり'], undefined, false, false, 'side_table'],
    // 「×」「不可」・空白入り・場所のメモは今までどおり不明
    ...each(
      [
        ['トイレ×'],
        ['トイレ:×'],
        ['トイレは不可'],
        ['トイレ は なし'],
        ['トイレは2階'],
        ['トイレ:2階'],
      ],
      undefined,
      false,
      false,
      null,
    ),
    [['トイレ:あり'], { toilet: false }, false, false, null],
    [['トイレはなし'], { toilet: true }, false, false, null],
    [['トイレ（故障中）', '自販機あり'], undefined, false, true, null],
    [['トイレあり・自販機'], undefined, true, true, null],
    [['テスト用ベンチ', 'トイレ', '自販機'], undefined, true, true, null],
    [['OSM上のタグ：トイレなし'], undefined, false, false, null],
    // 半角カナはそろえて読む。「語＋空白＋あり」は屋根・電源と違って読まない（2026-12-08 は広げない）
    [['ﾄｲﾚあり', '自販機'], undefined, true, true, null],
    [['トイレ あり'], undefined, false, false, null],
    [['お手洗いあり', '化粧室なし'], undefined, false, false, null],
    [['屋根付きテーブル席'], undefined, false, false, null],
    [['屋根あり', '電源あり', 'トイレあり'], undefined, true, false, null],
  ])(
    '%j %j → toilet %s, vending %s, desk %s',
    (facilities, amenities, toilet, vendingMachine, desk) => {
      const v = expectItemAgreement(
        make({ facilities, ...(amenities ? { amenities } : {}) }),
      );
      expect(v.toilet).toBe(toilet);
      expect(v.vendingMachine).toBe(vendingMachine);
      expect(v.deskMatches).toEqual(desk ? [desk] : []);
    },
  );

  // 公衆トイレの文は断り書き付きで「あり」と読めず、ワンタップ「トイレ」が0件になっていた（2026-12-19 利用者アンケートの報告）
  const REMARK = '公衆トイレ（OpenStreetMap上の記録）（現物・清潔さは未確認）';
  it.each<[string[], Record<string, unknown> | undefined, boolean]>([
    [[REMARK], undefined, true],
    [[REMARK, '音声触知案内板あり'], { roofLevel: 'indoor' }, true],
    [[], undefined, true],
    [[REMARK], { toilet: true }, true],
    [['園内は喫煙禁止', REMARK], undefined, true],
    [[REMARK], { toilet: false }, false],
    [['トイレなし'], undefined, false],
    [['トイレ（故障中）'], undefined, false],
    [[REMARK, '改修工事中'], undefined, false],
    [['公衆トイレ（閉鎖）'], { toilet: true }, false],
    [['トイレは使用禁止'], undefined, false],
    [['現在は利用できません'], undefined, false],
    ...[
      '改修中',
      'トイレ（改修中）',
      'トイレは壊れています',
      'ご利用いただけません',
      'トイレは使用不能',
      '使用を中止しています',
      'トイレは立入禁止',
      'トイレ（修繕中）',
      'トイレ（調整中）',
      'トイレなし・現在はコンビニのみ',
      'トイレ×',
      'トイレ無',
      'トイレはなくなりました',
      '夜間に故障しました',
      '2026年12月20日（日曜日）から当面の間閉鎖しています',
      '月曜日から閉鎖中',
      '12月20日10時から使用禁止',
      '当面の間、24時間閉鎖しています',
      'お手洗いは閉鎖中（自販機は利用可）',
      '便所は使用禁止、ベンチは利用可',
      '電源設備の故障により閉鎖中',
      '2027年3月31日（水曜日）まで閉鎖しています',
      '12月25日（金曜日）まで使用禁止',
      '改修工事を実施しています',
      '2027年3月まで改修工事を行っています',
      'ご利用になれません',
      'ご使用になれません',
    ].flatMap(
      (line): [string[], Record<string, unknown> | undefined, boolean][] => [
        [[line], undefined, false],
        [[line], { toilet: true }, false],
      ],
    ),
    // トイレ以外の話・時間帯の閉鎖・直し終わった記載では消さない
    ...[
      '自販機故障中',
      'ペット同伴の利用禁止',
      '火気使用禁止',
      '夜間は閉鎖',
      '清掃のため利用できない場合があります',
      '2026年改修済み',
      'トイレ無料',
      '園内はボール遊び禁止です',
      '自転車の乗り入れ禁止',
      '改札外からは利用できません',
      '終電後は利用できません',
      '閉館後は利用できません',
      '冬季は閉鎖',
      'トイレ内は喫煙禁止',
      '公衆トイレ（車いす利用不可）',
      '公衆トイレ（2020年改修）',
      '改修工事済み',
      '工事等により利用できない場合があります',
      '行事や工事による規制と現地表示を優先してください',
    ].map((line): [string[], undefined, boolean] => [
      [REMARK, line],
      undefined,
      true,
    ]),
  ])('category toilet: %j %j → toilet %s', (facilities, amenities, toilet) => {
    const changes = { facilities, ...(amenities ? { amenities } : {}) };
    expect(
      expectItemAgreement(make({ ...changes, category: 'toilet' })).toilet,
    ).toBe(toilet);
  });

  it('reads an out-of-service note in conditions for a toilet spot', () => {
    const toilet = (conditions: string, amenities?: Record<string, unknown>) =>
      expectItemAgreement(
        make({
          category: 'toilet',
          facilities: [REMARK],
          conditions,
          ...(amenities ? { amenities } : {}),
        }),
      ).toilet;
    expect(toilet('故障中のため使用禁止')).toBe(false);
    expect(toilet('公園のトイレです。現在は閉鎖中です。')).toBe(false);
    expect(toilet('改修工事中', { toilet: true })).toBe(false);
    expect(toilet('園内は喫煙禁止です。夜間は閉鎖します。')).toBe(true);
    expect(toilet('詳細は https://example.com/?id=1 を参照')).toBe(true);
  });

  it('a rest spot with the same remark, or with a toilet nearby, is still not a toilet match', () => {
    for (const line of [REMARK, '近接トイレあり（約70m圏内・OSM記録）']) {
      const s = make({ category: 'rest', facilities: [line] });
      expect(expectItemAgreement(s).toilet).toBe(false);
    }
  });

  it('reads 「トイレ:あり」「トイレはなし」 as item lines, so roof and power stay readable next to them', () => {
    const label = (s: Spot, kind: string) =>
      getKeyBadges(s).find((b) => b.kind === kind)?.label;
    for (const extra of ['トイレ:あり', 'トイレはなし', '机はありません']) {
      const s = make({ facilities: ['屋根あり', '電源あり', extra] });
      expect([extra, label(s, 'roof'), label(s, 'power')]).toEqual([
        extra,
        '屋根あり',
        '電源あり',
      ]);
    }
    for (const extra of ['トイレ×', 'トイレは2階']) {
      const s = make({ facilities: ['屋根あり', '電源あり', extra] });
      expect([extra, label(s, 'roof'), label(s, 'power')]).toEqual([
        extra,
        '屋根？',
        '電源？',
      ]);
    }
  });

  it('A6: keeps the roof badge when a toilet line sits next to it', () => {
    const s = make({ facilities: ['屋根あり', 'トイレあり'] });
    const v = expectItemAgreement(s);
    expect(v.toilet).toBe(true);
    expect(getKeyBadges(s).find((b) => b.kind === 'roof')?.label).toBe(
      '屋根あり',
    );
  });

  it('A26: reads 20 lines of 600 characters for the amenity tags within a second', () => {
    for (const unit of ['ベンチ', '(', ' ', '宿泊者用', '背もたれなし', '1']) {
      const line = unit.repeat(600).slice(0, 596) + '用ベンチ';
      const started = performance.now();
      getSpotAmenityTags(make({ facilities: Array<string>(20).fill(line) }));
      expect(performance.now() - started).toBeLessThan(1000);
    }
  });
});
