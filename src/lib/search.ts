import type {
  AcLevel,
  Coordinates,
  CostTier,
  CrowdLevel,
  DeskLevel,
  PowerLevel,
  RoofLevel,
  SeatScale,
  SeatingType,
  SmokingLevel,
  Spot,
  StayDuration,
  WifiLevel,
} from './validation';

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
  seatScales?: readonly SeatScale[];
  crowdLevels?: readonly CrowdLevel[];
  stayDurations?: readonly StayDuration[];
}

export type SearchResult = {
  spot: Spot;
  /** 検索の起点（エリア中心・地図中心・現在地）からの直線距離。並び順に使う */
  distance: number;
  /** 現在地からの直線距離。位置情報が許可されているときだけ入る */
  fromUser?: number;
};

const AMENITY_PATTERNS = {
  indoor: /屋内|屋根|地下|館内|室内/,
  toilet: /トイレ|お手洗い|化粧室/,
  power: /充電|電源|コンセント|USB/i,
  desk: /机|テーブル|デスク/,
  vendingMachine: /自販機|自動販売機/,
} as const;

const SEATING_PATTERNS: Record<SeatingType, RegExp> = {
  bench: /ベンチ/,
  chair: /椅子|イス|チェア/,
  sofa: /ソファ/,
  bench_backrest: /背もたれ.*ベンチ|ベンチ.*背もたれあり/,
  bench_backless: /背もたれなし.*ベンチ|ベンチ.*背もたれなし/,
  single_chair: /1人掛け|一人掛け|椅子|イス|チェア/,
  counter: /カウンター/,
  other: /ソファ|スツール|縁台|座れる|腰掛け/,
};

function spotFeatureText(spot: Spot): string {
  return [...spot.facilities, spot.conditions, spot.seatDetail ?? '']
    .join(' ')
    .normalize('NFKC');
}

export function hasAmenity(
  spot: Spot,
  key: keyof typeof AMENITY_PATTERNS,
): boolean {
  const a = spot.amenities;
  if (key === 'indoor') {
    if (a?.roofLevel === 'indoor' || a?.roofLevel === 'roofed') return true;
    if (a?.roofLevel === 'outdoor') return false;
  }
  if (key === 'desk') {
    if (a?.deskLevel === 'yes' || a?.deskLevel === 'side_table') return true;
    if (a?.deskLevel === 'no') return false;
  }
  if (key === 'power') {
    const pLevels = a?.powerLevels ?? (a?.powerLevel ? [a.powerLevel] : []);
    if (
      pLevels.some(
        (lv) =>
          lv === 'outlet' ||
          lv === 'usb' ||
          lv === 'both' ||
          lv === 'paid_nearby',
      )
    ) {
      return true;
    }
    if (pLevels.includes('none')) return false;
  }
  const explicit = a?.[key];
  if (explicit === true) return true;
  if (explicit === false) return false;
  const pattern = AMENITY_PATTERNS[key];
  return spot.facilities.some((item) => pattern.test(item));
}

export function hasFreeAccess(spot: Spot): boolean {
  if (spot.cost === 'unknown' || spot.cost === 'paid') return false;
  const tier = spot.amenities?.costTier;
  if (tier === 'paid' || tier === 'unknown') return false;
  if (tier === 'free' || tier === 'conditional_free') return true;
  return spot.cost === 'free';
}

export function hasSmokingSpace(spot: Spot): boolean {
  const level = spot.amenities?.smokingLevel;
  if (level === 'allowed' || level === 'no_smoking_nearby') return true;
  if (level === 'no_smoking') return false;
  const text = spotFeatureText(spot);
  if (/近くに喫煙所なし|喫煙所なし/.test(text)) return false;
  if (/喫煙可|喫煙所|喫煙スペース|喫煙ルーム|分煙/.test(text)) return true;
  return false;
}

