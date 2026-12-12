import { defaultFilters, seatCapacityLabels } from './config';
import type {
  AcLevel,
  Coordinates,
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
import { resolvePowerState, resolveRoofLevel } from './facilityLevels';
import {
  hasAmenity,
  hasFreeAccess,
  hasSeatingType,
  hasSmokingSpace,
  matchesAcLevel,
  matchesCostTier,
  matchesDeskLevel,
  matchesPowerLevel,
  matchesRoofLevel,
  matchesSeatCapacity,
  matchesSmokingArea,
  matchesSmokingLevel,
  matchesSpotQuery,
  matchesStayDuration,
  matchesWifiLevel,
  toggleMultiFilterOption,
} from './spotPredicates';

export interface Filters {
  query: string;
  category: Spot['category'] | 'all';
  radius: number;
  freeOnly?: boolean;
  smokingSpace?: boolean;
  indoor: boolean;
  toilet: boolean;
  power: boolean;
  desk: boolean;
  seatingType: 'all' | SeatingType;
  vendingMachine: boolean;
  seatingTypes?: readonly SeatingType[];
  deskLevels?: readonly DeskLevel[];
  roofLevels?: readonly RoofLevel[];
  smokingLevels?: readonly SmokingLevel[];
  costTiers?: readonly Exclude<CostTier, 'unknown'>[];
  acLevels?: readonly AcLevel[];
  wifiLevels?: readonly WifiLevel[];
  powerLevels?: readonly PowerLevel[];
  seatCapacities?: readonly SeatCapacity[];
  smokingAreas?: readonly SmokingArea[];
  stayDurations?: readonly StayDuration[];
}

export type SearchResult = {
  spot: Spot;
  /** 検索の起点（エリア中心・地図中心・現在地）からの直線距離。並び順に使う */
  distance: number;
  /** 現在地からの直線距離。位置情報が許可されているときだけ入る */
  fromUser?: number;
};

// 検索条件の述語は spotPredicates.ts にある。今までどおり search.ts から import できるように出し直す
export {
  hasAmenity,
  hasFreeAccess,
  hasSeatingType,
  hasSmokingSpace,
  matchesAcLevel,
  matchesCostTier,
  matchesDeskLevel,
  matchesPowerLevel,
  matchesRoofLevel,
  matchesSeatCapacity,
  matchesSmokingArea,
  matchesSmokingLevel,
  matchesSpotQuery,
  matchesStayDuration,
  matchesWifiLevel,
  toggleMultiFilterOption,
};

/**
 * 絞り込みが既定のままか（一覧の「絞り込みをリセット」「条件をクリア」を出すかの判断に使う）。
 * 検索語は前後の空白を含めて既定と比べる（trim しない）。
 * freeOnly・smokingSpace と配列の条件は、undefined を既定（false・空）として扱う。
 */
export function isDefaultFilters(filters: Filters): boolean {
  return !(
    filters.query !== defaultFilters.query ||
    filters.category !== defaultFilters.category ||
    filters.radius !== defaultFilters.radius ||
    Boolean(filters.freeOnly) ||
    Boolean(filters.smokingSpace) ||
    filters.indoor !== defaultFilters.indoor ||
    filters.toilet !== defaultFilters.toilet ||
    filters.power !== defaultFilters.power ||
    filters.desk !== defaultFilters.desk ||
    filters.seatingType !== defaultFilters.seatingType ||
    filters.vendingMachine !== defaultFilters.vendingMachine ||
    (filters.seatingTypes?.length ?? 0) > 0 ||
    (filters.deskLevels?.length ?? 0) > 0 ||
    (filters.roofLevels?.length ?? 0) > 0 ||
    (filters.smokingLevels?.length ?? 0) > 0 ||
    (filters.costTiers?.length ?? 0) > 0 ||
    (filters.acLevels?.length ?? 0) > 0 ||
    (filters.wifiLevels?.length ?? 0) > 0 ||
    (filters.powerLevels?.length ?? 0) > 0 ||
    (filters.seatCapacities?.length ?? 0) > 0 ||
    (filters.smokingAreas?.length ?? 0) > 0 ||
    (filters.stayDurations?.length ?? 0) > 0
  );
}

export function distanceMeters(a: Coordinates, b: Coordinates): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}

