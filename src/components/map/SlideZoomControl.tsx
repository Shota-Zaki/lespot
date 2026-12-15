import {
  useCallback,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  clampZoom,
  computeNextZoom,
  computeThumbOffset,
} from '../../lib/slideZoom';
import styles from './SlideZoomControl.module.css';

const MAX_TRAVEL_PX = 128;
const PX_PER_ZOOM_LEVEL = 22;

export function SlideZoomControl({
  getZoom,
  onZoomTo,
  onZoomEnd,
}: {
  getZoom: () => number;
  onZoomTo: (nextZoom: number) => void;
  onZoomEnd?: () => void;
}) {
  const [offsetY, setOffsetY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [direction, setDirection] = useState<'in' | 'out' | null>(null);

  const draggingRef = useRef(false);
  const startYRef = useRef(0);
  const startZoomRef = useRef(14);

  const finishDrag = useCallback(() => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setOffsetY(0);
    setDragging(false);
    setDirection(null);
    onZoomEnd?.();
  }, [onZoomEnd]);

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    draggingRef.current = true;
    startYRef.current = event.clientY;
    startZoomRef.current = getZoom();
    setDragging(true);
    setOffsetY(0);
    setDirection(null);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!draggingRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    const deltaY = event.clientY - startYRef.current;
    const clampedOffset = computeThumbOffset(deltaY, MAX_TRAVEL_PX);
    setOffsetY(clampedOffset);

    if (clampedOffset < -3) setDirection('in');
    else if (clampedOffset > 3) setDirection('out');
    else setDirection(null);

    const nextZoom = computeNextZoom(startZoomRef.current, clampedOffset, {
      deadzonePx: 2,
      pxPerZoomLevel: PX_PER_ZOOM_LEVEL,
    });
    onZoomTo(nextZoom);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      onZoomTo(clampZoom(getZoom() + 0.9));
      onZoomEnd?.();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      onZoomTo(clampZoom(getZoom() - 0.9));
      onZoomEnd?.();
    }
  }

  return (
    <div className={styles.railWrap}>
      {dragging && direction && (
        <div className={styles.hintBubble} aria-hidden="true">
          {direction === 'in' ? '拡大' : '縮小'}
        </div>
      )}
      <div
        role="slider"
        tabIndex={0}
        aria-label="地図の拡大縮小スライド（上へスライドで拡大、下へスライドで縮小）"
        aria-orientation="vertical"
        aria-valuemin={MIN_ZOOM}
        aria-valuemax={MAX_ZOOM}
        aria-valuenow={Math.round(getZoom() * 10) / 10}
        data-testid="slide-zoom-control"
        data-sheet-coverable=""
        className={`${styles.hitArea} ${dragging ? styles.dragging : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onKeyDown={handleKeyDown}
      >
        <div className={styles.slimTrack} aria-hidden="true">
          <span className={styles.centerTick} />
          <span
            className={styles.thumb}
            style={{ transform: `translate(-50%, calc(-50% + ${offsetY}px))` }}
          />
        </div>
      </div>
    </div>
  );
}