export function hasSeatingType(spot: Spot, type: SeatingType): boolean {
  const explicitTypes = spot.amenities?.seatingTypes;
  if (explicitTypes && explicitTypes.length > 0) {
    if (explicitTypes.includes(type)) return true;
    // 'single_chair' ⇔ 'chair' の意味的互換
    if (type === 'single_chair' && explicitTypes.includes('chair')) return true;
    if (type === 'chair' && explicitTypes.includes('single_chair')) return true;
    // 'bench' は背もたれあり／なしのベンチも包含
    if (
      type === 'bench' &&
      (explicitTypes.includes('bench_backrest') ||
        explicitTypes.includes('bench_backless'))
    ) {
      return true;
    }
    // 'other' はソファ等も包含
    if (type === 'other' && explicitTypes.includes('sofa')) return true;
  }
  const pattern = SEATING_PATTERNS[type];
  return spot.facilities.some((item) => pattern.test(item));
}

export function matchesDeskLevel(spot: Spot, level: DeskLevel): boolean {
  const explicit = spot.amenities?.deskLevel;
  if (explicit) return explicit === level;
  if (spot.amenities?.desk === true && level === 'yes') return true;
  if (spot.amenities?.desk === false && level === 'no') return true;
  const facText = spot.facilities.join(' ').normalize('NFKC');
  if (level === 'side_table') return /サイドテーブル|小テーブル/.test(facText);
  if (level === 'yes') return /机|テーブル|デスク/.test(facText);
  if (level === 'no') return /机なし|テーブルなし/.test(facText);
  return false;
}

export function matchesRoofLevel(spot: Spot, level: RoofLevel): boolean {
  const explicit = spot.amenities?.roofLevel;
  if (explicit) return explicit === level;
  const facText = spot.facilities.join(' ').normalize('NFKC');
  if (level === 'roofed') {
    if (/屋根付|屋根あり|半屋外|テラス|ひさし|高架下/.test(facText))
      return true;
    return false;
  }
  if (level === 'indoor') {
    if (/屋根付|半屋外/.test(facText)) return false;
    if (spot.amenities?.indoor === true) return true;
    return /完全屋内|屋内|室内|館内|地下街/.test(facText);
  }
  if (level === 'outdoor') {
    if (
      spot.amenities?.indoor === false &&
      !/屋根付|屋根あり|半屋外/.test(facText)
    ) {
      return true;
    }
    return /完全屋外|屋外（屋根なし）|屋根なし/.test(facText);
  }
  return false;
}