export function searchSpots(
  spots: Spot[],
  origin: Coordinates,
  filters: Filters,
  _today?: string,
): SearchResult[] {
  void _today;
  const q = filters.query.trim().normalize('NFKC').toLocaleLowerCase('ja');
  const seatingTypes = filters.seatingTypes ?? [];
  const deskLevels = filters.deskLevels ?? [];
  const roofLevels = filters.roofLevels ?? [];
  const smokingLevels = filters.smokingLevels ?? [];
  const costTiers = filters.costTiers ?? [];
  const acLevels = filters.acLevels ?? [];
  const wifiLevels = filters.wifiLevels ?? [];
  const powerLevels = filters.powerLevels ?? [];
  const seatCapacities = filters.seatCapacities ?? [];
  const smokingAreas = filters.smokingAreas ?? [];
  const stayDurations = filters.stayDurations ?? [];

  return spots
    .map((spot) => ({ spot, distance: distanceMeters(origin, spot) }))
    .filter(({ spot: s, distance }) => {
      if (distance > filters.radius) return false;
      if (filters.category !== 'all' && s.category !== filters.category)
        return false;
      if (filters.freeOnly && !hasFreeAccess(s)) return false;
      if (filters.smokingSpace && !hasSmokingSpace(s)) return false;
      if (filters.indoor && !hasAmenity(s, 'indoor')) return false;
      if (filters.toilet && !hasAmenity(s, 'toilet')) return false;
      if (filters.power && !hasAmenity(s, 'power')) return false;
      if (filters.desk && !hasAmenity(s, 'desk')) return false;
      if (filters.vendingMachine && !hasAmenity(s, 'vendingMachine'))
        return false;
      if (
        filters.seatingType !== 'all' &&
        !hasSeatingType(s, filters.seatingType)
      ) {
        return false;
      }
      if (
        seatingTypes.length > 0 &&
        !seatingTypes.some((t) => hasSeatingType(s, t))
      ) {
        return false;
      }
      if (
        deskLevels.length > 0 &&
        !deskLevels.some((lv) => matchesDeskLevel(s, lv))
      ) {
        return false;
      }
      if (
        roofLevels.length > 0 &&
        !roofLevels.some((lv) => matchesRoofLevel(s, lv))
      ) {
        return false;
      }
      if (
        smokingLevels.length > 0 &&
        !smokingLevels.some((lv) => matchesSmokingLevel(s, lv))
      ) {
        return false;
      }
      if (
        costTiers.length > 0 &&
        !costTiers.some((tier) => matchesCostTier(s, tier))
      ) {
        return false;
      }
      if (
        acLevels.length > 0 &&
        !acLevels.some((lv) => matchesAcLevel(s, lv))
      ) {
        return false;
      }
      if (
        wifiLevels.length > 0 &&
        !wifiLevels.some((lv) => matchesWifiLevel(s, lv))
      ) {
        return false;
      }
      if (
        powerLevels.length > 0 &&
        !powerLevels.some((lv) => matchesPowerLevel(s, lv))
      ) {
        return false;
      }
      if (
        seatCapacities.length > 0 &&
        !seatCapacities.some((c) => matchesSeatCapacity(s, c))
      ) {
        return false;
      }
      if (
        smokingAreas.length > 0 &&
        !smokingAreas.some((a) => matchesSmokingArea(s, a))
      ) {
        return false;
      }
      if (
        stayDurations.length > 0 &&
        !stayDurations.some((dur) => matchesStayDuration(s, dur))
      ) {
        return false;
      }
      return matchesSpotQuery(s, q);
    })
    .sort(
      (a, b) =>
        a.distance - b.distance ||
        (a.spot.id < b.spot.id ? -1 : a.spot.id > b.spot.id ? 1 : 0),
    );
}

export function formatDistance(meters: number): string {
  if (meters < 10) return '10m未満';
  const rounded = Math.round(meters / 10) * 10;
  return rounded < 1000 ? `約${rounded}m` : `約${(meters / 1000).toFixed(1)}km`;
}

export function calcWalkingMinutes(distanceMeters: number): number {
  const safeMeters = Number.isFinite(distanceMeters)
    ? Math.max(0, distanceMeters)
    : 0;
  return Math.max(1, Math.ceil(safeMeters / WALKING_METERS_PER_MINUTE));
}

export function formatWalkingDistance(distanceMeters: number): string {
  const safeMeters = Number.isFinite(distanceMeters)
    ? Math.max(0, distanceMeters)
    : 0;
  const minutes = calcWalkingMinutes(safeMeters);
  if (safeMeters < 1000) {
    const metersInt = Math.max(1, Math.round(safeMeters));
    return `ここから${metersInt}m・徒歩約${minutes}分`;
  }
  const km = (safeMeters / 1000).toFixed(1);
  return `ここから${km}km・徒歩約${minutes}分`;
}

export function getSpotAmenityTags(spot: Spot): string[] {
  const tags: string[] = [];
  if (hasAmenity(spot, 'indoor')) tags.push('屋内');
  if (hasAmenity(spot, 'toilet')) tags.push('トイレ');
  if (hasAmenity(spot, 'power')) tags.push('充電');
  if (hasAmenity(spot, 'desk')) tags.push('机');
  if (hasSmokingSpace(spot)) tags.push('喫煙スペース');
  if (hasSeatingType(spot, 'bench')) tags.push('ベンチ');
  if (hasSeatingType(spot, 'chair')) tags.push('椅子');
  if (hasSeatingType(spot, 'sofa')) tags.push('ソファ');
  if (hasSeatingType(spot, 'counter')) tags.push('カウンター');
  if (hasAmenity(spot, 'vendingMachine')) tags.push('自販機');
  if (matchesWifiLevel(spot, 'yes')) tags.push('Wi-Fi');
  return tags;
}

