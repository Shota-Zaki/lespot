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

// 2026-12-08（テスト役）：喫煙・Wi-Fi・空調・椅子の種類の境界のケース（全角半角・空白・注記・複数行・指定値）。
// ワンタップ・検索条件・設備タグ・バッジが同じ判定で、不明・打ち消し・利用できない注記を「あり」にしないこと
const today = '2026-12-08';
const SMOKING = ['allowed', 'no_smoking_nearby', 'no_smoking'] as const;
const WIFI = ['yes', 'no'] as const;
const AC = ['strong', 'weak', 'none'] as const;
const SEATS = [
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

const make = (facilities: string[], amenities?: Record<string, unknown>) =>
  ({
    ...spot,
    category: 'rest',
    conditions: '',
    facilities,
    ...(amenities ? { amenities } : {}),
  }) as Spot;

const found = (s: Spot, filters: Partial<Filters>) =>
  searchSpots([s], s, { ...defaultFilters, ...filters }, today).length === 1;

/** 外から見た結果（ワンタップ・検索条件・タグ・バッジ）。互いに食い違えば失敗する */
function observe(s: Spot) {
  const tags = getSpotAmenityTags(s);
  const quick = found(s, { smokingSpace: true });
  expect(hasSmokingSpace(s)).toBe(quick);
  expect(tags.includes('喫煙スペース')).toBe(quick);
  const smoking = SMOKING.filter((lv) => {
    const hit = found(s, { smokingLevels: [lv] });
    expect(matchesSmokingLevel(s, lv)).toBe(hit);
    return hit;
  });
  const badge = getKeyBadges(s).find((b) => b.kind === 'smoking')?.label;
  expect(badge !== undefined).toBe(
    quick || smoking.includes('no_smoking_nearby'),
  );
  const wifi = WIFI.filter((lv) => {
    const hit = found(s, { wifiLevels: [lv] });
    expect(matchesWifiLevel(s, lv)).toBe(hit);
    return hit;
  });
  expect(tags.includes('Wi-Fi')).toBe(wifi.includes('yes'));
  const ac = AC.filter((lv) => {
    const hit = found(s, { acLevels: [lv] });
    expect(matchesAcLevel(s, lv)).toBe(hit);
    return hit;
  });
  const seat = SEATS.filter((type) => {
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
    wifi: wifi.join(','),
    ac: ac.join(','),
    seat: seat.join(','),
  };
}

const NOTHING = { quick: false, smoking: '', wifi: '', ac: '', seat: '' };

describe('喫煙の境界', () => {
  it.each([
    ['喫煙所：なし'],
    ['喫煙所:なし'],
    ['喫煙所 なし'],
    ['喫煙所　なし'],
    ['喫煙スペース：なし'],
    ['喫煙所無し'],
    ['喫煙所×'],
    ['喫煙不可'],
    ['喫煙所はなし'],
    ['喫煙所がありません'],
    ['喫煙所付近にベンチ'],
    ['屋内禁煙・屋外喫煙所あり'],
  ])('%s は喫煙スペースにも喫煙環境にも出ない', (line) => {
    const r = observe(make([line]));
    expect([r.quick, r.smoking]).toEqual([false, '']);
  });

  it('喫煙所ありと別の行の Wi-Fi は両方読める', () => {
    expect(observe(make(['喫煙所あり', 'Wi-Fi']))).toMatchObject({
      quick: true,
      smoking: 'no_smoking_nearby',
      wifi: 'yes',
    });
  });

  it('指定値：no_smoking_nearby と「禁煙」は食い違わない。allowed と「喫煙所なし」は不明', () => {
    expect(
      observe(make(['禁煙'], { smokingLevel: 'no_smoking_nearby' })),
    ).toMatchObject({ quick: true, smoking: 'no_smoking_nearby' });
    expect(
      observe(make(['喫煙所なし'], { smokingLevel: 'allowed' })),
    ).toMatchObject({ quick: false, smoking: '' });
  });
});

describe('Wi-Fi の境界', () => {
  it.each([
    ['Wi-Fi無し', 'no'],
    ['Wi-Fiは無し', 'no'],
    ['Ｗｉ－Ｆｉなし', 'no'],
    ['ｗｉ－ｆｉ', 'yes'],
    ['Ｗｉ－Ｆｉあり', 'yes'],
    ['WiFi', 'yes'],
    ['無線LAN', 'yes'],
    ['フリーWi-Fiあり', 'yes'],
    ['無料Wi-Fiあり', 'yes'],
    ['Wi-Fi：あり', 'yes'],
    ['有料Wi-Fi', ''],
    ['Wi-Fi（有料）', ''],
    ['Wi-Fi×', ''],
    ['Wi-Fi不可', ''],
    ['Wi-Fi無', ''],
    ['wifi なし', ''],
  ])('%s → %s', (line, wifi) => {
    expect(observe(make([line])).wifi).toBe(wifi);
  });

  it('wifiLevel: yes でも「Wi-Fi（有料）」の行があれば不明', () => {
    expect(observe(make(['Wi-Fi（有料）'], { wifiLevel: 'yes' })).wifi).toBe(
      '',
    );
  });
});

describe('空調の境界', () => {
  it.each([
    ['冷暖房完備', 'strong'],
    ['空調：あり', 'strong'],
    ['エアコンなし', 'none'],
    ['エアコン無し', 'none'],
    ['空調：なし', 'none'],
    ['エアコンは弱め', 'weak'],
    ['空調は不可', ''],
    ['空調×', ''],
    ['空調無', ''],
    ['冷房なし・暖房あり', ''],
    ['空調あり（弱め）', ''],
    ['空調弱め（夏）', ''],
  ])('%s → %s', (line, ac) => {
    expect(observe(make([line])).ac).toBe(ac);
  });

  it('acLevel: strong と「空調弱め」は食い違うので不明', () => {
    expect(observe(make(['空調弱め'], { acLevel: 'strong' })).ac).toBe('');
  });
});

describe('椅子の種類の境界（指揮役の決定：打ち消し・利用できない注記の行は一致しない）', () => {
  it.each([
    ['ソファ席あり', 'sofa,other'],
    ['ベンチ3台', 'bench'],
    ['ベンチ 3台', 'bench'],
    ['ベンチ（空席は未確認）', 'bench'],
    ['公園の入口にベンチあり', 'bench'],
    ['2階にソファ', 'sofa,other'],
    ['背もたれなしのベンチ', 'bench,bench_backless'],
    ['ベンチ（背もたれなし・ひじ掛けなし）', 'bench,bench_backless'],
    ['ベンチ（背もたれあり・背もたれなし）', 'bench'],
    ['ベンチなし、椅子あり', 'chair,single_chair'],
    ['ベンチ（故障中）', ''],
    ['ベンチ(故障中)', ''],
    ['ベンチ【故障中】', ''],
    ['ベンチ 故障中', ''],
    ['ベンチ×', ''],
    ['ベンチ ×', ''],
    ['ベンチ✕', ''],
    ['ベンチ（休止中）', ''],
    ['ベンチ（閉鎖）', ''],
    ['ベンチ（利用できません）', ''],
    ['ベンチ（混雑時は座れない）', ''],
    ['ベンチ撤去済', ''],
    ['ソファ・ベンチなし', ''],
    ['ソファはなし', ''],
    ['ソファ：なし', ''],
    ['ベンチ　なし', ''],
    ['ベンチ（なし）', ''],
    ['イスなし', ''],
    ['チェアなし', ''],
    ['車いす', ''],
    ['車椅子', ''],
    ['電動車椅子', ''],
  ])('%s → %s', (line, seat) => {
    expect(observe(make([line])).seat).toBe(seat);
  });

  it('複数行：別の行の打ち消しは、ほかの種類を消さない。故障の行は Wi-Fi を消さない', () => {
    expect(observe(make(['ベンチ', '椅子なし'])).seat).toBe('bench');
    expect(observe(make(['Wi-Fiあり', 'ベンチ（故障中）']))).toMatchObject({
      wifi: 'yes',
      seat: '',
    });
    expect(
      observe(make(['Wi-Fiあり', '喫煙所', '空調あり', 'ソファ'])),
    ).toMatchObject({
      quick: true,
      smoking: '',
      wifi: 'yes',
      ac: 'strong',
      seat: 'sofa,other',
    });
  });

  it('指定値 bench でも「ベンチ（故障中）」なら一致しない', () => {
    expect(
      observe(make(['ベンチ（故障中）'], { seatingTypes: ['bench'] })),
    ).toMatchObject({ seat: '' });
  });

  // 以下は、指揮役の決定（利用できない注記・打ち消しの行は一致させない）に照らして期待する結果
  it.each([
    ['ベンチ（座れません）'],
    ['ベンチ（なくなった）'],
    ['ベンチなし?'],
    ['ベンチ無'],
    ['ソファ無'],
  ])('%s は席のタイプ・タグに出ない', (line) => {
    expect(observe(make([line]))).toEqual(NOTHING);
  });

  it.each([['車イス'], ['車イス対応トイレ']])(
    '%s は椅子・1人掛け椅子に出ない（車いす・車椅子と同じ）',
    (line) => {
      expect(observe(make([line])).seat).toBe('');
    },
  );
});

describe('修正1周目の指揮役の決定（許可の形・車イス・空調・読みの控え）', () => {
  it.each([
    ['ベンチ（有料）'],
    ['ベンチ（予約制）'],
    ['ベンチ（利用者のみ）'],
    ['ベンチ（取り外し）'],
    ['ベンチ（不明）'],
    ['ベンチ（なしの可能性）'],
    ['ベンチ設置予定'],
    ['ベンチ未設置'],
    ['ベンチはありませんでした'],
    ['いすみ鉄道'],
    ['車いす用駐車場'],
  ])('%s は席のタイプ・タグに出ない', (line) => {
    expect(observe(make([line])).seat).toBe('');
  });

  it('冷房あり・暖房ありは「しっかり効いている」にしない。空調・冷暖房・エアコンありは strong', () => {
    expect(observe(make(['冷房あり'])).ac).toBe('');
    expect(observe(make(['暖房あり'])).ac).toBe('');
    expect(observe(make(['冷暖房あり'])).ac).toBe('strong');
    expect(observe(make(['エアコン完備'])).ac).toBe('strong');
  });

  it('同じ facilities の配列を書き換えたら、読み直す（古い結果を返さない）', () => {
    const facilities = ['ベンチ', 'Wi-Fiあり', '喫煙所あり'];
    const s = make(facilities);
    expect(observe(s)).toMatchObject({
      seat: 'bench',
      wifi: 'yes',
      smoking: 'no_smoking_nearby',
    });
    facilities[0] = 'ベンチなし';
    facilities[1] = 'Wi-Fiなし';
    facilities[2] = '喫煙所なし';
    expect(observe(s)).toMatchObject({
      seat: '',
      wifi: 'no',
      smoking: '',
      quick: false,
    });
    facilities.push('故障中');
    expect(observe(s).wifi).toBe('');
    facilities.length = 0;
    facilities.push('空調あり');
    expect(observe(s)).toMatchObject({ ac: 'strong', wifi: '', seat: '' });
  });

  it('同じ facilities の配列を持つ別のスポットでも、amenities の違いをそれぞれ反映する', () => {
    const facilities = ['Wi-Fiなし', 'ソファなし', '空調弱め'];
    const plain = make(facilities);
    const marked = make(facilities, {
      wifiLevel: 'yes',
      seatingTypes: ['sofa', 'bench'],
      acLevel: 'strong',
      smokingLevel: 'allowed',
    });
    const before = observe(plain);
    expect(before).toMatchObject({ wifi: 'no', seat: '', ac: 'weak' });
    expect(observe(marked)).toMatchObject({
      wifi: '',
      seat: 'bench',
      ac: '',
      smoking: 'allowed',
      quick: true,
    });
    // 指定値のあるスポットを読んだ後も、指定値の無いスポットの結果は変わらない
    expect(observe(plain)).toEqual(before);
  });

  it('同じスポットを何度読んでも結果が変わらない（控えの値を書き換えない）', () => {
    const s = make(['背もたれ付きベンチ', 'Wi-Fi', '禁煙', '喫煙所あり'], {
      seatingTypes: ['bench_backless'],
    });
    const first = observe(s);
    for (let i = 0; i < 3; i += 1) expect(observe(s)).toEqual(first);
  });

  // 以下は、許可の形（前置き＋椅子の語＋数＋あり）の抜け道。（有料）（予約制）（利用者のみ）が不明なのと食い違う、
  // または数が0・過去の記載で「あり」にしているもの
  it.each([
    ['有料ベンチ'],
    ['予約制ソファ席'],
    ['会員用ソファ'],
    ['利用者専用ベンチ'],
    ['購入者のみカウンター席'],
    ['土日のみベンチ'],
    ['ベンチ0台'],
    ['ベンチ0脚'],
    ['ベンチ（0基）'],
    ['かつてベンチ'],
    ['以前はベンチ'],
    ['旧ベンチ'],
  ])('%s は席のタイプ・タグに出ない', (line) => {
    expect(observe(make([line])).seat).toBe('');
  });
});

describe('修正2周目の指揮役の決定（前置きの許可リスト・数は1以上）', () => {
  it.each([
    ['すずらん通りにベンチ', 'bench'],
    ['未来広場にベンチ', 'bench'],
    ['駅前にベンチ', 'bench'],
    ['ロビーにソファ', 'sofa,other'],
    ['入口にベンチ、2階にソファ', 'bench,sofa,other'],
    ['1人掛けのソファ', 'sofa,single_chair,other'],
    ['背もたれ付きの椅子', 'chair,single_chair'],
    ['木製のベンチ', 'bench'],
    ['ベンチ１台', 'bench'],
    ['ベンチ約3台', 'bench'],
    ['2階にベンチ3台', 'bench'],
    ['2階にベンチ（空席は未確認）', 'bench'],
    ['休憩所のベンチ', ''],
    ['無料のベンチ', ''],
    ['臨時ベンチ', ''],
    ['受付カウンター', ''],
    ['ベビーチェア', ''],
    ['以前は入口にベンチ', ''],
    ['入口にかつてベンチ', ''],
    ['入口にベンチがあった', ''],
    ['撤去前は入口にベンチ', ''],
    ['工事中の入口にベンチ', ''],
    ['閉鎖中の広場にベンチ', ''],
    ['入口にベンチなし', ''],
    ['2階にベンチ0台', ''],
    ['2階にベンチ（有料）', ''],
    ['入口にベンチ?', ''],
    ['入口にベンチ予定', ''],
    ['ベンチ０台', ''],
    ['ベンチ00台', ''],
    ['ベンチ約0台', ''],
    ['0台のベンチ', ''],
    ['ベンチ（0台）', ''],
    ['ベンチ0台（空席は未確認）', ''],
    ['椅子0脚', ''],
    ['ソファ0席', ''],
    ['カウンター0席', ''],
  ])('%s → %s', (line, seat) => {
    expect(observe(make([line])).seat).toBe(seat);
  });

  it('数の0はトイレ・屋根・電源でも「あり」の根拠にしない', () => {
    const toilet = (facilities: string[]) =>
      found(make(facilities), { toilet: true });
    expect(toilet(['トイレ0か所'])).toBe(false);
    expect(toilet(['トイレ1か所'])).toBe(true);
    const roof = (facilities: string[]) =>
      getKeyBadges(make(facilities)).find((b) => b.kind === 'roof')?.label;
    expect(roof(['屋根あり', '0席'])).toBe('屋根？');
    expect(roof(['屋根あり', '3席'])).toBe('屋根あり');
    expect(roof(['屋根あり', 'ベンチ0台'])).toBe('屋根？');
  });
});
