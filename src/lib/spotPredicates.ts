/**
 * 検索条件の述語（設備・料金・喫煙・席の種類・滞在時間・語句）。search.ts が同じ名前で出し直す。
 * 項目ごとの判定は facilityLevels.ts
 */
import type {
  AcLevel,
  CostTier,
  DeskLevel,
  PowerLevel,
  RoofLevel,
  SeatCapacity,
  SeatingType,
  SmokingArea,
  SmokingLevel,
  Spot,
  StayDuration,
  WifiLevel,
} from './validation';
import type { AmenityKey } from './facilityForms';
import { readOtherText, readPowerText } from './facilityText';
import {
  SEATING_COVERS,
  SEATING_ITEMS,
  explicitPowerLevels,
  resolveAcLevel,
  resolveDeskLevel,
  resolveItemState,
  resolvePowerState,
  resolveRoofLevel,
  resolveSmokingState,
  resolveWifiLevel,
  seatAffirmed,
  seatContradicted,
} from './facilityLevels';

export function hasAmenity(spot: Spot, key: AmenityKey): boolean {
  // 屋内は「屋内」「屋根あり」、充電は「あり」「有料充電が近くにある」のときだけ一致させる
  if (key === 'indoor') {
    const level = resolveRoofLevel(spot);
    return level === 'indoor' || level === 'roofed';
  }
  if (key === 'power') {
    const state = resolvePowerState(spot);
    return state === 'available' || state === 'paid_nearby';
  }
  // 机は「机あり」「サイドテーブル」、トイレ・自販機は「あり」のときだけ一致させる（不明・なしは一致しない）
  if (key === 'desk') {
    const level = resolveDeskLevel(spot);
    return level === 'yes' || level === 'side_table';
  }
  return resolveItemState(spot, key) === true;
}

export function hasFreeAccess(spot: Spot): boolean {
  if (spot.cost === 'unknown' || spot.cost === 'paid') return false;
  const tier = spot.amenities?.costTier;
  if (tier === 'paid' || tier === 'unknown') return false;
  if (tier === 'free' || tier === 'conditional_free') return true;
  return spot.cost === 'free';
}

/** 喫煙所カテゴリ、または喫煙の区分が喫煙可・近くに喫煙所あり・喫煙所ありのとき（不明・なし・禁煙は一致しない） */
export function hasSmokingSpace(spot: Spot): boolean {
  if (spot.category === 'smoking') return true;
  const state = resolveSmokingState(spot);
  return (
    state === 'allowed' || state === 'no_smoking_nearby' || state === 'space'
  );
}

/**
 * 席の種類（検索条件「席のタイプ」・設備タグが同じ判定を使う）。
 * 指定値（seatingTypes。互換は SEATING_COVERS）は、設備の文とはっきり食い違わなければ一致する。
 * 指定値に無い種類も、文で「ある」と読めれば一致する（和集合）。背もたれのあり／なしは、同じ行にベンチと書いてあるときだけ読む
 */
export function hasSeatingType(spot: Spot, type: SeatingType): boolean {
  const text = readOtherText(spot);
  const explicitTypes = spot.amenities?.seatingTypes ?? [];
  if (
    SEATING_COVERS[type].some(
      (covered) =>
        explicitTypes.includes(covered) && !seatContradicted(text, covered),
    )
  )
    return true;
  if (type === 'bench_backrest' || type === 'bench_backless')
    return (
      seatAffirmed(text, 'bench') &&
      !seatContradicted(text, type) &&
      text.bench.has(type === 'bench_backrest' ? 'backrest' : 'backless')
    );
  return SEATING_ITEMS[type].some((key) => seatAffirmed(text, key));
}

/** 選んだ区分と、スポットの机の区分が同じときだけ一致する（不明はどの区分にも一致しない） */
export function matchesDeskLevel(spot: Spot, level: DeskLevel): boolean {
  return resolveDeskLevel(spot) === level;
}

/** 選んだ区分と、スポットの屋根の区分が同じときだけ一致する（不明はどの区分にも一致しない） */
export function matchesRoofLevel(spot: Spot, level: RoofLevel): boolean {
  return resolveRoofLevel(spot) === level;
}