/** 徒歩分数の計算に使う速度（m/分）。不動産表示の目安と同じ80m/分。直線距離なので実際の道のりより短めに出る */
export const WALKING_METERS_PER_MINUTE = 80;

/** 一覧カードで大きく出す短い徒歩表記（例：「約3分」） */
export function formatWalkingMinutesShort(meters: number): string {
  return `約${calcWalkingMinutes(meters)}分`;
}

export type KeyBadgeKind = 'roof' | 'seats' | 'power' | 'smoking' | 'cost';
/** good=助かる / caution=条件あり / neutral=なし・有料 / unknown=未確認 */
export type KeyBadgeTone = 'good' | 'caution' | 'neutral' | 'unknown';
export interface KeyBadge {
  kind: KeyBadgeKind;
  label: string;
  tone: KeyBadgeTone;
}

function roofBadge(spot: Spot): KeyBadge {
  const level = resolveRoofLevel(spot);
  if (level === 'indoor') return { kind: 'roof', label: '屋内', tone: 'good' };
  if (level === 'roofed')
    return { kind: 'roof', label: '屋根あり', tone: 'good' };
  if (level === 'outdoor')
    return { kind: 'roof', label: '屋根なし', tone: 'neutral' };
  return { kind: 'roof', label: '屋根？', tone: 'unknown' };
}

function seatsBadge(spot: Spot): KeyBadge {
  if (spot.seatCapacity)
    return {
      kind: 'seats',
      label: `${seatCapacityLabels[spot.seatCapacity]}座れる`,
      tone: spot.seatCapacity === '1-2' ? 'neutral' : 'good',
    };
  return { kind: 'seats', label: '座れる人数？', tone: 'unknown' };
}

function powerBadge(spot: Spot): KeyBadge {
  const state = resolvePowerState(spot);
  if (state === 'available')
    return { kind: 'power', label: '電源あり', tone: 'good' };
  if (state === 'paid_nearby')
    return { kind: 'power', label: '有料充電あり', tone: 'caution' };
  if (state === 'none')
    return { kind: 'power', label: '電源なし', tone: 'neutral' };
  return { kind: 'power', label: '電源？', tone: 'unknown' };
}

/** 喫煙できる場所だけに出す。喫煙場所そのものの屋内／屋外を示す */
function smokingBadge(spot: Spot): KeyBadge | null {
  if (matchesSmokingLevel(spot, 'no_smoking_nearby'))
    return { kind: 'smoking', label: '近くに喫煙所', tone: 'caution' };
  if (!hasSmokingSpace(spot)) return null;
  // 屋内／屋外は喫煙区画そのものの確認値だけを使い、施設全体の屋根から推測しない
  if (spot.smokingArea === 'indoor')
    return { kind: 'smoking', label: '喫煙所・屋内', tone: 'good' };
  if (spot.smokingArea === 'outdoor')
    return { kind: 'smoking', label: '喫煙所・屋外', tone: 'neutral' };
  return { kind: 'smoking', label: '喫煙所・屋内外？', tone: 'unknown' };
}

function costBadge(spot: Spot): KeyBadge {
  if (matchesCostTier(spot, 'free'))
    return { kind: 'cost', label: '無料', tone: 'good' };
  if (matchesCostTier(spot, 'conditional_free'))
    return { kind: 'cost', label: '条件付き無料', tone: 'caution' };
  if (matchesCostTier(spot, 'paid'))
    return { kind: 'cost', label: '有料', tone: 'neutral' };
  return { kind: 'cost', label: '料金？', tone: 'unknown' };
}

/**
 * 各スポットで必ず見せる項目（2026-12-05 ユーザー指定）：
 * 屋根の有無・座れる人数・電源・（喫煙所なら）屋内か屋外か。加えて無料優先のため料金。
 * 根拠がないものは「？（未確認）」にし、あり・無料とは表示しない。
 */
export function getKeyBadges(spot: Spot): KeyBadge[] {
  const smoking = smokingBadge(spot);
  return [
    roofBadge(spot),
    seatsBadge(spot),
    powerBadge(spot),
    ...(smoking ? [smoking] : []),
    costBadge(spot),
  ];
}

/** キーバッジと重複するタグを除いた設備タグ */
export function getExtraAmenityTags(spot: Spot): string[] {
  const shown = new Set(['屋内', '充電', '喫煙スペース']);
  return getSpotAmenityTags(spot).filter((tag) => !shown.has(tag));
}
