import { isFresh, type Spot } from './validation';

export type PinGenre = 'free' | 'cafe' | 'paid' | 'park' | 'public' | 'other';

export interface PinTheme {
  id: PinGenre;
  label: string;
  description: string;
  color: string;
}

/**
 * ピン色分けの拡張土台。
 * 今後「電源あり」「屋内」「仮眠」などのジャンルを追加する場合は、
 * PinGenre / PIN_THEMES / resolvePinGenre を拡張して利用する。
 */
export const PIN_THEMES: Record<PinGenre, PinTheme> = {
  cafe: {
    id: 'cafe',
    label: 'カフェ',
    description: 'カフェ・飲食を伴う休憩場所',
    color: '#b45309',
  },
  free: {
    id: 'free',
    label: '無料',
    description: '確認期限内で無料で休めるスポット',
    color: '#08796f',
  },
  paid: {
    id: 'paid',
    label: '有料',
    description: '確認期限内で有料の休憩スポット',
    color: '#1a73e8',
  },
  park: {
    id: 'park',
    label: '公園・広場（要確認）',
    description: '料金未確認または確認期限切れの公園',
    color: '#2e7d32',
  },
  public: {
    id: 'public',
    label: '公共施設（要確認）',
    description: '料金未確認または確認期限切れの公共施設',
    color: '#4f5d95',
  },
  other: {
    id: 'other',
    label: 'その他（要確認）',
    description: 'その他の休憩スポット',
    color: '#5f6368',
  },
};

export const PIN_LEGEND: PinTheme[] = [
  PIN_THEMES.free,
  PIN_THEMES.paid,
  PIN_THEMES.cafe,
  PIN_THEMES.park,
  PIN_THEMES.public,
];

export function resolvePinGenre(spot: Spot, today: string): PinGenre {
  if (spot.category === 'cafe') return 'cafe';
  if (isFresh(spot, today)) {
    if (spot.cost === 'free') return 'free';
    if (spot.cost === 'paid') return 'paid';
  }
  return spot.category;
}
