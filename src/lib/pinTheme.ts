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

export function resolvePinGenre(spot: Spot, today: string): PinGenre {
  return isFresh(spot, today) ? spot.category : 'stale';
}

export type PinLabelSide = 'right' | 'left' | 'hidden';

/**
 * ピンの名前の出し方（地図のボタンで順に切り替える。2026-12-06 オーナー決定）。
 * - auto：かぶらない名前だけ（左右とも別のピンに重なる名前は隠す）。最初はこれ
 * - all：すべて表示（重なっても出す。名前は押せないのでピンは押せる）
 * - none：名前なし（選択中のピンの名前だけ出す）
 */
export type PinNameMode = 'auto' | 'all' | 'none';

export const PIN_NAME_MODES: readonly PinNameMode[] = ['auto', 'all', 'none'];

export function nextPinNameMode(mode: PinNameMode): PinNameMode {
  const index = PIN_NAME_MODES.indexOf(mode);
  return PIN_NAME_MODES[(index + 1) % PIN_NAME_MODES.length] ?? 'auto';
}

/**
 * ボタンに見せる短い文（short）と、読み上げる名前（label）。
 * label は今の状態と押すとどうなるかを言い、見せる文をそのまま含める（見た目と読み上げを一致させる）。
 */
export const PIN_NAME_MODE_TEXT: Record<
  PinNameMode,
  { short: string; label: string }
> = {
  auto: {
    short: '名前：自動',
    label: 'ピンの名前：自動（かぶらない名前だけ）。押すと すべて表示',
  },
  all: {
    short: '名前：すべて',
    label: 'ピンの名前：すべて表示。押すと 名前なし',
  },
  none: {
    short: '名前：なし',
    label: 'ピンの名前：なし（選択中のピンだけ）。押すと 自動',
  },
};

export interface PinLabelPositionInput {
  id: string;
  x: number;
  y: number;
  labelWidth: number;
}

/** ピンのアイコンの横半分の幅（CSS の .pin の幅 34px の半分） */
const PIN_HALF_WIDTH = 17;
/** アイコンの縦の範囲（中心から上へ 24px・下へ 16px。.pinIcon を上へずらし、選択時は拡大するため上を広めに取る） */
const PIN_ICON_TOP = 24;
const PIN_ICON_BOTTOM = 16;
/** ピンの中心から名前の端までの距離（CSS の left: calc(100% + 5px) と同じ） */
const LABEL_OFFSET = PIN_HALF_WIDTH + 5;
/** 名前の縦の中心（CSS の translateY(calc(-50% - 3px)) と同じ）と、名前の高さの半分 */
const LABEL_CENTER_SHIFT = -3;
const LABEL_HALF_HEIGHT = 9;
const EDGE_MARGIN = 12;

/**
 * 名前を重ねてはいけない、名前を持たない目印（利用者の投稿のピンなど）。
 * x・y は中心、halfWidth・halfHeight は押せる枠の半分の大きさ。
 */
export interface PinLabelObstacle {
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
}

export interface PinLabelSideOptions {
  /** 選択中のピンか（左右とも重なっても隠さない） */
  isActive?: boolean;
  /** 名前の出し方（'all' では隠さない） */
  mode?: PinNameMode;
  /** スポットのピンのほかに、名前を重ねない目印 */
  obstacles?: readonly PinLabelObstacle[];
}

function labelCoversSomething(
  pin: PinLabelPositionInput,
  allPins: readonly PinLabelPositionInput[],
  obstacles: readonly PinLabelObstacle[],
  left: number,
  right: number,
): boolean {
  const top = pin.y + LABEL_CENTER_SHIFT - LABEL_HALF_HEIGHT;
  const bottom = pin.y + LABEL_CENTER_SHIFT + LABEL_HALF_HEIGHT;
  const overlaps = (
    boxLeft: number,
    boxRight: number,
    boxTop: number,
    boxBottom: number,
  ) => left < boxRight && right > boxLeft && top < boxBottom && bottom > boxTop;
  return (
    allPins.some(
      (other) =>
        other.id !== pin.id &&
        overlaps(
          other.x - PIN_HALF_WIDTH,
          other.x + PIN_HALF_WIDTH,
          other.y - PIN_ICON_TOP,
          other.y + PIN_ICON_BOTTOM,
        ),
    ) ||
    obstacles.some((o) =>
      overlaps(
        o.x - o.halfWidth,
        o.x + o.halfWidth,
        o.y - o.halfHeight,
        o.y + o.halfHeight,
      ),
    )
  );
}

/**
 * ピンの名前を右・左のどちらに出すか、または隠すかを決める。
 * 名前を別のピンのアイコンや、利用者の投稿のピンなどの目印（options.obstacles）に重ねない
 * （名前は押せないが、重なるとピンが見えにくくなるため）。以下の「別のピン」は目印も含む。
 *
 * 1. 右が画面に収まり、別のピンに重ならない → 右
 * 2. 左が画面に収まり、別のピンに重ならない → 左
 * 3. 右が別のピンに重ならない（今までどおり画面端で切れてもよい） → 右
 * 4. 左右とも別のピンに重なる：選択中のピンと、名前の表示が「すべて表示」（mode が 'all'）のときは
 *    右（収まらなければ左、どちらも収まらなければ右）、それ以外は隠す（hover・フォーカス・選択のときだけ表示する）
 *
 * 「名前なし」（'none'）でも左右の決め方は 'auto' と同じ（選択中以外の名前は CSS で隠す）。
 * 名前どうしの重なりは扱わない。viewportWidth が 0 以下（幅が測れない）のときは右にする。
 */
export function choosePinLabelSide(
  pin: PinLabelPositionInput,
  allPins: readonly PinLabelPositionInput[],
  viewportWidth: number,
  { isActive = false, mode = 'auto', obstacles = [] }: PinLabelSideOptions = {},
): PinLabelSide {
  if (viewportWidth <= 0) return 'right';

  const rightStart = pin.x + LABEL_OFFSET;
  const rightEnd = rightStart + pin.labelWidth;
  const leftEnd = pin.x - LABEL_OFFSET;
  const leftStart = leftEnd - pin.labelWidth;

  const fitsRight = rightEnd <= viewportWidth - EDGE_MARGIN;
  const fitsLeft = leftStart >= EDGE_MARGIN;
  const rightCovers = labelCoversSomething(
    pin,
    allPins,
    obstacles,
    rightStart,
    rightEnd,
  );
  const leftCovers = labelCoversSomething(
    pin,
    allPins,
    obstacles,
    leftStart,
    leftEnd,
  );

  if (fitsRight && !rightCovers) return 'right';
  if (fitsLeft && !leftCovers) return 'left';
  if (!rightCovers) return 'right';
  if (isActive || mode === 'all') {
    if (fitsRight) return 'right';
    if (fitsLeft) return 'left';
    return 'right';
  }
  return 'hidden';
}
