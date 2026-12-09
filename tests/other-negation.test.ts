import { describe, expect, it } from 'vitest';
import {
  getKeyBadges,
  getSpotAmenityTags,
  hasSeatingType,
  hasSmokingSpace,
  matchesAcLevel,
  matchesSmokingLevel,
  matchesWifiLevel,
  searchSpots,
  type Filters,
} from '../src/lib/search';
import { defaultFilters } from '../src/lib/config';
import type { SeatingType, Spot } from '../src/lib/validation';
import { spot } from './fixtures';

// 2026-12-08：喫煙・Wi-Fi・空調・椅子の種類の文の打ち消し（トイレ・机・自販機と同じ読み方）
const today = '2026-10-21';
const SMOKING_LEVELS = ['allowed', 'no_smoking_nearby', 'no_smoking'] as const;
const WIFI_LEVELS = ['yes', 'no'] as const;
const AC_LEVELS = ['strong', 'weak', 'none'] as const;
const SEATING_TYPES = [
  'bench',
  'chair',
  'sofa',
  'bench_backrest',
  'bench_backless',
  'single_chair',
  'counter',
  'other',
] as const satisfies readonly SeatingType[];
const SEAT_TAGS: Partial<Record<SeatingType, string>> = {
  bench: 'ベンチ',
  chair: '椅子',
  sofa: 'ソファ',
  counter: 'カウンター',
};

const make = (
  facilities: string[],
  extra: Partial<Spot> & { amenities?: Record<string, unknown> } = {},
) =>
  ({
    ...spot,
    category: 'rest',
    conditions: '',
    facilities,
    ...extra,
  }) as Spot;

const found = (s: Spot, filters: Partial<Filters>) =>
  searchSpots([s], s, { ...defaultFilters, ...filters }, today).length === 1;

/**
 * ワンタップ・検索条件・設備タグ・バッジを外から見た結果。どれも同じ判定になっていることも確かめる（A-X1）
 */
function observe(s: Spot) {
  const tags = getSpotAmenityTags(s);
  const quick = found(s, { smokingSpace: true });
  expect(hasSmokingSpace(s)).toBe(quick);
  expect(tags.includes('喫煙スペース')).toBe(quick);
  const smoking = SMOKING_LEVELS.filter((lv) => {
    const hit = found(s, { smokingLevels: [lv] });
    expect(matchesSmokingLevel(s, lv)).toBe(hit);
    return hit;
  });
  expect(found(s, { smokingLevels: [...SMOKING_LEVELS] })).toBe(
    smoking.length > 0,
  );
  const badge =
    getKeyBadges(s).find((b) => b.kind === 'smoking')?.label ?? null;
  // バッジは喫煙スペースがあるときか、近くに喫煙所があるときだけ
  expect(badge !== null).toBe(quick || smoking.includes('no_smoking_nearby'));
  const wifi = WIFI_LEVELS.filter((lv) => {
    const hit = found(s, { wifiLevels: [lv] });
    expect(matchesWifiLevel(s, lv)).toBe(hit);
    return hit;
  });
  expect(tags.includes('Wi-Fi')).toBe(wifi.includes('yes'));
  const ac = AC_LEVELS.filter((lv) => {
    const hit = found(s, { acLevels: [lv] });
    expect(matchesAcLevel(s, lv)).toBe(hit);
    return hit;
  });
  const seating = SEATING_TYPES.filter((type) => {
    const hit = found(s, { seatingTypes: [type] });
    expect(hasSeatingType(s, type)).toBe(hit);
    expect(found(s, { seatingType: type })).toBe(hit);
    const tag = SEAT_TAGS[type];
    if (tag) expect(tags.includes(tag)).toBe(hit);
    return hit;
  });
  return {
    quick,
    smoking: smoking.join(','),
    badge,
    wifi: wifi.join(','),
    ac: ac.join(','),
    seating: seating.join(','),
    toilet: found(s, { toilet: true }),
    roof: getKeyBadges(s).find((b) => b.kind === 'roof')?.label,
  };
}

