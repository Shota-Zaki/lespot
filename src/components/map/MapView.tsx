import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AttributionControl,
  Map as MapLibreMap,
  Marker,
  setWorkerUrl,
  type MapOptions,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Coordinates } from '../../lib/validation';
import type { SearchResult } from '../../lib/search';
import type { MapViewport } from '../../lib/mapViewport';
import type { PublicSubmission } from '../../lib/submissionRules';
import type { LocatedPoint } from '../../hooks/useGeolocation';
import {
  PIN_GLYPH_TRANSFORM,
  PIN_INNER_CIRCLE,
  PIN_OUTER_PATH,
  PIN_THEMES,
  resolvePinGenre,
  type PinGenre,
} from '../../lib/pinTheme';
import { ATTRIBUTION, MAP_STYLE_PATH } from '../../lib/roadMapStyle';
import {
  FIT_MAX_ZOOM,
  RESULTS_PANEL_FALLBACK,
  addPanelRoom,
  fitPaddingFor,
  fitZoomAround,
  type PanelBox,
} from '../../lib/initialView';
import {
  clampZoom,
  computeNextZoom,
  isDoubleTapWindow,
} from '../../lib/slideZoom';
import { SlideZoomControl } from './SlideZoomControl';
import styles from './MapView.module.css';
import shape from './PinShape.module.css';

setWorkerUrl(workerUrl);

const SVG_NS = 'http://www.w3.org/2000/svg';
const NO_SUBMISSIONS: PublicSubmission[] = [];

/**
 * 地図の状態。
 * - ok：表示できている（または読み込み中）
 * - unavailable：地図を作れない（WebGL が使えない等）。再試行しても直らないのでボタンを出さない
 * - tilesFailed：スタイルやタイルを取得できない。「地図を再読み込み」で取り直せる
 */
type MapStatus = 'ok' | 'unavailable' | 'tilesFailed';

/** 自前のスタイル（public/map-style.json）。同じオリジンから取る（CSP の connect-src 'self'） */
function mapStyleUrl(): string {
  return new URL(MAP_STYLE_PATH, window.location.href).href;
}

/** 計測用の目印（Performance API）。使えない環境では何もしない */
function markPerformance(name: string): void {
  if (
    typeof performance !== 'undefined' &&
    typeof performance.mark === 'function'
  )
    performance.mark(name);
}

/** 種類のピン：白いしずく形（暗い縁取り）、種類の色の内側の丸、白い記号（地図にスポット名は出さない） */
function createTeardropPinIcon(genre: PinGenre): HTMLSpanElement {
  const iconWrap = document.createElement('span');
  iconWrap.className = styles.pinIcon!;
  iconWrap.setAttribute('aria-hidden', 'true');

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 36 42');
  svg.setAttribute('width', '34');
  svg.setAttribute('height', '40');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add(styles.pinSvg!);

  // 白いぷっくりした外枠ティアドロップ（下端は丸みのある先端）
  const outerPath = document.createElementNS(SVG_NS, 'path');
  outerPath.setAttribute('d', PIN_OUTER_PATH);
  outerPath.classList.add(shape.outer!);

  // 種類の色の内側サークル（色は data-pin-genre から CSS が決める）
  const innerRing = document.createElementNS(SVG_NS, 'circle');
  innerRing.setAttribute('cx', String(PIN_INNER_CIRCLE.cx));
  innerRing.setAttribute('cy', String(PIN_INNER_CIRCLE.cy));
  innerRing.setAttribute('r', String(PIN_INNER_CIRCLE.r));
  innerRing.classList.add(shape.inner!);

  // 種類の白い記号
  const glyph = document.createElementNS(SVG_NS, 'g');
  glyph.setAttribute('transform', PIN_GLYPH_TRANSFORM);
  const { fill, stroke } = PIN_THEMES[genre].glyph;
  if (fill) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', fill);
    path.classList.add(shape.glyphFill!);
    glyph.appendChild(path);
  }
  if (stroke) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', stroke);
    path.classList.add(shape.glyphStroke!);
    glyph.appendChild(path);
  }

  svg.append(outerPath, innerRing, glyph);
  iconWrap.appendChild(svg);
  return iconWrap;
}

