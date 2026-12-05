import { isFresh, type Spot, type SpotCategory } from './validation';

export type PinGenre = SpotCategory | 'stale';

export interface PinTheme {
  id: PinGenre;
  label: string;
  description: string;
  color: string;
}

/**
 * ピンはカテゴリで色分けする（要件書v3 3章）。
 * 確認期限切れのスポットはカテゴリに関係なく「要確認」の灰色にする。
 */
export const PIN_THEMES: Record<PinGenre, PinTheme> = {
  rest: {
    id: 'rest',
    label: 'ベンチ・休憩スペース',
    description: '座って休める場所',
    color: '#08796f',
  },
  smoking: {
    id: 'smoking',
    label: '喫煙所',
    description: '喫煙所',
    color: '#6d4c41',
  },
  toilet: {
    id: 'toilet',
    label: 'トイレ',
    description: 'トイレ',
    color: '#1a73e8',
  },
  charging: {
    id: 'charging',
    label: '充電スポット',
    description: 'スマートフォンなどを充電できる場所',
    color: '#8e24aa',
  },
  cafe: {
    id: 'cafe',
    label: 'カフェ',
    description: 'カフェ・飲食を伴う休憩場所',
    color: '#b45309',
  },
  stale: {
    id: 'stale',
    label: '要確認',
    description: '確認期限が切れているスポット',
    color: '#5f6368',
  },
};

export const PIN_LEGEND: PinTheme[] = [
  PIN_THEMES.rest,
  PIN_THEMES.smoking,
  PIN_THEMES.toilet,
  PIN_THEMES.charging,
  PIN_THEMES.cafe,
  PIN_THEMES.stale,
];

export function resolvePinGenre(spot: Spot, today: string): PinGenre {
  return isFresh(spot, today) ? spot.category : 'stale';
}

export type PinLabelSide = 'right' | 'left';

export interface PinLabelPositionInput {
  id: string;
  x: number;
  y: number;
  labelWidth: number;
}

/**
 * 原則としてピンの右横にスポット名を表示し、
 * 画面右端でスペースが足りない場合や右すぐ近くに別ピンがある場合は左横に切り替える。
 */
export function choosePinLabelSide(
  pin: PinLabelPositionInput,
  allPins: readonly PinLabelPositionInput[],
  viewportWidth: number,
): PinLabelSide {
  const PIN_HALF_WIDTH = 17;
  const LABEL_GAP = 6;
  const EDGE_MARGIN = 12;
  const requiredRightSpace = PIN_HALF_WIDTH + LABEL_GAP + pin.labelWidth;
  const requiredLeftSpace = PIN_HALF_WIDTH + LABEL_GAP + pin.labelWidth;

  const canFitLeft = pin.x - requiredLeftSpace >= EDGE_MARGIN;
  const fitsRightEdge =
    viewportWidth <= 0 ||
    pin.x + requiredRightSpace <= viewportWidth - EDGE_MARGIN;

  if (!fitsRightEdge && canFitLeft) {
    return 'left';
  }

  const VerticalCollisionThreshold = 26;
  const blockedOnRight = allPins.some(
    (other) =>
      other.id !== pin.id &&
      Math.abs(other.y - pin.y) < VerticalCollisionThreshold &&
      other.x > pin.x &&
      other.x - pin.x < requiredRightSpace + PIN_HALF_WIDTH,
  );

  if (!blockedOnRight) {
    return 'right';
  }

  const blockedOnLeft = allPins.some(
    (other) =>
      other.id !== pin.id &&
      Math.abs(other.y - pin.y) < VerticalCollisionThreshold &&
      other.x < pin.x &&
      pin.x - other.x < requiredLeftSpace + PIN_HALF_WIDTH,
  );

  if (!blockedOnLeft && canFitLeft) {
    return 'left';
  }

  return 'right';
}