const NO_SMOKING = { quick: false, smoking: '', badge: null };

describe('A-S：喫煙', () => {
  it.each([
    // S1：打ち消し
    [['喫煙スペースなし'], NO_SMOKING],
    [['喫煙所はありません'], NO_SMOKING],
    [['喫煙ルームなし'], NO_SMOKING],
    [['近くに喫煙所なし'], NO_SMOKING],
    // S2：喫煙所の語だけ
    [['喫煙所'], { quick: true, smoking: '', badge: '喫煙所・屋内外？' }],
    [['喫煙スペース'], { quick: true, smoking: '', badge: '喫煙所・屋内外？' }],
    [['分煙'], { quick: true, smoking: '', badge: '喫煙所・屋内外？' }],
    // S3：喫煙所あり
    [
      ['喫煙所あり'],
      { quick: true, smoking: 'no_smoking_nearby', badge: '近くに喫煙所' },
    ],
    [
      ['近くに喫煙所あり'],
      { quick: true, smoking: 'no_smoking_nearby', badge: '近くに喫煙所' },
    ],
    // S4：喫煙可
    [
      ['喫煙可'],
      { quick: true, smoking: 'allowed', badge: '喫煙所・屋内外？' },
    ],
    [
      ['喫煙可能'],
      { quick: true, smoking: 'allowed', badge: '喫煙所・屋内外？' },
    ],
    // S5：禁煙
    [['禁煙'], { quick: false, smoking: 'no_smoking', badge: null }],
    [['全面禁煙'], { quick: false, smoking: 'no_smoking', badge: null }],
    // S6
    [
      ['禁煙', '喫煙所あり'],
      { quick: true, smoking: 'no_smoking_nearby', badge: '近くに喫煙所' },
    ],
    // S7：食い違い・注記付き・読めない行
    [['喫煙所あり', '喫煙所なし'], NO_SMOKING],
    [['禁煙', '喫煙可'], NO_SMOKING],
    [['喫煙所（故障中）'], NO_SMOKING],
    [['喫煙所は2階'], NO_SMOKING],
    [['喫煙所・トイレなし'], NO_SMOKING],
    [['喫煙所あり', '故障中'], NO_SMOKING],
  ])('%j', (facilities, expected) => {
    expect(observe(make(facilities))).toMatchObject(expected);
  });

  it('「喫煙所・トイレなし」のトイレは「なし」', () => {
    const s = make(['喫煙所・トイレなし']);
    expect(observe(s).toilet).toBe(false);
    expect(getSpotAmenityTags(make(['トイレ']))).toContain('トイレ');
  });

  it('S8・S9：conditions の文は読まない', () => {
    expect(
      observe(make([], { conditions: 'ゴミは持ち帰り、園内禁煙。' })),
    ).toMatchObject(NO_SMOKING);
    expect(
      observe(make([], { conditions: '喫煙所はありません。' })).quick,
    ).toBe(false);
    expect(
      observe(make([], { conditions: '喫煙所あり。', seatDetail: '喫煙可' })),
    ).toMatchObject(NO_SMOKING);
  });

  it('S10：category smoking は文に関係なく喫煙スペースあり', () => {
    const s = make(['喫煙所なし'], { category: 'smoking' });
    expect(observe(s).quick).toBe(true);
  });

  it('S11〜S13：指定値と文の食い違いは不明', () => {
    expect(
      observe(make(['禁煙'], { amenities: { smokingLevel: 'allowed' } })),
    ).toMatchObject(NO_SMOKING);
    expect(
      observe(
        make(['喫煙所（故障中）'], { amenities: { smokingLevel: 'allowed' } }),
      ),
    ).toMatchObject(NO_SMOKING);
    expect(
      observe(make(['故障中'], { amenities: { smokingLevel: 'allowed' } })),
    ).toMatchObject({ quick: true, smoking: 'allowed' });
    expect(
      observe(
        make(['喫煙所あり'], { amenities: { smokingLevel: 'no_smoking' } }),
      ),
    ).toMatchObject(NO_SMOKING);
    expect(
      observe(make([], { amenities: { smokingLevel: 'no_smoking' } })),
    ).toMatchObject({ quick: false, smoking: 'no_smoking', badge: null });
  });
});