function accuracyMetersToDiameterPx(
  accuracyMeters: number,
  lat: number,
  zoom: number,
): number {
  const safeAccuracy =
    Number.isFinite(accuracyMeters) && accuracyMeters > 0 ? accuracyMeters : 30;
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const metersPerPixel = (156543.03392 * cosLat) / Math.pow(2, zoom);
  const radiusPx = safeAccuracy / Math.max(0.05, metersPerPixel);
  const clampedRadius = Math.max(16, Math.min(220, radiusPx));
  return Math.round(clampedRadius * 2);
}

/**
 * 開いている一覧（App の #results）の大きさ。開いた直後の動き（transform）に左右されないよう offset* で測る。
 * 測れなければ CSS と同じ定数
 */
function measureResultsPanel(): PanelBox {
  const panel = document.getElementById('results');
  if (!panel || panel.offsetWidth === 0 || panel.offsetHeight === 0)
    return RESULTS_PANEL_FALLBACK;
  return {
    left: panel.offsetLeft,
    width: panel.offsetWidth,
    height: panel.offsetHeight,
  };
}

/**
 * 起点を中心にしたまま、近い順の結果のピンが部品を避けて画面に入るズーム（src/lib/initialView.ts）。
 * avoidPanel のときは、開いている一覧の分も避ける
 */
function fitZoomFor(
  m: MapLibreMap,
  origin: Coordinates,
  results: SearchResult[],
  avoidPanel = false,
): number {
  const host = typeof m.getContainer === 'function' ? m.getContainer() : null;
  const size = {
    width: host?.clientWidth ?? 0,
    height: host?.clientHeight ?? 0,
  };
  const base = fitPaddingFor(window.innerWidth);
  return fitZoomAround(
    origin,
    results.map(({ spot }) => spot),
    size,
    avoidPanel
      ? addPanelRoom(base, window.innerWidth, measureResultsPanel())
      : base,
  );
}

