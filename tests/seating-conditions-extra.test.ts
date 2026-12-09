import { describe, expect, it } from 'vitest';
import {
  getKeyBadges,
  getSpotAmenityTags,
  hasSeatingType,
  matchesPowerLevel,
  matchesRoofLevel,
  searchSpots,
  type Filters,
} from '../src/lib/search';
import { defaultFilters } from '../src/lib/config';
import type {
  PowerLevel,
  RoofLevel,
  SeatingType,
  Spot,
} from '../src/lib/validation';
import { spot } from './fixtures';

// テスト役の追加（2026-12-08）：計画の表に無い書き方で、椅子の種類のゆるく読む行の打ち消し・注記・条件が
// 「あり」に漏れないこと、拾い直した書き方の組み合わせ、屋根・電源が変わらないことを確かめる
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
const POWER_LEVELS = [
  'outlet',
  'usb',
  'both',
  'paid_nearby',
  'none',
] as const satisfies readonly PowerLevel[];

const make = (facilities: string[]) =>
  ({
    ...spot,
    category: 'rest',
    conditions: '',
    facilities,
  }) as Spot;

const found = (s: Spot, filters: Partial<Filters>) =>
  searchSpots([s], s, { ...defaultFilters, ...filters }, today).length === 1;

function seatingOf(line: string): string {
  const s = make([line]);
  const tags = getSpotAmenityTags(s);
  return SEATING_TYPES.filter((type) => {
    const hit = found(s, { seatingTypes: [type] });
    expect(hasSeatingType(s, type)).toBe(hit);
    const tag = SEAT_TAGS[type];
    if (tag) expect(tags.includes(tag)).toBe(hit);
    return hit;
  }).join(',');
}

describe('extra N：打ち消し・利用できない注記は、拾い直した書き方と組み合わせても読まない', () => {
  it.each([
    '土日はベンチなし',
    '以前は2階にベンチ',
    'かつて2階にベンチ',
    'ベンチ数台（使用不可）',
    '不忍池のベンチは撤去済み',
    'ベンチ（屋根あり・使用不可）',
    'ベンチ（屋根あり）なし',
    'ベンチなし（屋根あり）',
    'ベンチ（屋根あり）・ソファなし',
    '0台',
    'ベンチ0台',
    '入口にはベンチ0台',
    'ベンチ数0台',
    'ベンチ撤去済み',
    '2階のベンチ（使用中止）',
    '入口にはベンチ×',
    '入口にはベンチは無い',
    '入口にはベンチがない',
    '入口にもベンチはない',
    '入口にもベンチ無し',
    '2階のベンチはなくなりました',
    '不忍池にベンチ無',
    'ベンチ数台（屋根なし）',
    'ベンチ3〜4台なし',
    'ベンチ3〜0台',
    'ベンチ約3〜4台',
    'ベンチ3〜4台（故障中）',
    '2階のベンチ数台なし',
    '地下1階のソファはありません',
    '入口にはベンチ（未設置）',
    '入口にはベンチ設置予定',
    '入口にはベンチ・椅子なし',
    '2階のベンチ・ソファなし',
    'ベンチ数台・ソファなし',
    '無断使用禁止の広場にベンチ',
  ])('%s → 一致しない', (line) => {
    expect(seatingOf(line)).toBe('');
  });
});

describe('extra A：「〜に」の前の条件（計画の表の形）', () => {
  it.each([
    '水曜日は広場にベンチ',
    '午後5時まで広場にベンチ',
    '17:00まで広場にベンチ',
    '2〜3月は広場にベンチ',
    '土日以外は広場にベンチ',
    '雨天時は広場にベンチ',
    '会員の方は2階にソファ',
    'チケット購入時のみ2階にソファ',
    '土日は2階のベンチ',
    '土日には2階のベンチ',
    '休日広場にベンチ',
  ])('%s → 一致しない', (line) => {
    expect(seatingOf(line)).toBe('');
  });
});

describe('extra B：拾い直した書き方の組み合わせ', () => {
  it.each([
    ['ベンチ数台あり', 'bench'],
    ['ベンチ複数', 'bench'],
    ['ベンチ（屋根あり・木製）', 'bench'],
    ['ベンチ（屋根有り）', 'bench'],
  ])('%s → %j', (line, expected) => {
    expect(seatingOf(line)).toBe(expected);
  });
});