describe('A-W：Wi-Fi', () => {
  it.each([
    // W1
    [['Wi-Fiなし'], 'no'],
    [['Wi-Fi無し'], 'no'],
    [['Wi-Fiはありません'], 'no'],
    [['無線LANなし'], 'no'],
    [['ワイファイなし'], 'no'],
    // W2
    [['Wi-Fi'], 'yes'],
    [['Wi-Fiあり'], 'yes'],
    [['フリーWi-Fi'], 'yes'],
    [['無料Wi-Fi'], 'yes'],
    [['ワイファイあり'], 'yes'],
    // W3
    [['有料Wi-Fi'], ''],
    [['Wi-Fi（店舗利用者のみ）'], ''],
    [['Wi-Fi・トイレなし'], ''],
    [['Wi-Fiあり', 'Wi-Fiなし'], ''],
    [['Wi-Fiあり', '2階'], ''],
  ])('%j → %s', (facilities, wifi) => {
    expect(observe(make(facilities)).wifi).toBe(wifi);
  });

  it('W4・W5：指定値', () => {
    const wifi = (facilities: string[], wifiLevel: 'yes' | 'no') =>
      observe(make(facilities, { amenities: { wifiLevel } })).wifi;
    expect(wifi(['Wi-Fiなし'], 'yes')).toBe('');
    expect(wifi(['Wi-Fiあり'], 'no')).toBe('');
    expect(wifi(['故障中'], 'yes')).toBe('yes');
  });
});

describe('A-C：空調', () => {
  it.each([
    // C1
    [['空調なし'], 'none'],
    [['空調ありません'], 'none'],
    [['エアコンなし'], 'none'],
    [['冷暖房なし'], 'none'],
    // C2
    [['空調あり'], 'strong'],
    [['冷暖房完備'], 'strong'],
    [['エアコンあり'], 'strong'],
    // C3
    [['空調弱め'], 'weak'],
    // C4
    [['冷暖房'], ''],
    [['冷房がしっかり効いている'], ''],
    [['空調（故障中）'], ''],
    [['空調あり', '空調なし'], ''],
    [['空調あり', '故障中'], ''],
    // 修正1周目：冷房・暖房だけの「あり」は強さが分からない
    [['暖房あり'], ''],
    [['冷房あり'], ''],
  ])('%j → %s', (facilities, ac) => {
    expect(observe(make(facilities)).ac).toBe(ac);
  });

  it('C5・C6：指定値', () => {
    const ac = (facilities: string[], acLevel: 'strong' | 'weak' | 'none') =>
      observe(make(facilities, { amenities: { acLevel } })).ac;
    expect(ac(['空調なし'], 'strong')).toBe('');
    expect(ac(['空調あり'], 'none')).toBe('');
    expect(ac(['故障中'], 'weak')).toBe('weak');
  });
});