export default function MapView({
  results,
  origin,
  userLocation = null,
  selected,
  onSelect,
  onViewportChange,
  cameraKey = 0,
  cameraFit = true,
  fitAvoidPanel = false,
  fitReady = false,
  submissions = NO_SUBMISSIONS,
  selectedSubmission = null,
  onSelectSubmission,
  onCenterChange,
  preview = null,
}: {
  results: SearchResult[];
  origin: Coordinates;
  userLocation?: LocatedPoint | null;
  selected: string | null;
  onSelect: (id: string) => void;
  onViewportChange?: (viewport: MapViewport) => void;
  cameraKey?: number;
  /**
   * cameraKey で動かすとき、起点を中心に近いピンが入るズームにする（現在地・地域）。
   * false はスポットへの移動（共有URL・検索候補・保存済み）で、ズーム16のまま
   */
  cameraFit?: boolean;
  /** cameraFit で動かすとき、一覧が開いている（地域を選んだ・一覧を開いたまま現在地へ）。一覧の分も避ける */
  fitAvoidPanel?: boolean;
  /**
   * スポットの読み込みと共有URLの処理が終わった。true になったとき1回だけ、
   * 起点を中心に近いピンが入るズームへアニメーションなしで合わせる（利用者が先に地図を動かしていたらしない）
   */
  fitReady?: boolean;
  /** 公開済みの利用者の投稿。運営者のスポットとは別の見た目のピンで出す */
  submissions?: PublicSubmission[];
  selectedSubmission?: string | null;
  onSelectSubmission?: (id: string) => void;
  /** 地図の中心が変わるたびに呼ぶ（投稿の場所に使う。現在地ではない） */
  onCenterChange?: (center: Coordinates) => void;
  /** 確認待ちの投稿の場所。変わったら地図をそこへ動かし、目印を出す */
  preview?: Coordinates | null;
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const initialOrigin = useRef(origin);
  const map = useRef<MapLibreMap | null>(null);
  const markers = useRef(new Map<string, Marker>());
  const userMarker = useRef<Marker | null>(null);
  const userLocationRef = useRef<LocatedPoint | null>(userLocation);
  const onSelectRef = useRef(onSelect);
  const onViewportRef = useRef(onViewportChange);
  const submissionMarkers = useRef(new Map<string, Marker>());
  const previewMarker = useRef<Marker | null>(null);
  const onSelectSubmissionRef = useRef(onSelectSubmission);
  const onCenterRef = useRef(onCenterChange);
  const oldCameraKey = useRef(cameraKey);
  /** 起動時の合わせ込みを済ませた（またはしないと決めた）か。地図を作り直したら戻す */
  const initialFitDone = useRef(false);
  /**
   * 起動時の合わせ込みをしない：スポット・確認待ちの投稿の場所へ動かした。
   * 地図を作る前にスポットへ動かす指示が出ていたときも
   */
  const initialFitBlocked = useRef(cameraKey > 0 && !cameraFit);
  /** 利用者が地図を動かした（ドラッグ・ホイール・ズームのつまみ・キーボード）。起動時の合わせ込みをしない */
  const userMoved = useRef(false);
  const [mapStatus, setMapStatus] = useState<MapStatus>('ok');
  /** 「地図を再読み込み」を押した後、次に地図が落ち着く（idle）までにエラーが出たか */
  const retry = useRef({ pending: false, failed: false });
  const reloadButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    onSelectRef.current = onSelect;
    onViewportRef.current = onViewportChange;
    onSelectSubmissionRef.current = onSelectSubmission;
    onCenterRef.current = onCenterChange;
  }, [onSelect, onViewportChange, onSelectSubmission, onCenterChange]);

  const updateAccuracyCircleSize = useCallback(() => {
    const m = map.current;
    const loc = userLocationRef.current;
    const el = userMarker.current?.getElement();
    if (!m || !loc || !el) return;
    const zoom = typeof m.getZoom === 'function' ? m.getZoom() : 16;
    const diameterPx = accuracyMetersToDiameterPx(
      loc.accuracy ?? 30,
      loc.lat,
      zoom,
    );
    el.style.setProperty('--accuracy-size', `${diameterPx}px`);
    el.dataset.accuracyMeters = String(Math.round(loc.accuracy ?? 30));
  }, []);

  const emitViewport = useCallback(() => {
    const m = map.current;
    if (!m) return;
    const center = m.getCenter();
    const bounds = m.getBounds();
    onViewportRef.current?.({
      center: { lat: center.lat, lon: center.lng },
      north: bounds.getNorth(),
      south: bounds.getSouth(),
      east: bounds.getEast(),
      west: bounds.getWest(),
    });
  }, []);

  const syncZoomAttr = useCallback(() => {
    const m = map.current;
    if (!m || !wrapperRef.current || typeof m.getZoom !== 'function') return;
    wrapperRef.current.dataset.zoom = String(
      Math.round(m.getZoom() * 100) / 100,
    );
    updateAccuracyCircleSize();
  }, [updateAccuracyCircleSize]);

  useEffect(() => {
    if (!container.current) return;
    const host = container.current;
    const markerStore = markers.current;
    const submissionStore = submissionMarkers.current;
    let m: MapLibreMap;
    try {
      const options: MapOptions = {
        container: host,
        style: mapStyleUrl(),
        center: [initialOrigin.current.lon, initialOrigin.current.lat],
        zoom: 16,
        attributionControl: false,
        doubleClickZoom: false,
        dragRotate: false,
        touchPitch: false,
        pitchWithRotate: false,
      };
      m = new MapLibreMap(options);
      if (
        typeof m.addControl === 'function' &&
        typeof AttributionControl === 'function'
      ) {
        // スタイルを読めなくても帰属表示が残るよう、customAttribution にも同じ文を入れる。
        // スタイルの source の attribution と同じ文なので、MapLibre が重複を1つにまとめる
        m.addControl(
          new AttributionControl({
            compact: true,
            customAttribution: ATTRIBUTION,
          }),
          'bottom-left',
        );
        const attrib = host.querySelector('.maplibregl-ctrl-attrib');
        if (attrib && window.innerWidth < 800) {
          attrib.classList.remove('maplibregl-compact-show');
          attrib.removeAttribute('open');
        }
      }
    } catch {
      queueMicrotask(() => setMapStatus('unavailable'));
      return;
    }
    map.current = m;
    syncZoomAttr();

    let userMovePending = false;
    const markUserMove = (e?: { originalEvent?: unknown }) => {
      if (e && 'originalEvent' in e && !e.originalEvent) return;
      userMovePending = true;
      // 起動時の合わせ込みを止めるのは、利用者の操作（ドラッグ・ホイール・キーボード・タッチ）だけ
      if (e?.originalEvent) userMoved.current = true;
    };
    const reportCenter = () => {
      const center = m.getCenter();
      onCenterRef.current?.({ lat: center.lat, lon: center.lng });
    };
    reportCenter();
    const moved = () => {
      syncZoomAttr();
      reportCenter();
      if (!userMovePending) return;
      userMovePending = false;
      emitViewport();
    };
    // スタイルやタイルを取れないと error が来る（load の前でも後でも）。
    // 警告は「地図を再読み込み」で取り直して、エラーなく落ち着いた（idle）ときだけ消す
    const mapError = () => {
      if (retry.current.pending) retry.current.failed = true;
      setMapStatus('tilesFailed');
    };
    const mapIdle = () => {
      if (!retry.current.pending) return;
      const failed = retry.current.failed;
      retry.current = { pending: false, failed: false };
      if (failed) return;
      // ボタンが消えてフォーカスが失われないよう、地図へ移す。
      // MapLibre がキーボード操作用にフォーカス可能にした canvas を優先し、なければ地図の要素
      if (
        reloadButton.current &&
        document.activeElement === reloadButton.current
      ) {
        const canvas = typeof m.getCanvas === 'function' ? m.getCanvas() : null;
        if (canvas && canvas.tabIndex >= 0) canvas.focus();
        else {
          host.tabIndex = -1;
          host.focus();
        }
      }
      setMapStatus('ok');
    };
    const mapLoaded = () => {
      syncZoomAttr();
      // 初回表示の計測（I-19、scripts/measure-map.ts）と E2E の待ち合わせに使う
      if (wrapperRef.current) wrapperRef.current.dataset.mapState = 'loaded';
      markPerformance('lespot:map-load');
    };
    let firstIdleSeen = false;
    const firstIdle = () => {
      if (firstIdleSeen) return;
      firstIdleSeen = true;
      markPerformance('lespot:map-idle');
    };
    m.on('dragstart', markUserMove);
    m.on('zoomstart', markUserMove);
    m.on('zoom', syncZoomAttr);
    m.on('moveend', moved);
    m.on('error', mapError);
    m.on('idle', mapIdle);
    m.on('load', mapLoaded);
    m.on('idle', firstIdle);

    // whoo風のダブルタップ＆ホールド上下スライド拡大縮小（上＝拡大、下＝縮小）
    let lastTapTime = 0;
    let lastTapPoint = { x: 0, y: 0 };
    let firstDownPoint: { x: number; y: number } | null = null;
    let activePointerId: number | null = null;
    let slideZooming = false;
    let slideStartY = 0;
    let slideStartZoom = 16;
    let slideMoved = false;

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('button')) return;

      const now = performance.now();
      const point = { x: event.clientX, y: event.clientY };

      if (isDoubleTapWindow(lastTapTime, now, lastTapPoint, point)) {
        slideZooming = true;
        slideMoved = false;
        activePointerId = event.pointerId;
        slideStartY = event.clientY;
        slideStartZoom = typeof m.getZoom === 'function' ? m.getZoom() : 16;
        m.dragPan?.disable?.();
        lastTapTime = 0;
      } else {
        firstDownPoint = point;
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (!slideZooming || event.pointerId !== activePointerId) return;
      const deltaY = event.clientY - slideStartY;
      if (Math.abs(deltaY) > 4) {
        slideMoved = true;
        userMovePending = true;
        userMoved.current = true;
      }
      if (slideMoved && typeof m.setZoom === 'function') {
        const nextZoom = computeNextZoom(slideStartZoom, deltaY, {
          deadzonePx: 4,
          pxPerZoomLevel: 38,
        });
        m.setZoom(nextZoom);
        syncZoomAttr();
      }
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (slideZooming && event.pointerId === activePointerId) {
        slideZooming = false;
        activePointerId = null;
        m.dragPan?.enable?.();
        if (slideMoved) {
          emitViewport();
        } else {
          userMovePending = true;
          userMoved.current = true;
          m.zoomIn?.();
        }
        return;
      }
      if (firstDownPoint) {
        const dist = Math.hypot(
          event.clientX - firstDownPoint.x,
          event.clientY - firstDownPoint.y,
        );
        if (dist <= 16) {
          lastTapTime = performance.now();
          lastTapPoint = { x: event.clientX, y: event.clientY };
        }
        firstDownPoint = null;
      }
    };

    const handlePointerCancel = () => {
      if (slideZooming) {
        slideZooming = false;
        activePointerId = null;
        m.dragPan?.enable?.();
      }
      firstDownPoint = null;
    };

    host.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);

    return () => {
      host.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      m.off('dragstart', markUserMove);
      m.off('zoomstart', markUserMove);
      m.off('zoom', syncZoomAttr);
      m.off('moveend', moved);
      m.off('error', mapError);
      m.off('idle', mapIdle);
      m.off('load', mapLoaded);
      m.off('idle', firstIdle);
      markerStore.forEach((marker) => marker.remove());
      markerStore.clear();
      submissionStore.forEach((marker) => marker.remove());
      submissionStore.clear();
      previewMarker.current?.remove();
      previewMarker.current = null;
      userMarker.current?.remove();
      userMarker.current = null;
      m.remove();
      map.current = null;
      // 地図を作り直したら（開発時の StrictMode など）、新しい地図で起動時の合わせ込みをやり直す
      initialFitDone.current = false;
      userMoved.current = false;
    };
  }, [emitViewport, syncZoomAttr]);

  // 初回取得時・現在地へ戻るボタン押下時・地域切替時・スポットを開いたときだけカメラを移動（watchPosition更新では勝手に移動しない）。
  // 現在地・地域は起点を中心に近いピンが入るズーム、スポットはズーム16
  useEffect(() => {
    const m = map.current;
    if (!m || oldCameraKey.current === cameraKey) return;
    oldCameraKey.current = cameraKey;
    // スポットへ動かしたら、起動時の合わせ込みはしない（そのスポットを見せたまま）
    if (!cameraFit) initialFitBlocked.current = true;
    const zoom = cameraFit
      ? fitZoomFor(m, origin, results, fitAvoidPanel)
      : FIT_MAX_ZOOM;
    // 合わせ込み（現在地・地域）は利用者の移動として数えない（「このエリアを検索」を出さない）。
    // スポットへの移動は今までどおり
    const eventData = cameraFit ? { originalEvent: undefined } : undefined;
    if (typeof m.flyTo === 'function') {
      m.flyTo(
        {
          center: [origin.lon, origin.lat],
          zoom,
          maxDuration: 900,
          essential: true,
        },
        eventData,
      );
    } else {
      m.jumpTo({ center: [origin.lon, origin.lat], zoom }, eventData);
    }
    syncZoomAttr();
    // results は移動の時点の値だけ使う（結果が変わるたびにカメラを動かさない）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraKey, origin, syncZoomAttr]);

  // 起動時の合わせ込み：スポットを読み終えたときに1回だけ、アニメーションなしで、起点を中心に近いピンが入るズームへ。
  // 利用者が先に地図を動かしていたら、そのカメラを保つ。絞り込みの変更・読み直しでは動かさない。
  // 一覧が開いていれば（読み込み中に開いた、共有URLのスポットが絞り込みに合わず一覧を出した）、その分も避ける
  useEffect(() => {
    const m = map.current;
    if (!m || !fitReady || initialFitDone.current) return;
    initialFitDone.current = true;
    if (userMoved.current || initialFitBlocked.current) return;
    // originalEvent を空で渡し、利用者の移動として数えない（「このエリアを検索」を出さない）
    m.jumpTo(
      {
        center: [origin.lon, origin.lat],
        zoom: fitZoomFor(m, origin, results, fitAvoidPanel),
      },
      { originalEvent: undefined },
    );
    syncZoomAttr();
  }, [fitReady, origin, results, fitAvoidPanel, syncZoomAttr]);

  // 現在地マーカー（青い丸＋白枠＋パルス＋誤差円）：重複生成せず既存マーカーの座標と半径のみを更新
  useEffect(() => {
    userLocationRef.current = userLocation;
    const m = map.current;
    if (!m) return;

    if (!userLocation) {
      userMarker.current?.remove();
      userMarker.current = null;
      return;
    }

    if (!userMarker.current) {
      const root = document.createElement('div');
      root.className = styles.userLocationRoot!;
      // aria-label は役割の無い div には付けられない（axe の aria-prohibited-attr）
      root.setAttribute('role', 'img');
      root.setAttribute('aria-label', '現在地');
      root.dataset.interactive = 'false';

      const accuracyCircle = document.createElement('div');
      accuracyCircle.className = styles.userAccuracyCircle!;

      const pulseRing = document.createElement('div');
      pulseRing.className = styles.userPulseRing!;

      const blueDot = document.createElement('div');
      blueDot.className = styles.userDot!;

      root.append(accuracyCircle, pulseRing, blueDot);
      userMarker.current = new Marker({ element: root, anchor: 'center' })
        .setLngLat([userLocation.lon, userLocation.lat])
        .addTo(m);
    } else {
      userMarker.current.setLngLat([userLocation.lon, userLocation.lat]);
    }

    updateAccuracyCircleSize();
  }, [userLocation, updateAccuracyCircleSize]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    markers.current.forEach((marker) => marker.remove());
    markers.current.clear();
    const today = new Date().toISOString().slice(0, 10);
    results.forEach(({ spot }) => {
      const genre = resolvePinGenre(spot, today);
      const element = document.createElement('button');
      element.type = 'button';
      element.classList.add(styles.pin!);
      element.dataset.pinGenre = genre;
      // ピンを作り直した後も、パネルを閉じたときに同じスポットのピンへフォーカスを戻すため
      element.dataset.spotId = spot.id;
      // 地図にスポット名は出さない（2026-12-11 オーナー決定）。名前はマウスを載せたときの表示と読み上げ名だけ
      element.title = `${spot.name}（${PIN_THEMES[genre].label}）`;
      element.setAttribute('aria-label', `${spot.name}を選択`);
      element.setAttribute('aria-pressed', 'false');

      element.append(createTeardropPinIcon(genre));
      element.addEventListener('click', () => onSelectRef.current(spot.id));
      // 押せる範囲（44×44）の中心をアイコンの箱の中心（地点より4px 上）に合わせる。アイコンの見た目の位置は前と同じ
      const marker = new Marker({ element, anchor: 'center', offset: [0, -4] })
        .setLngLat([spot.lon, spot.lat])
        .addTo(m);
      markers.current.set(spot.id, marker);
    });
  }, [results]);

  useEffect(() => {
    for (const [id, marker] of markers.current) {
      marker.getElement().classList.toggle(styles.active!, id === selected);
      marker.getElement().setAttribute('aria-pressed', String(id === selected));
    }
    const marker = selected ? markers.current.get(selected) : undefined;
    if (marker) map.current?.panTo(marker.getLngLat(), { animate: false });
  }, [selected, results]);

  // 利用者の投稿のピン。運営者のスポットと取り違えないよう、形と色を変え、名前に「利用者の投稿」を入れる
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    submissionMarkers.current.forEach((marker) => marker.remove());
    submissionMarkers.current.clear();
    submissions.forEach((submission) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.classList.add(styles.submissionPin!);
      element.dataset.submissionId = submission.id;
      element.title = `${submission.name}（利用者の投稿）`;
      element.setAttribute(
        'aria-label',
        `${submission.name}（利用者の投稿）を選択`,
      );
      element.setAttribute('aria-pressed', 'false');
      const dot = document.createElement('span');
      dot.className = styles.submissionPinDot!;
      dot.setAttribute('aria-hidden', 'true');
      element.appendChild(dot);
      element.addEventListener('click', () =>
        onSelectSubmissionRef.current?.(submission.id),
      );
      const marker = new Marker({ element, anchor: 'center' })
        .setLngLat([submission.lon, submission.lat])
        .addTo(m);
      submissionMarkers.current.set(submission.id, marker);
    });
  }, [submissions]);

  useEffect(() => {
    for (const [id, marker] of submissionMarkers.current) {
      const on = id === selectedSubmission;
      marker.getElement().classList.toggle(styles.submissionPinActive!, on);
      marker.getElement().setAttribute('aria-pressed', String(on));
    }
    const marker = selectedSubmission
      ? submissionMarkers.current.get(selectedSubmission)
      : undefined;
    if (marker) map.current?.panTo(marker.getLngLat(), { animate: false });
  }, [selectedSubmission, submissions]);

  // 確認待ちの投稿の「地図で見る」。検索の起点は変えず、地図だけを動かして目印を出す
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    previewMarker.current?.remove();
    previewMarker.current = null;
    if (!preview) return;
    const element = document.createElement('div');
    element.className = styles.previewMark!;
    element.setAttribute('aria-hidden', 'true');
    previewMarker.current = new Marker({ element, anchor: 'center' })
      .setLngLat([preview.lon, preview.lat])
      .addTo(m);
    // 目印を見せたまま、起動時の合わせ込みはしない
    initialFitBlocked.current = true;
    m.jumpTo({ center: [preview.lon, preview.lat], zoom: 17 });
    syncZoomAttr();
  }, [preview, syncZoomAttr]);

  const reloadMap = useCallback(() => {
    const m = map.current;
    if (!m) return;
    retry.current = { pending: true, failed: false };
    // diff: false で、差分ではなくスタイルとタイルを最初から取り直す
    m.setStyle(mapStyleUrl(), { diff: false });
  }, []);

  const getCurrentZoom = useCallback(() => {
    const m = map.current;
    return m && typeof m.getZoom === 'function' ? m.getZoom() : 16;
  }, []);

  const applyZoom = useCallback(
    (nextZoom: number) => {
      const m = map.current;
      if (!m || typeof m.setZoom !== 'function') return;
      userMoved.current = true;
      m.setZoom(clampZoom(nextZoom));
      syncZoomAttr();
    },
    [syncZoomAttr],
  );

  return (
    <div
      ref={wrapperRef}
      className={styles.wrapper}
      data-zoom="16"
      data-map-state="loading"
    >
      <div
        ref={container}
        className={styles.map}
        aria-label="休憩スポットの地図"
      />
      {mapStatus !== 'ok' && (
        <div className={styles.warning}>
          <p role="status" className={styles.warningText}>
            地図を読み込めません。一覧と外部地図リンクをご利用ください。
          </p>
          {mapStatus === 'tilesFailed' && (
            <button
              ref={reloadButton}
              type="button"
              data-sheet-coverable=""
              className={styles.warningButton}
              onClick={reloadMap}
            >
              地図を再読み込み
            </button>
          )}
        </div>
      )}
      <SlideZoomControl
        getZoom={getCurrentZoom}
        onZoomTo={applyZoom}
        onZoomEnd={emitViewport}
      />
    </div>
  );
}