describe('extra C：拾い直した書き方でも屋根・電源・キーバッジは「？」のまま', () => {
  // 変更前（origin/main の search.ts）で測った値：どれも屋根・電源の区分なし、屋根のバッジは「屋根？」
  it.each([
    'ベンチ数台',
    'ベンチ3〜4台',
    '2階のベンチ',
    '入口にはベンチ',
    '不忍池にベンチ',
    'ベンチ（屋根付き）',
    'ベンチ（屋根あり・木製）',
  ])('%s', (line) => {
    const s = make([line]);
    expect(ROOF_LEVELS.filter((lv) => matchesRoofLevel(s, lv))).toEqual([]);
    expect(POWER_LEVELS.filter((lv) => matchesPowerLevel(s, lv))).toEqual([]);
    expect(getKeyBadges(s).find((b) => b.kind === 'roof')?.label).toBe(
      '屋根？',
    );
  });
});

// テスト役の追加（2026-12-08 修正1周目の再検証）：「不」「無」を原則止め、例外（不忍・無料・無量）だけ通す形での
// 打ち消し・条件の組み合わせ。前回の検証で「ベンチあり」に変わっていた書き方も含める
describe('extra N2：例外（不忍・無料・無量）と打ち消し・条件の組み合わせ', () => {
  it.each([
    '不規則な時間に広場にベンチ',
    '不稼働エリアにベンチ',
    '不要になった場所にベンチ',
    '不適切な場所にベンチ',
    '椅子が無かった広場にベンチ',
    '無料だったベンチは撤去',
    '不忍池のベンチなし',
    '無料休憩所にベンチなし',
    '不忍池にはベンチなし',
    '不忍池にベンチ数台なし',
    '無量寺にはベンチがありません',
    '無量寺にベンチ（故障中）',
    '無料休憩所が無い広場にベンチ',
    '無料休憩所は閉鎖、広場にベンチ',
    '以前は無料休憩所にベンチ',
    '不忍池の不使用エリアにベンチ',
    '不忍池の無いところにベンチ',
    '不忍池にかつてベンチ',
    '無量寺の跡地にベンチ',
    '無料ではない場所にベンチ',
    '無料期間中は広場にベンチ',
    '無料の時だけ広場にベンチ',
    '無料会員ラウンジにベンチ',
    '無料休憩所（閉館中）にベンチ',
    'どこにもベンチ数台',
    'どこにもソファ',
    '日曜は広場にベンチ',
    '火曜日以外は広場にベンチ',
    '夏季は入口にはベンチ',
  ])('%s → 一致しない', (line) => {
    expect(seatingOf(line)).toBe('');
  });

  it.each([
    ['不忍池にベンチ、土日は2階にソファ', 'bench'],
    ['不忍池のほとりにベンチ', 'bench'],
    ['無料休憩所にベンチ（屋根あり）', 'bench'],
  ])('%s → %j', (line, expected) => {
    expect(seatingOf(line)).toBe(expected);
  });
});

describe('extra D：数の書き方を変えても、トイレ・机・自販機・電源の判定は変更前と同じ', () => {
  // 変更前（origin/main の search.ts）で測った値。数台・範囲は設備の名前だけの行に足していないので一致しない
  it.each([
    ['トイレ2か所', { toilet: true, desk: false, vending: false }],
    ['トイレ数か所', { toilet: false, desk: false, vending: false }],
    ['トイレ1〜2か所', { toilet: false, desk: false, vending: false }],
    ['机3卓', { toilet: false, desk: true, vending: false }],
    ['テーブル数台', { toilet: false, desk: false, vending: false }],
    ['テーブル3〜4台', { toilet: false, desk: false, vending: false }],
    ['自販機2台', { toilet: false, desk: false, vending: true }],
    ['自販機数台', { toilet: false, desk: false, vending: false }],
    ['自販機1〜2台', { toilet: false, desk: false, vending: false }],
    ['電源数か所', { toilet: false, desk: false, vending: false }],
    ['電源3〜4か所', { toilet: false, desk: false, vending: false }],
  ])('%s', (line, expected) => {
    const s = make([line]);
    expect({
      toilet: found(s, { toilet: true }),
      desk: found(s, { desk: true }),
      vending: found(s, { vendingMachine: true }),
    }).toEqual(expected);
    expect(POWER_LEVELS.filter((lv) => matchesPowerLevel(s, lv))).toEqual([]);
    expect(found(s, { power: true })).toBe(false);
  });
});