/** 選んだ区分と、スポットの喫煙の区分が同じときだけ一致する（不明はどの区分にも一致しない） */
export function matchesSmokingLevel(spot: Spot, level: SmokingLevel): boolean {
  return resolveSmokingState(spot) === level;
}

export function matchesCostTier(
  spot: Spot,
  tier: Exclude<CostTier, 'unknown'>,
): boolean {
  if (spot.cost === 'unknown') return false;
  const explicit = spot.amenities?.costTier;
  if (explicit) {
    if (explicit === 'unknown') return false;
    return explicit === tier;
  }
  const cond = spot.conditions.normalize('NFKC');
  if (tier === 'paid') {
    return spot.cost === 'paid';
  }
  const isConditional =
    spot.cost === 'free' &&
    /施設利用者|購入者|店舗利用者|条件付き無料|ワンドリンク|入館者/.test(cond);
  if (tier === 'conditional_free') {
    return isConditional;
  }
  if (tier === 'free') {
    return spot.cost === 'free' && !isConditional;
  }
  return false;
}

/** 選んだ区分と、スポットの空調の区分が同じときだけ一致する（不明はどの区分にも一致しない） */
export function matchesAcLevel(spot: Spot, level: AcLevel): boolean {
  return resolveAcLevel(spot) === level;
}

/** 選んだ区分と、スポットの Wi-Fi の区分が同じときだけ一致する（不明はどの区分にも一致しない） */
export function matchesWifiLevel(spot: Spot, level: WifiLevel): boolean {
  return resolveWifiLevel(spot) === level;
}

export function matchesPowerLevel(spot: Spot, level: PowerLevel): boolean {
  const state = resolvePowerState(spot);
  // 「なし」は電源の区分が「なし」のときだけ。区分が「なし」「不明」のスポットは種類にも一致しない
  if (level === 'none') return state === 'none';
  if (state === null || state === 'none') return false;
  const explicitList = explicitPowerLevels(spot);
  if (explicitList) {
    if (explicitList.includes(level)) return true;
    if (
      (level === 'outlet' || level === 'usb') &&
      explicitList.includes('both')
    ) {
      return true;
    }
    return false;
  }
  const text = readPowerText(spot);
  if (level === 'both') return text.has('outlet') && text.has('usb');
  if (level === 'outlet') return text.has('outlet');
  if (level === 'usb') return text.has('usb');
  return text.has('paid') || text.has('charged') || text.has('usbCharged');
}

export function matchesSeatCapacity(
  spot: Spot,
  capacity: SeatCapacity,
): boolean {
  return spot.seatCapacity === capacity;
}

/** 喫煙所カテゴリで屋内／屋外が確認済みのものだけ一致させる（未確認は含めない） */
export function matchesSmokingArea(spot: Spot, area: SmokingArea): boolean {
  return spot.category === 'smoking' && spot.smokingArea === area;
}

export function matchesStayDuration(
  spot: Spot,
  duration: StayDuration,
): boolean {
  const a = spot.amenities;
  if (a?.stayDurations && a.stayDurations.length > 0) {
    return a.stayDurations.includes(duration);
  }
  if (a?.stayDuration) {
    return a.stayDuration === duration;
  }
  return false;
}

/**
 * 「指定なし」と個別選択肢の排他＆複数選択（OR）トグルヘルパー：
 * - 個別条件を選択すると「指定なし（空配列）」は自動的に解除され、その条件がONになる
 * - 既に選ばれている条件をもう一度押すとOFFになる（すべて外れたら空配列＝指定なしに戻る）
 */
export function toggleMultiFilterOption<T extends string>(
  current: readonly T[] | undefined,
  value: T,
): T[] {
  const list = current ?? [];
  if (list.includes(value)) {
    return list.filter((item) => item !== value);
  }
  return [...list, value];
}

export function matchesSpotQuery(spot: Spot, rawQuery: string): boolean {
  const normalizedQuery = rawQuery
    .trim()
    .normalize('NFKC')
    .toLocaleLowerCase('ja');
  if (!normalizedQuery) return true;
  const haystack = [
    spot.name,
    spot.address,
    spot.accessNote ?? '',
    ...spot.facilities,
  ]
    .join(' ')
    .normalize('NFKC')
    .toLocaleLowerCase('ja');
  return haystack.includes(normalizedQuery);
}