describe('A-T：椅子の種類', () => {
  it.each([
    // T1・T2
    [['ソファなし'], ''],
    [['ベンチなし'], ''],
    [['ベンチはありません'], ''],
    [['ソファ・ベンチなし'], ''],
    // T3
    [['背もたれなしのベンチ'], 'bench,bench_backless'],
    [['背もたれなしベンチ'], 'bench,bench_backless'],
    [['ベンチ・背もたれなし'], 'bench,bench_backless'],
    // T4
    [['背もたれ付きベンチ'], 'bench,bench_backrest'],
    [['ベンチ（背もたれあり）'], 'bench,bench_backrest'],
    // T5：別の行の背もたれは見ない
    [
      [
        'ベンチ（OSM上の記録。現物・空席は未確認）',
        'OSM上のタグ：背もたれなし・石製（現物未確認）',
      ],
      'bench',
    ],
    // T6（指揮役の決定 1）：場所の説明・断り書き付きの行は読む。利用できない注記・打ち消し・読めない行は読まない
    [
      ['噴水ひろば・せせらぎ周辺に椅子・ベンチ（空席は未確認）'],
      'bench,chair,single_chair',
    ],
    [['ベンチ（故障中）'], ''],
    [['ベンチは撤去'], ''],
    [['ベンチ', '故障中'], ''],
    [['椅子・ベンチなし'], ''],
    [['公園の入口にベンチなし'], ''],
    [['2階にベンチ（使用不可）'], ''],
    [['ベンチ×'], ''],
    [['ソファ不可'], ''],
    [['ベンチ（屋根なし）'], ''],
    // 修正1周目：許可の形（語＋数＋あり・設置など）と決まった断り書きのかっこ以外は「あり」と読まない
    [['ベンチ無'], ''],
    [['ソファ無'], ''],
    [['ベンチ未設置'], ''],
    [['ベンチ（未設置）'], ''],
    [['ベンチ設置予定'], ''],
    [['ベンチはありませんでした'], ''],
    [['ベンチはなくなった'], ''],
    [['ベンチ（なくなった）'], ''],
    [['ベンチ（座れません）'], ''],
    [['ベンチ（使用不能）'], ''],
    [['椅子は使えなくなった'], ''],
    [['ベンチ（閉館中）'], ''],
    [['ベンチなし?'], ''],
    [['ベンチ（取り外し）'], ''],
    [['ベンチ（なしの可能性）'], ''],
    [['ベンチ（不明）'], ''],
    [['ベンチ（有料）'], ''],
    [['ベンチ（予約制）'], ''],
    [['ベンチ（利用者のみ）'], ''],
    [['故障中のベンチ'], ''],
    [['ベンチ 2階'], ''],
    // 修正1周目（2回目）：前置きの否定・不可・未・休止などの形
    [['座れない状態のベンチ'], ''],
    [['使えない椅子'], ''],
    [['撤去済みのベンチ'], ''],
    [['工事中エリアのベンチ'], ''],
    [['不明なベンチ'], ''],
    [['公園の入口にベンチあり'], 'bench'],
    // 修正2周目：前置きは「〜に」と座席の形の修飾だけ（「の」で終わる場所の説明・利用条件・時期・過去は不明）。数は1以上
    [['有料ベンチ'], ''],
    [['予約制ソファ席'], ''],
    [['会員用ソファ'], ''],
    [['利用者専用ベンチ'], ''],
    [['購入者のみカウンター席'], ''],
    [['土日のみベンチ'], ''],
    [['冬季はベンチ'], ''],
    [['かつてベンチ'], ''],
    [['以前はベンチ'], ''],
    [['元ベンチ'], ''],
    [['旧ベンチ'], ''],
    [['取り外されたベンチ'], ''],
    [['老朽化したベンチ'], ''],
    [['無料のベンチ'], ''],
    [['みずべ広場のベンチ'], ''],
    [['休憩所のベンチ'], ''],
    [['ベンチ0台'], ''],
    [['ベンチ0脚'], ''],
    [['ベンチ（0基）'], ''],
    [['座れない場所にベンチ'], ''],
    [['以前は2階にベンチ'], ''],
    [['すずらん通りにベンチ'], 'bench'],
    [['未来広場にベンチ'], 'bench'],
    [['案内所の横にベンチ'], 'bench'],
    [['背もたれ付きの木製のベンチ'], 'bench,bench_backrest'],
    // 修正3周目：屋根付き・屋根のあるは座席の形の修飾として読む。跡地・取り外しは不明
    [['屋根付きベンチ'], 'bench'],
    [['屋根付きのベンチ'], 'bench'],
    [['屋根のあるベンチ'], 'bench'],
    [['屋根付きソファ'], 'sofa,other'],
    // 2026-12-08（指揮役の決定）：末尾のかっこの「屋根あり」は席の形の説明として読む（tests/seating-conditions.test.ts）
    [['ベンチ（屋根あり）'], 'bench'],
    [['取り外された跡地にベンチ'], ''],
    [['2階にソファ'], 'sofa,other'],
    [['ベンチ 3台'], 'bench'],
    [['1人掛けの椅子'], 'chair,single_chair'],
    // T7
    [['車いす対応トイレ'], ''],
    [['車椅子用トイレ'], ''],
    [['車イス'], ''],
    [['車イス対応トイレ'], ''],
    [['車イス用スロープ'], ''],
    [['いすみ鉄道'], ''],
    // T8
    [['カウンター席'], 'counter'],
    [['スツール'], 'other'],
    [['縁台'], 'other'],
    [['腰掛け'], 'other'],
    [['ソファ'], 'sofa,other'],
    // T11
    [['テスト用ベンチ'], 'bench'],
  ])('%j → %s', (facilities, seating) => {
    expect(observe(make(facilities)).seating).toBe(seating);
  });

  it('T9・T10：指定値は文と食い違えば一致しない。指定値に無い種類は文から足す', () => {
    const seating = (facilities: string[], seatingTypes: SeatingType[]) =>
      observe(make(facilities, { amenities: { seatingTypes } })).seating;
    expect(seating(['ソファなし'], ['sofa'])).toBe('');
    expect(seating(['故障中'], ['sofa'])).toBe('sofa,other');
    expect(seating(['ソファ'], ['bench'])).toBe('bench,sofa,other');
    expect(seating([], ['bench_backrest'])).toBe('bench,bench_backrest');
    expect(seating(['背もたれなしのベンチ'], ['bench_backrest'])).toBe(
      'bench,bench_backless',
    );
    expect(seating(['椅子なし'], ['single_chair'])).toBe('');
  });
});

