import type {
  PhotoRole,
  SeatingType,
  Spot,
  SpotAmenities,
  SpotPhoto,
} from '../lib/validation';

/** 管理画面の下書き（編集中のスポット）を作る・変える純粋な関数。引数のオブジェクトは書き換えない */

export type AmenityBooleanKey =
  'indoor' | 'toilet' | 'power' | 'desk' | 'vendingMachine';

export function amenityChoiceValue(
  value: boolean | undefined,
): '' | 'yes' | 'no' {
  if (value === true) return 'yes';
  if (value === false) return 'no';
  return '';
}

export function blank(): Spot {
  const today = new Date().toISOString().slice(0, 10);
  return {
    id: '',
    name: '',
    category: 'rest',
    cost: 'free',
    lat: 35.1709,
    lon: 136.9084,
    address: '',
    accessNote: undefined,
    seatCapacity: undefined,
    smokingArea: undefined,
    seatDetail: undefined,
    // 屋内・トイレ・充電・机・自販機は未確認（キーなし）で始める
    amenities: { seatingTypes: [] },
    photos: [],
    conditions: '',
    facilities: [],
    sourceUrl: '',
    sourceLabel: '',
    rights: '',
    verifiedAt: today,
    validUntil: today,
    published: true,
    fixture: false,
  };
}

export function normalizeDraftForSave(draft: Spot): Spot {
  const cleanedPhotos: SpotPhoto[] = (draft.photos ?? [])
    .map((p) => {
      const url = p.url.trim();
      const caption = p.caption?.trim();
      return {
        url,
        ...(caption ? { caption } : {}),
        ...(p.role ? { role: p.role } : {}),
      };
    })
    .filter((p) => p.url.length > 0);

  const rawAmenities = draft.amenities;
  const cleanedAmenities: SpotAmenities | undefined = rawAmenities
    ? {
        ...(typeof rawAmenities.indoor === 'boolean'
          ? { indoor: rawAmenities.indoor }
          : {}),
        ...(typeof rawAmenities.toilet === 'boolean'
          ? { toilet: rawAmenities.toilet }
          : {}),
        ...(typeof rawAmenities.power === 'boolean'
          ? { power: rawAmenities.power }
          : {}),
        ...(typeof rawAmenities.desk === 'boolean'
          ? { desk: rawAmenities.desk }
          : {}),
        ...(typeof rawAmenities.vendingMachine === 'boolean'
          ? { vendingMachine: rawAmenities.vendingMachine }
          : {}),
        ...(rawAmenities.seatingTypes && rawAmenities.seatingTypes.length > 0
          ? { seatingTypes: rawAmenities.seatingTypes }
          : {}),
        ...(rawAmenities.deskLevel
          ? { deskLevel: rawAmenities.deskLevel }
          : {}),
        ...(rawAmenities.roofLevel
          ? { roofLevel: rawAmenities.roofLevel }
          : {}),
        ...(rawAmenities.smokingLevel
          ? { smokingLevel: rawAmenities.smokingLevel }
          : {}),
        ...(rawAmenities.costTier ? { costTier: rawAmenities.costTier } : {}),
        ...(rawAmenities.acLevel ? { acLevel: rawAmenities.acLevel } : {}),
        ...(rawAmenities.wifiLevel
          ? { wifiLevel: rawAmenities.wifiLevel }
          : {}),
        ...(rawAmenities.powerLevel
          ? { powerLevel: rawAmenities.powerLevel }
          : {}),
        ...(rawAmenities.powerLevels && rawAmenities.powerLevels.length > 0
          ? { powerLevels: rawAmenities.powerLevels }
          : {}),
        ...(rawAmenities.stayDuration
          ? { stayDuration: rawAmenities.stayDuration }
          : {}),
        ...(rawAmenities.stayDurations && rawAmenities.stayDurations.length > 0
          ? { stayDurations: rawAmenities.stayDurations }
          : {}),
      }
    : undefined;

  const hasAmenityKeys =
    cleanedAmenities && Object.keys(cleanedAmenities).length > 0;

  const trimmedAccess = draft.accessNote?.trim();
  const trimmedSeatDetail = draft.seatDetail?.trim();

  const normalized: Spot = {
    id: draft.id.trim(),
    name: draft.name.trim(),
    category: draft.category,
    cost: draft.cost,
    lat: draft.lat,
    lon: draft.lon,
    address: draft.address.trim(),
    ...(trimmedAccess ? { accessNote: trimmedAccess } : {}),
    ...(draft.seatCapacity ? { seatCapacity: draft.seatCapacity } : {}),
    ...(draft.category === 'smoking' && draft.smokingArea
      ? { smokingArea: draft.smokingArea }
      : {}),
    ...(trimmedSeatDetail ? { seatDetail: trimmedSeatDetail } : {}),
    ...(hasAmenityKeys ? { amenities: cleanedAmenities } : {}),
    ...(cleanedPhotos.length > 0 ? { photos: cleanedPhotos } : {}),
    conditions: draft.conditions.trim(),
    facilities: draft.facilities,
    sourceUrl: draft.sourceUrl.trim(),
    sourceLabel: draft.sourceLabel.trim(),
    rights: draft.rights.trim(),
    verifiedAt: draft.verifiedAt,
    validUntil: draft.validUntil,
    published: draft.published,
    fixture: false,
  };
  return normalized;
}

/** `undefined`（未確認）はキーごと外す。`null` や `false` で埋めない */
export function withAmenityBoolean(
  current: Spot,
  key: AmenityBooleanKey,
  value: boolean | undefined,
): Spot {
  const amenities: SpotAmenities = { ...current.amenities };
  if (value === undefined) delete amenities[key];
  else amenities[key] = value;
  return { ...current, amenities };
}

export function withSeatingType(
  current: Spot,
  type: SeatingType,
  checked: boolean,
): Spot {
  const existing = current.amenities?.seatingTypes ?? [];
  const nextTypes = checked
    ? existing.includes(type)
      ? existing
      : [...existing, type]
    : existing.filter((t) => t !== type);
  return {
    ...current,
    amenities: {
      ...current.amenities,
      seatingTypes: nextTypes,
    },
  };
}

export function withPhotoRowAdded(current: Spot): Spot {
  const existing = current.photos ?? [];
  if (existing.length >= 10) return current;
  const defaultRole: PhotoRole =
    existing.length === 0
      ? 'spot'
      : existing.length === 1
        ? 'landmark'
        : 'extra';
  return {
    ...current,
    photos: [...existing, { url: '', role: defaultRole, caption: '' }],
  };
}

export function withPhotoRowUpdated(
  current: Spot,
  index: number,
  patch: Partial<SpotPhoto>,
): Spot {
  const existing = current.photos ?? [];
  return {
    ...current,
    photos: existing.map((item, i) =>
      i === index ? { ...item, ...patch } : item,
    ),
  };
}

export function withPhotoRowRemoved(current: Spot, index: number): Spot {
  const existing = current.photos ?? [];
  return {
    ...current,
    photos: existing.filter((_, i) => i !== index),
  };
}

/** 編集を始めるときの下書き。一覧のスポットと配列・オブジェクトを共有しない */
export function draftFromSpot(spot: Spot): Spot {
  return {
    ...spot,
    // 元の amenities の全キー（roofLevel・powerLevels など）をそのまま残す。
    // 未設定の真偽値を false で埋めない（未確認と「なし」を区別する）
    amenities: spot.amenities ? { ...spot.amenities } : undefined,
    photos: spot.photos ? spot.photos.map((p) => ({ ...p })) : [],
  };
}