// テスト役の追加（2026-12-08 修正2周目の再検証）：前置きの否定・条件に足した語を「〜には」「〜にも」「N階の」「数台」
// 「（屋根あり）」と組み合わせても読まないこと（origin/main ではどれも一致しない）
describe('extra N3：足した否定・条件の語と、拾い直した形の組み合わせ', () => {
  it.each([
    'いずこにもベンチ',
    '何処にもベンチ数台',
    'もともと入口にはベンチ',
    '元々は入口にもベンチ',
    '旧館にはベンチ（屋根あり）',
    '有償で入口にはベンチ',
    '関係者以外には2階のベンチ',
    '日没後には2階のベンチ',
    '許可制の部屋にはベンチ数台',
    '要申請の会議室にはソファ',
    '貸し切りの時には2階のベンチ',
    'まれに入口にはベンチ',
    'ときどき入口にもベンチ',
    '時々は2階のベンチ',
    '晴れた日には2階のベンチ',
    '冬は2階のベンチ',
    '夏にはベンチ（屋根あり）',
    '昼にもベンチ数台',
    '朝・夕にはベンチ',
  ])('%s → 一致しない', (line) => {
    expect(seatingOf(line)).toBe('');
  });
});

// テスト役の追加（2026-12-09 修正3周目の再検証）：「〜には」「〜にも」を読まない決定のあと、
// 条件・過去・利用できない・利用者の限定・料金の語を「N階の」「数台」「（屋根あり）」と組み合わせても読まないこと
// （origin/main ではどれも一致しない）。拾い直しの形どうしの組み合わせは読む
describe('extra N4：「〜には」「〜にも」と、拾い直した形と条件の語の組み合わせ', () => {
  it.each([
    '関係者にはベンチ',
    '関係者にもベンチ',
    '真夏にはベンチ',
    '去年は入口にはベンチ',
    '建設中の広場にはベンチ',
    '要チケットエリアにはベンチ',
    '女性にはソファ',
    '来月にはベンチ',
    'お客様にはソファ',
    '2階にはベンチ',
    '2階にもベンチ（屋根あり）',
    '入口には2階のベンチ',
    '夏季は2階のベンチ',
    '2階のベンチ 夏季のみ',
    '2階のベンチ、有料',
    '2階のベンチ・会員専用',
    '2階のベンチ（会員専用）',
    '2階のベンチ（夜間のみ）',
    '2階のベンチは閉館中',
    '2階のベンチ（2025年撤去）',
    '以前の2階のベンチ',
    '旧2階のベンチ',
    'かつて2階のベンチ',
    '去年2階のベンチ',
    '夜に2階のベンチ',
    '冬に2階のベンチ',
    '有料の2階のベンチ',
    '会員用2階のベンチ',
    '2階の有料ベンチ',
    '2階の会員用ベンチ',
    'ベンチ数台（冬季）',
    'ベンチ数台 夏季のみ',
    'ベンチ数台、有料',
    'ベンチ数台・会員専用',
    'ベンチ3〜4台・土日のみ',
    'ベンチ数台※有料',
    'ベンチ数台（有償）',
    'ベンチ数台程度',
    'ベンチ十数台',
    'ベンチ（屋根あり・夏季のみ）',
    'ベンチ（屋根あり、有料）',
    'ベンチ（屋根あり） 有料',
    'ベンチ（屋根あり）（有料）',
    'ベンチ（屋根付き・会員用）',
    'ベンチ（屋根あり）未確認',
    '不忍池に有料ベンチ',
    '不忍池の有料エリアにベンチ',
    '不忍池に会員用ベンチ',
  ])('%s → 一致しない', (line) => {
    expect(seatingOf(line)).toBe('');
  });

  it.each([
    ['2階の木製のベンチ', 'bench'],
    ['2階のベンチ（屋根あり）', 'bench'],
    ['地下2階のソファ数台（屋根付き）', 'sofa,other'],
    ['ベンチ数脚', 'bench'],
    ['ベンチ1-2席', 'bench'],
  ])('%s → %j', (line, expected) => {
    expect(seatingOf(line)).toBe(expected);
  });
});
