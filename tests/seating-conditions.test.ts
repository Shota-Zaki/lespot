import { describe, expect, it } from 'vitest';
import {
  getKeyBadges,
  getSpotAmenityTags,
  hasSeatingType,
  matchesRoofLevel,
  searchSpots,
  type Filters,
} from '../src/lib/search';
import { defaultFilters } from '../src/lib/config';
import type { RoofLevel, SeatingType, Spot } from '../src/lib/validation';
import { spot } from './fixtures';

// 2026-12-08：椅子の種類をゆるく読む行の、条件付きの書き方（未確認）と素直な書き方の拾い直し
const today = '2026-10-21';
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
const ROOF_LEVELS = [
  'indoor',
  'roofed',
  'outdoor',
] as const satisfies readonly RoofLevel[];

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

/** 席のタイプ（検索条件「席のタイプ」・旧 seatingType・設備タグが同じ判定であることも確かめる） */
function seating(s: Spot): string {
  const tags = getSpotAmenityTags(s);
  return SEATING_TYPES.filter((type) => {
    const hit = found(s, { seatingTypes: [type] });
    expect(hasSeatingType(s, type)).toBe(hit);
    expect(found(s, { seatingType: type })).toBe(hit);
    const tag = SEAT_TAGS[type];
    if (tag) expect(tags.includes(tag)).toBe(hit);
    return hit;
  }).join(',');
}

const seatingOf = (line: string) => seating(make([line]));

describe('A：前置きに条件の形があれば未確認', () => {
  it.each([
    ['土日のみ広場にベンチ', ''],
    ['平日だけ中庭にベンチ', ''],
    ['土日は広場にベンチ', ''],
    ['営業時間内はロビーにソファ', ''],
    ['イベント時に広場にベンチ', ''],
    ['夏季は中庭にベンチ', ''],
    ['冬季のみ屋内広場に椅子', ''],
    ['10時〜17時は広場にベンチ', ''],
    ['夜間はロビーにベンチ', ''],
    ['会員専用ラウンジにベンチ', ''],
    ['有料エリアにベンチ', ''],
    ['宿泊者のみラウンジにソファ', ''],
    ['予約制スペースにソファ', ''],
    ['土日のみ・広場にベンチ', ''],
    ['仮設テント内にベンチ', ''],
    // 後の節の条件は、その節の椅子の語だけを未確認にする
    ['入口にベンチ、土日は2階にソファ', 'bench'],
    // 条件の形に当たらず、今までどおり読むもの
    [
      '噴水ひろば・せせらぎ周辺に椅子・ベンチ（空席は未確認）',
      'bench,chair,single_chair',
    ],
    ['公園の入口にベンチあり', 'bench'],
    ['無料休憩所にベンチ', 'bench'],
    ['時計台の前にベンチ', 'bench'],
    ['2階にソファ', 'sofa,other'],
    // 修正2周目：1文字の時間・季節・天気の前置きを止めても、場所の名前は止めない
    ['時計台の前にベンチ', 'bench'],
    ['不忍池にベンチ', 'bench'],
    // 修正3周目（2026-12-09 オーナーの決定）：「〜には」「〜にも」は読まない（未確認）
    ['入口にはベンチ', ''],
    ['2階にもベンチ', ''],
  ])('%s → %j', (line, expected) => {
    expect(seatingOf(line)).toBe(expected);
  });
});

describe('B：素直な書き方を拾い直す', () => {
  it.each([
    ['不忍池にベンチ', 'bench'],
    ['無量寺にベンチ', 'bench'],
    ['ベンチ数台', 'bench'],
    ['ベンチ複数台', 'bench'],
    ['ベンチ3〜4台', 'bench'],
    ['ベンチ3~4台', 'bench'],
    ['ベンチ3-4台', 'bench'],
    ['2階のベンチ', 'bench'],
    ['地下1階のソファ', 'sofa,other'],
    ['B1階のベンチ', 'bench'],
    // 修正3周目（2026-12-09 オーナーの決定）：「〜には」「〜にも」は読まない（未確認）
    ['入口にはベンチ', ''],
    ['入口にもベンチ', ''],
    ['ベンチ（屋根あり）', 'bench'],
    ['ベンチ（屋根付き）', 'bench'],
    ['ベンチ（屋根つき）', 'bench'],
    ['入口にはベンチ数台', ''],
    ['2階のベンチ（空席は未確認）', 'bench'],
    ['車イス用スロープの横にベンチ', 'bench'],
  ])('%s → %j', (line, expected) => {
    expect(seatingOf(line)).toBe(expected);
  });
});