describe('A-X：共通', () => {
  it('修正3周目：屋根付きベンチは屋根あり・ベンチの両方', () => {
    for (const line of [
      '屋根付きベンチ',
      '屋根付きのベンチ',
      '屋根のあるベンチ',
    ])
      expect([line, observe(make([line]))]).toMatchObject([
        line,
        { roof: '屋根あり', seating: 'bench' },
      ]);
  });

  it('A-X2：足した設備の名前だけの行は、屋根・電源の読み方を変えない', () => {
    for (const line of ['近くに喫煙所あり', 'Wi-Fiはありません', '空調弱め'])
      expect([line, observe(make(['屋根あり', line])).roof]).toEqual([
        line,
        '屋根あり',
      ]);
    for (const line of ['ベンチは撤去', '喫煙所（故障中）'])
      expect([line, observe(make(['屋根あり', line])).roof]).toEqual([
        line,
        '屋根？',
      ]);
  });

  it('トイレ・机・自販機の語を含む行は、喫煙・Wi-Fi・空調・椅子の種類を不明にしない', () => {
    expect(observe(make(['Wi-Fiあり', 'トイレ（故障中）'])).wifi).toBe('yes');
    // トイレ・机・自販機は今までどおり、どの項目の語も含まない読めない行で不明
    expect(observe(make(['トイレあり', 'ソファ（故障中）'])).toilet).toBe(
      false,
    );
  });

  it('A-X5：長い文でも1秒未満', () => {
    const long = (word: string) => `${word}${'あ'.repeat(590)}・なし`;
    const s = make(
      Array.from({ length: 20 }, (_, i) =>
        long(['ベンチ', '喫煙所', 'Wi-Fi', '空調', 'ソファ'][i % 5] ?? ''),
      ),
    );
    const started = performance.now();
    getSpotAmenityTags(s);
    getKeyBadges(s);
    for (const lv of SMOKING_LEVELS) matchesSmokingLevel(s, lv);
    for (const lv of WIFI_LEVELS) matchesWifiLevel(s, lv);
    for (const lv of AC_LEVELS) matchesAcLevel(s, lv);
    for (const type of SEATING_TYPES) hasSeatingType(s, type);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