export function matchesSmokingLevel(spot: Spot, level: SmokingLevel): boolean {
  const explicit = spot.amenities?.smokingLevel;
  if (explicit) return explicit === level;
  const text = spotFeatureText(spot);
  if (level === 'allowed') {
    return /喫煙可|喫煙可能/.test(text);
  }
  if (level === 'no_smoking_nearby') {
    return /近くに喫煙所あり|喫煙所あり|喫煙スペースあり/.test(text);
  }
  if (level === 'no_smoking') {
    if (/近くに喫煙所あり|喫煙所あり|喫煙可/.test(text)) return false;
    return /禁煙/.test(text);
  }
  return false;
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

export function matchesAcLevel(spot: Spot, level: AcLevel): boolean {
  const explicit = spot.amenities?.acLevel;
  if (explicit) return explicit === level;
  const facText = spot.facilities.join(' ').normalize('NFKC');
  if (level === 'strong') return /空調あり|冷暖房完備|しっかり効/.test(facText);
  if (level === 'weak') return /空調弱め|微風/.test(facText);
  if (level === 'none') return /空調なし/.test(facText);
  return false;
}

export function matchesWifiLevel(spot: Spot, level: WifiLevel): boolean {
  const explicit = spot.amenities?.wifiLevel;
  if (explicit) return explicit === level;
  const facText = spot.facilities.join(' ').normalize('NFKC');
  if (level === 'yes') {
    if (/Wi-?Fiなし/i.test(facText)) return false;
    return /Wi-?Fi|ワイファイ|無線LAN/i.test(facText);
  }
  if (level === 'no') {
    return /Wi-?Fiなし/i.test(facText);
  }
  return false;
}

export function matchesPowerLevel(spot: Spot, level: PowerLevel): boolean {
  const a = spot.amenities;
  const explicitList =
    a?.powerLevels && a.powerLevels.length > 0
      ? a.powerLevels
      : a?.powerLevel
        ? [a.powerLevel]
        : null;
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
  const facText = spot.facilities.join(' ').normalize('NFKC');
  const hasOutlet = /コンセント/.test(facText);
  const hasUsb = /USB/i.test(facText);
  if (level === 'both') return hasOutlet && hasUsb;
  if (level === 'outlet') return hasOutlet;
  if (level === 'usb') return hasUsb;
  if (level === 'paid_nearby')
    return /有料充電|ChargeSPOT|チャージスポット/i.test(facText);
  if (level === 'none')
    return a?.power === false || /電源なし|充電なし/.test(facText);
  return false;
}

export function matchesSeatScale(spot: Spot, scale: SeatScale): boolean {
  return spot.seatScale === scale;
}

export function matchesCrowdLevel(spot: Spot, level: CrowdLevel): boolean {
  return spot.amenities?.crowdLevel === level;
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
  const seatScales = filters.seatScales ?? [];
  const crowdLevels = filters.crowdLevels ?? [];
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
        seatScales.length > 0 &&
        !seatScales.some((sc) => matchesSeatScale(s, sc))
      ) {
        return false;
      }
      if (
        crowdLevels.length > 0 &&
        !crowdLevels.some((lv) => matchesCrowdLevel(s, lv))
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

export function getSeatScaleBadgeText(spot: Spot): string {
  if (spot.seatScale === 'few') return '席数：少なめ';
  if (spot.seatScale === 'normal') return '席数：普通';
  if (spot.seatScale === 'many') return '席数：多め';
  return '席数：現地確認中';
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

function resolveRoofLevel(spot: Spot): RoofLevel | null {
  return (
    spot.amenities?.roofLevel ??
    (matchesRoofLevel(spot, 'roofed')
      ? 'roofed'
      : matchesRoofLevel(spot, 'indoor')
        ? 'indoor'
        : matchesRoofLevel(spot, 'outdoor')
          ? 'outdoor'
          : null)
  );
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
  if (spot.seatScale === 'few')
    return { kind: 'seats', label: '〜5人座れる', tone: 'neutral' };
  if (spot.seatScale === 'normal')
    return { kind: 'seats', label: '6〜15人座れる', tone: 'good' };
  if (spot.seatScale === 'many')
    return { kind: 'seats', label: '15人以上座れる', tone: 'good' };
  return { kind: 'seats', label: '座れる人数？', tone: 'unknown' };
}

function powerBadge(spot: Spot): KeyBadge {
  if (
    matchesPowerLevel(spot, 'outlet') ||
    matchesPowerLevel(spot, 'usb') ||
    matchesPowerLevel(spot, 'both')
  ) {
    return { kind: 'power', label: '電源あり', tone: 'good' };
  }
  if (matchesPowerLevel(spot, 'paid_nearby'))
    return { kind: 'power', label: '有料充電あり', tone: 'caution' };
  if (matchesPowerLevel(spot, 'none'))
    return { kind: 'power', label: '電源なし', tone: 'neutral' };
  return { kind: 'power', label: '電源？', tone: 'unknown' };
}

/** 喫煙できる場所だけに出す。喫煙場所そのものの屋内／屋外を示す */
function smokingBadge(spot: Spot): KeyBadge | null {
  if (matchesSmokingLevel(spot, 'no_smoking_nearby'))
    return { kind: 'smoking', label: '近くに喫煙所', tone: 'caution' };
  if (!hasSmokingSpace(spot)) return null;
  const level = resolveRoofLevel(spot);
  if (level === 'indoor')
    return { kind: 'smoking', label: '喫煙所・屋内', tone: 'good' };
  if (level === 'roofed')
    return { kind: 'smoking', label: '喫煙所・屋外（屋根あり）', tone: 'good' };
  if (level === 'outdoor')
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
