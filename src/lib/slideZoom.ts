export const MIN_ZOOM = 3;
export const MAX_ZOOM = 19;

/**
 * 地図のズーム値を許可範囲内にクランプする。
 */
export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 14;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/**
 * 真ん中（基準点）からの縦方向移動量（px）をズーム変化量へ変換する。
 * 上へスライド（deltaY < 0）で拡大（正の変化）、下へスライド（deltaY > 0）で縮小（負の変化）。
 */
export function computeSlideZoomDelta(
  deltaY: number,
  options?: {
    deadzonePx?: number;
    pxPerZoomLevel?: number;
  },
): number {
  const deadzone = options?.deadzonePx ?? 4;
  const pxPerZoom = options?.pxPerZoomLevel ?? 36;
  if (!Number.isFinite(deltaY) || Math.abs(deltaY) <= deadzone) {
    return 0;
  }
  const effective = deltaY < 0 ? deltaY + deadzone : deltaY - deadzone;
  return -effective / pxPerZoom;
}

/**
 * 基準ズームと縦移動量から新しいズーム値を計算する。
 */
export function computeNextZoom(
  startZoom: number,
  deltaY: number,
  options?: {
    deadzonePx?: number;
    pxPerZoomLevel?: number;
  },
): number {
  const delta = computeSlideZoomDelta(deltaY, options);
  return clampZoom(startZoom + delta);
}

/**
 * スライドつまみの見た目のオフセット（px）をトラック半分以内に収める。
 * 上方向は負、下方向は正。離すと 0（真ん中）に戻る設計。
 */
export function computeThumbOffset(
  deltaY: number,
  maxTravelPx: number,
): number {
  if (!Number.isFinite(deltaY) || maxTravelPx <= 0) return 0;
  return Math.max(-maxTravelPx, Math.min(maxTravelPx, deltaY));
}

/**
 * 現在のドラッグ位置から継続ズーム速度（zoom levels / sec）を計算する。
 * 真ん中から上（offset < 0）でプラス（拡大）、下（offset > 0）でマイナス（縮小）。
 */
export function computeContinuousZoomRate(
  offsetPx: number,
  maxTravelPx: number,
  maxZoomPerSec = 3.2,
): number {
  if (!Number.isFinite(offsetPx) || maxTravelPx <= 0) return 0;
  const normalized = Math.max(-1, Math.min(1, -offsetPx / maxTravelPx));
  if (Math.abs(normalized) < 0.08) return 0;
  // 非線形カーブで微調整しやすく、端まで引くと素早く拡大縮小できる
  const sign = Math.sign(normalized);
  const magnitude = Math.abs(normalized);
  return sign * Math.pow(magnitude, 1.35) * maxZoomPerSec;
}

/**
 * マップ上のダブルタップ＆ホールド縦スライドの開始条件を判定する。
 */
export function isDoubleTapWindow(
  previousTapTimeMs: number,
  currentTimeMs: number,
  previousPoint: { x: number; y: number },
  currentPoint: { x: number; y: number },
  maxIntervalMs = 360,
  maxDistancePx = 42,
): boolean {
  const dt = currentTimeMs - previousTapTimeMs;
  if (dt < 0 || dt > maxIntervalMs) return false;
  const dx = currentPoint.x - previousPoint.x;
  const dy = currentPoint.y - previousPoint.y;
  return Math.hypot(dx, dy) <= maxDistancePx;
}