describe('N：打ち消し・利用できない注記・読めない形は拾わない', () => {
  it.each([
    '不忍池にベンチなし',
    '入口にはベンチなし',
    '入口にはベンチがありません',
    '2階のベンチなし',
    'ベンチ数台なし',
    '利用不可エリアにベンチ',
    '不使用エリアにベンチ',
    '不明な場所にベンチ',
    '椅子無しの部屋にベンチ',
    '以前は入口にはベンチ',
    '撤去前は2階にベンチ',
    '2階のベンチは撤去',
    '2階のベンチ（故障中）',
    'ベンチ（屋根あり・故障中）',
    'ベンチ（屋根あり・有料）',
    'ベンチ数台（撤去済み）',
    '入口にはベンチ?',
    'ベンチ0〜2台',
    'ベンチ数',
    '本館2階のベンチ',
    '0台のベンチ',
    '車イス数台',
    '入口には車イス',
    'ベンチ（屋根なし）',
    // 修正1周目：前置きの「不」「無」は原則として止める（例外は不忍・無料・無量だけ）
    '不許可エリアにベンチ',
    '使用不許可の部屋にベンチ',
    '利用不許可の場所にベンチ',
    '不定期に広場にベンチ',
    '不規則に広場にベンチ',
    '不規則な時間に広場にベンチ',
    '無期限で広場にベンチ',
    '不要になった場所にベンチ',
    '不足気味の広場にベンチ',
    '不十分な日陰にベンチ',
    '不稼働エリアにベンチ',
    '不適切な場所にベンチ',
    '椅子が無かった広場にベンチ',
    // 修正1周目：曜日と「どこにも」
    '月曜は広場にベンチ',
    '金曜は広場にベンチ',
    'どこにもベンチ',
    'どこにも広場にベンチ',
    // 修正2周目：「〜には」「〜にも」を許したことで漏れた形と、否定・料金・過去の語
    '何処にもベンチ',
    '時にはベンチ',
    'たまにはベンチ',
    '夜にはベンチ',
    '冬にはベンチ',
    '朝にもベンチ',
    '晴れの日にはベンチ',
    '雨にはベンチ',
    // 修正3周目：「〜には」「〜にも」をやめたので、一覧に無い条件・利用者の限定も未確認
    '関係者にはベンチ',
    '真夏にはベンチ',
    '昼間にはベンチ',
    '去年は入口にはベンチ',
    '建設中の広場にはベンチ',
    '要チケットエリアにはベンチ',
    '女性にはソファ',
    '夕暮れにはベンチ',
    '有償エリアにベンチ',
    '旧庁舎にベンチ',
    '元々は広場にベンチ',
    '貸切時以外は広場にベンチ',
    '日没後は広場にベンチ',
    '要申請の部屋にベンチ',
    '許可制のスペースにベンチ',
  ])('%s → 一致しない', (line) => {
    expect(seatingOf(line)).toBe('');
  });
});

describe('設備の名前だけの行の数（NEUTRAL_COUNT）は変わらない', () => {
  // 設備の名前だけの行は屋根の判定を「？」にしない。数台などのゆるく読む行の数は、設備の名前だけの行にはならない
  it.each([
    ...[
      '台',
      '脚',
      '基',
      '席',
      '個',
      '卓',
      '人掛け',
      'か所',
      'ヶ所',
      'カ所',
      '箇所',
    ].flatMap((counter) => [
      [`ベンチ3${counter}`, 'roofed'],
      [`ベンチ約12${counter}`, 'roofed'],
    ]),
    ['ベンチ', 'roofed'],
    ['ベンチ0台', ''],
    ['ベンチ数台', ''],
    ['ベンチ複数台', ''],
    ['ベンチ3〜4台', ''],
  ])('屋根あり・%s → 屋根 %j', (line, levels) => {
    const s = make(['屋根あり', line]);
    expect(ROOF_LEVELS.filter((lv) => matchesRoofLevel(s, lv)).join(',')).toBe(
      levels,
    );
  });
});

describe('C：屋根の判定と指定値', () => {
  // C2：屋根の判定は変更前（origin/main の search.ts）と同じ。値は変更前に測ったもの
  // （かっこ付きの行は屋根の決まった形に合わないので、屋根は「？」のまま）
  it.each([
    ['ベンチ（屋根あり）', '', '屋根？'],
    ['ベンチ（屋根付き）', '', '屋根？'],
    ['ベンチ（屋根つき）', '', '屋根？'],
    ['ベンチ（屋根あり・故障中）', '', '屋根？'],
  ])('%s の屋根は変わらない', (line, levels, badge) => {
    const s = make([line]);
    expect(ROOF_LEVELS.filter((lv) => matchesRoofLevel(s, lv)).join(',')).toBe(
      levels,
    );
    expect(getKeyBadges(s).find((b) => b.kind === 'roof')?.label).toBe(badge);
  });

  // C3：あり側の指定値は、その項目の語を含む行が未確認なら未確認
  it.each(['土日のみ広場にベンチ', '会員専用ラウンジにベンチ'])(
    'seatingTypes: bench と「%s」は、ベンチに一致しない',
    (line) => {
      expect(
        seating(make([line], { amenities: { seatingTypes: ['bench'] } })),
      ).toBe('');
    },
  );
});
