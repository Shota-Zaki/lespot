import type { Coordinates } from './validation';

/**
 * 起点を中心にしたまま、近いピンが画面に入るズームを決める（2026-12-11 決定、design.md の Initial viewport）。
 * 起点（栄・地域・現在地）は画面の中心から動かさず、近い順の先頭 FIT_COUNT 件のピンの見た目が
 * 画面の部品（検索欄・右上の列・ズームのつまみ・下のボタン）を避けた範囲に全部入る、いちばん大きいズーム。
 * 上限 FIT_MAX_ZOOM（今までの初期表示）、下限 FIT_MIN_ZOOM。
 * 位置は計算に使うだけで、どこにも書かない。
 */
export const FIT_COUNT = 5;
export const FIT_MAX_ZOOM = 16;
export const FIT_MIN_ZOOM = 13;

/** MapLibre のズーム0の世界の大きさ（px。512px タイル） */
const WORLD_SIZE = 512;

/** 画面の端から、地図の上の部品を避ける幅（px） */
export interface FitPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * ピン（しずく形の svg、34×40px）の見た目の、地点から見た上下左右の広がり（px）。
 * svg の箱は地点の真上に中心があり、4px 上にずらしてある（MapView.module.css の .pinIcon）。
 */
export const PIN_EXTENT = { left: 17, right: 17, top: 24, bottom: 16 };

/**
 * 常に出ている部品を避ける余白。幅 799px 以下（スマホ）と 800px 以上（PC）で分ける
 * （App.module.css・WhooBottomDock.module.css・SlideZoomControl.module.css の位置に8px ほど足した値。
 * それらの位置を変えたら、ここも合わせる）。
 * - 上：検索欄の下端（スマホはワンタップの列の下端）
 * - 右：右上の列とズームのつまみ
 * - 下：下のボタン（投稿・保存済み・現在地）と帰属表示
 */
export function fitPaddingFor(viewportWidth: number): FitPadding {
  return viewportWidth < 800
    ? { top: 118, right: 66, bottom: 88, left: 12 }
    : { top: 78, right: 72, bottom: 88, left: 16 };
}

/** 開いているパネル（一覧）の大きさと位置（px。transform の影響を受けない offset* の値） */
export interface PanelBox {
  left: number;
  width: number;
  height: number;
}

/** 一覧の測れないときの大きさ（App.module.css の .resultsPanel：スマホ幅は peek の高さの上限 206px、PC は左 16px・幅 412px） */
export const RESULTS_PANEL_FALLBACK: PanelBox = {
  left: 16,
  width: 412,
  height: 206,
};

/**
 * 開いているパネルの分を余白に足す。スマホ幅（799px 以下）は下から出るシートなので下に高さ＋8px、
 * PC は左のパネルなので左にパネルの右端＋16px
 */
export function addPanelRoom(
  padding: FitPadding,
  viewportWidth: number,
  panel: PanelBox,
): FitPadding {
  return viewportWidth < 800
    ? { ...padding, bottom: Math.max(padding.bottom, panel.height + 8) }
    : {
        ...padding,
        left: Math.max(padding.left, panel.left + panel.width + 16),
      };
}

/** 経度・緯度を、ズーム0の Web メルカトルの座標（0〜1）にする */
function project({ lat, lon }: Coordinates): { x: number; y: number } {
  const x = (lon + 180) / 360;
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const sin = Math.sin((clamped * Math.PI) / 180);
  const y = 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
  return { x, y };
}

/**
 * 起点を画面の中心にしたとき、points（近い順）の先頭 FIT_COUNT 件のピンが余白の内側に入るズーム。
 * - 対象が0件、画面の大きさが分からない（0）、余白を除くとピンが入らないほど狭い画面では FIT_MAX_ZOOM（今までどおり）
 * - 上限 FIT_MAX_ZOOM、下限 FIT_MIN_ZOOM（下限でも入らない点は、入らないまま）
 */
export function fitZoomAround(
  origin: Coordinates,
  points: readonly Coordinates[],
  size: { width: number; height: number },
  padding: FitPadding,
): number {
  const targets = points.slice(0, FIT_COUNT);
  const { width, height } = size;
  if (targets.length === 0 || !(width > 0) || !(height > 0))
    return FIT_MAX_ZOOM;
  // 中心から、余白の内側の端までの距離（px）
  const room = {
    left: width / 2 - padding.left,
    right: width / 2 - padding.right,
    top: height / 2 - padding.top,
    bottom: height / 2 - padding.bottom,
  };
  // 中心に置いたピンすら入らないほど狭い（横長のスマホなど）ときは合わせない
  if (
    room.left < PIN_EXTENT.left ||
    room.right < PIN_EXTENT.right ||
    room.top < PIN_EXTENT.top ||
    room.bottom < PIN_EXTENT.bottom
  )
    return FIT_MAX_ZOOM;

  const center = project(origin);
  // ズーム z の世界の大きさ s = 512 × 2^z。各点で「点の位置 × s ＋ ピンの広がり ≦ 余白の内側」になる s の上限
  let maxScale = Infinity;
  for (const point of targets) {
    const p = project(point);
    const dx = p.x - center.x;
    const dy = p.y - center.y;
    if (dx > 0)
      maxScale = Math.min(maxScale, (room.right - PIN_EXTENT.right) / dx);
    if (dx < 0)
      maxScale = Math.min(maxScale, (room.left - PIN_EXTENT.left) / -dx);
    // 画面の y は下向き。点が南（dy > 0）ならピンの下側、北ならピンの上側が端に当たる
    if (dy > 0)
      maxScale = Math.min(maxScale, (room.bottom - PIN_EXTENT.bottom) / dy);
    if (dy < 0)
      maxScale = Math.min(maxScale, (room.top - PIN_EXTENT.top) / -dy);
  }
  if (!Number.isFinite(maxScale)) return FIT_MAX_ZOOM;
  const zoom = Math.log2(Math.max(maxScale, Number.MIN_VALUE) / WORLD_SIZE);
  // 小数の丸めで端からはみ出さないよう、0.01 単位で切り下げる
  const floored = Math.floor(zoom * 100) / 100;
  return Math.min(FIT_MAX_ZOOM, Math.max(FIT_MIN_ZOOM, floored));
}
