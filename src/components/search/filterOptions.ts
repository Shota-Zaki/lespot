import {
  acLevelLabels,
  costTierLabels,
  deskLevelLabels,
  powerLevelLabels,
  roofLevelLabels,
  seatCapacityLabels,
  seatingTypeLabels,
  smokingAreaLabels,
  smokingLevelLabels,
  stayDurationLabels,
  wifiLevelLabels,
} from '../../lib/config';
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
  StayDuration,
  WifiLevel,
} from '../../lib/validation';
import type { IconName } from '../ui/Icon';

export type QuickChipKey =
  | 'freeOnly'
  | 'smokingSpace'
  | 'indoor'
  | 'toilet'
  | 'power'
  | 'desk'
  | 'vendingMachine';

export const QUICK_AMENITY_CHIPS: ReadonlyArray<{
  key: QuickChipKey;
  shortLabel: string;
  detailLabel: string;
  icon: IconName;
}> = [
  { key: 'freeOnly', shortLabel: '無料', detailLabel: '無料のみ', icon: 'yen' },
  {
    key: 'smokingSpace',
    shortLabel: '喫煙スペース',
    detailLabel: '喫煙スペースあり',
    icon: 'smoking',
  },
  {
    key: 'indoor',
    shortLabel: '屋内',
    detailLabel: '屋内（屋根付き）',
    icon: 'roof',
  },
  {
    key: 'toilet',
    shortLabel: 'トイレ',
    detailLabel: 'トイレあり',
    icon: 'toilet',
  },
  { key: 'power', shortLabel: '充電', detailLabel: '充電あり', icon: 'power' },
  { key: 'desk', shortLabel: '机あり', detailLabel: '机あり', icon: 'desk' },
  {
    key: 'vendingMachine',
    shortLabel: '自販機',
    detailLabel: '自販機あり',
    icon: 'vending',
  },
];

export const SEATING_TYPE_OPTIONS: ReadonlyArray<{
  value: SeatingType;
  label: string;
}> = [
  { value: 'bench_backrest', label: seatingTypeLabels.bench_backrest },
  { value: 'bench_backless', label: seatingTypeLabels.bench_backless },
  { value: 'single_chair', label: seatingTypeLabels.single_chair },
  { value: 'counter', label: seatingTypeLabels.counter },
  { value: 'other', label: seatingTypeLabels.other },
];

export const DESK_LEVEL_OPTIONS: ReadonlyArray<{
  value: DeskLevel;
  label: string;
}> = [
  { value: 'yes', label: deskLevelLabels.yes },
  { value: 'side_table', label: deskLevelLabels.side_table },
  { value: 'no', label: deskLevelLabels.no },
];

export const ROOF_LEVEL_OPTIONS: ReadonlyArray<{
  value: RoofLevel;
  label: string;
}> = [
  { value: 'indoor', label: roofLevelLabels.indoor },
  { value: 'roofed', label: roofLevelLabels.roofed },
  { value: 'outdoor', label: roofLevelLabels.outdoor },
];

export const SMOKING_LEVEL_OPTIONS: ReadonlyArray<{
  value: SmokingLevel;
  label: string;
}> = [
  { value: 'allowed', label: smokingLevelLabels.allowed },
  { value: 'no_smoking_nearby', label: smokingLevelLabels.no_smoking_nearby },
  { value: 'no_smoking', label: smokingLevelLabels.no_smoking },
];

export const COST_TIER_OPTIONS: ReadonlyArray<{
  value: Exclude<CostTier, 'unknown'>;
  label: string;
}> = [
  { value: 'free', label: costTierLabels.free },
  { value: 'conditional_free', label: costTierLabels.conditional_free },
  { value: 'paid', label: costTierLabels.paid },
];

export const AC_LEVEL_OPTIONS: ReadonlyArray<{
  value: AcLevel;
  label: string;
}> = [
  { value: 'strong', label: acLevelLabels.strong },
  { value: 'weak', label: acLevelLabels.weak },
  { value: 'none', label: acLevelLabels.none },
];

export const WIFI_LEVEL_OPTIONS: ReadonlyArray<{
  value: WifiLevel;
  label: string;
}> = [
  { value: 'yes', label: wifiLevelLabels.yes },
  { value: 'no', label: wifiLevelLabels.no },
];

export const POWER_LEVEL_OPTIONS: ReadonlyArray<{
  value: PowerLevel;
  label: string;
}> = [
  { value: 'outlet', label: powerLevelLabels.outlet },
  { value: 'usb', label: powerLevelLabels.usb },
  { value: 'both', label: powerLevelLabels.both },
  { value: 'paid_nearby', label: powerLevelLabels.paid_nearby },
  { value: 'none', label: powerLevelLabels.none },
];

export const SEAT_CAPACITY_OPTIONS: ReadonlyArray<{
  value: SeatCapacity;
  label: string;
}> = (Object.keys(seatCapacityLabels) as SeatCapacity[]).map((value) => ({
  value,
  label: seatCapacityLabels[value],
}));

export const SMOKING_AREA_OPTIONS: ReadonlyArray<{
  value: SmokingArea;
  label: string;
}> = [
  { value: 'indoor', label: smokingAreaLabels.indoor },
  { value: 'outdoor', label: smokingAreaLabels.outdoor },
];

export const STAY_DURATION_OPTIONS: ReadonlyArray<{
  value: StayDuration;
  label: string;
}> = [
  { value: 'short_15m', label: stayDurationLabels.short_15m },
  { value: 'medium_1h', label: stayDurationLabels.medium_1h },
  { value: 'long', label: stayDurationLabels.long },
];
