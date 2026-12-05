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
import type { LocatedPoint } from '../../hooks/useGeolocation';
import { PIN_THEMES, resolvePinGenre } from '../../lib/pinTheme';
import { googleLikeMapStyle } from '../../lib/roadMapStyle';
import {
  clampZoom,
  computeNextZoom,
  isDoubleTapWindow,
} from '../../lib/slideZoom';
import { SlideZoomControl } from './SlideZoomControl';
import styles from './MapView.module.css';

setWorkerUrl(workerUrl);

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

export default function MapView({
  results,
  origin,
  userLocation = null,
  selected,
  onSelect,
  onViewportChange,
  cameraKey = 0,
}: {
  results: SearchResult[];
  origin: Coordinates;
  userLocation?: LocatedPoint | null;
  selected: string | null;
  onSelect: (id: string) => void;
  onViewportChange?: (viewport: MapViewport) => void;
  cameraKey?: number;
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
  const oldCameraKey = useRef(cameraKey);
  const [tileError, setTileError] = useState(false);

  useEffect(() => {
    onSelectRef.current = onSelect;
    onViewportRef.current = onViewportChange;
  }, [onSelect, onViewportChange]);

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
    let m: MapLibreMap;
    try {
      const options: MapOptions = {
        container: host,
        style: 'https://tiles.openfreemap.org/styles/bright',
        center: [initialOrigin.current.lon, initialOrigin.current.lat],
        zoom: 16,
        attributionControl: false,
        doubleClickZoom: false,
        dragRotate: false,
        touchPitch: false,
        pitchWithRotate: false,
        transformStyle: (_previousStyle, nextStyle) =>
          googleLikeMapStyle(nextStyle),
      };
      m = new MapLibreMap(options);
      if (
        typeof m.addControl === 'function' &&
        typeof AttributionControl === 'function'
      ) {
        m.addControl(new AttributionControl({ compact: true }), 'bottom-left');
        const attrib = host.querySelector('.maplibregl-ctrl-attrib');
        if (attrib && window.innerWidth < 800) {
          attrib.classList.remove('maplibregl-compact-show');
          attrib.removeAttribute('open');
        }
      }
    } catch {
      queueMicrotask(() => setTileError(true));
      return;
    }
    map.current = m;
    syncZoomAttr();

    let userMovePending = false;
    const markUserMove = (e?: { originalEvent?: unknown }) => {
      if (e && 'originalEvent' in e && !e.originalEvent) return;
      userMovePending = true;
    };
    const moved = () => {
      syncZoomAttr();
      if (!userMovePending) return;
      userMovePending = false;
      emitViewport();
    };
    const mapError = () => setTileError(true);
    const mapLoaded = () => {
      setTileError(false);
      syncZoomAttr();
    };
    const mapError = () => setTileError(true);
    const mapLoaded = () => setTileError(false);
    m.on('dragstart', markUserMove);
    m.on('zoomstart', markUserMove);
    m.on('zoom', syncZoomAttr);
    m.on('moveend', moved);
    m.on('error', mapError);
    m.on('load', mapLoaded);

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
      m.off('load', mapLoaded);
      markerStore.forEach((marker) => marker.remove());
      markerStore.clear();
      userMarker.current?.remove();
      userMarker.current = null;
      m.remove();
      map.current = null;
    };
  }, [emitViewport, syncZoomAttr]);

  // 初回取得時・現在地へ戻るボタン押下時・地域切替時のみカメラを移動（watchPosition更新では勝手に移動しない）
  useEffect(() => {
    const m = map.current;
    if (!m || oldCameraKey.current === cameraKey) return;
    oldCameraKey.current = cameraKey;
    if (typeof m.flyTo === 'function') {
      m.flyTo({
        center: [origin.lon, origin.lat],
        zoom: 16,
        maxDuration: 900,
        essential: true,
      });
    } else {
      m.jumpTo({ center: [origin.lon, origin.lat], zoom: 16 });
    }
    syncZoomAttr();
  }, [cameraKey, origin, syncZoomAttr]);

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
    results.forEach(({ spot }, i) => {
      const genre = resolvePinGenre(spot, today);
      const element = document.createElement('button');
      element.type = 'button';
      element.classList.add(styles.pin!);
      element.dataset.pinGenre = genre;
      element.textContent = String(i + 1);
      element.title = `${spot.name}（${PIN_THEMES[genre].label}）`;
      element.setAttribute('aria-label', `${i + 1} ${spot.name}を選択`);
      element.setAttribute('aria-pressed', 'false');
      element.addEventListener('click', () => onSelectRef.current(spot.id));
      const marker = new Marker({ element, anchor: 'center' })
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

  const getCurrentZoom = useCallback(() => {
    const m = map.current;
    return m && typeof m.getZoom === 'function' ? m.getZoom() : 16;
  }, []);

  const applyZoom = useCallback(
    (nextZoom: number) => {
      const m = map.current;
      if (!m || typeof m.setZoom !== 'function') return;
      m.setZoom(clampZoom(nextZoom));
      syncZoomAttr();
    },
    [syncZoomAttr],
  );

  return (
    <div ref={wrapperRef} className={styles.wrapper} data-zoom="16">
      <div
        ref={container}
        className={styles.map}
        aria-label="休憩スポットの地図"
      />
      {tileError && (
        <p role="status" className={styles.warning}>
          地図を読み込めません。一覧と外部地図リンクをご利用ください。
        </p>
      )}
      <SlideZoomControl
        getZoom={getCurrentZoom}
        onZoomTo={applyZoom}
        onZoomEnd={emitViewport}
      />
    </div>
  );
}
