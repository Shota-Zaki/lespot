import type { KeyboardEvent, RefObject } from 'react';
import { defaultFilters, widerRadius } from '../lib/config';
import type { Filters, SearchResult } from '../lib/search';
import type { Spot } from '../lib/validation';
import { SpotList } from '../components/spots/SpotList';
import { StatusPanel } from '../components/ui/StatusPanel';
import { SheetGrip } from '../components/ui/SheetGrip';
import styles from './App.module.css';

/** 結果一覧のシート（peek・half・full）。状態は持たない */
export function ResultsPanel({
  panelRef,
  sheetExtent,
  onKeyDown: handlePanelKeyDown,
  onGripUp: extendResults,
  onGripDown: reduceResults,
  data,
  results,
  areaName,
  onClose: dismissPanel,
  filtered,
  widerCount,
  onWiden: widen,
  onChooseSakae: chooseSakae,
  onClearNotice: clearNotice,
  onFiltersChange: setFilters,
  onClearSelection: clearSelection,
  onRetry: retrySpots,
  selectedId,
  onSelectSpot: selectSpot,
  today,
  hasUserLocation,
  originIsUser,
}: {
  panelRef: RefObject<HTMLElement | null>;
  sheetExtent: 'peek' | 'half' | 'full';
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  onGripUp: () => void;
  onGripDown: () => void;
  data: { status: 'loading' | 'error' | 'ready'; spots: Spot[] };
  results: SearchResult[];
  areaName: string;
  onClose: () => void;
  /** 絞り込みが既定でないか（リセット・クリアのボタンを出す） */
  filtered: boolean;
  /**
   * 現在地の近くに登録が無いときの案内を出すとき、半径を widerRadius（10km）まで広げた件数。出さないときは null
   */
  widerCount: number | null;
  /** 半径を10kmにする（「10km以内で探す」） */
  onWiden: () => void;
  /** 起点を栄にする（「栄周辺のスポットを見る」） */
  onChooseSakae: () => void;
  /** 「絞り込みを外しました」の知らせを消す */
  onClearNotice: (kind: 'unfiltered') => void;
  onFiltersChange: (next: Filters) => void;
  /** 選択を外す（「絞り込みをリセット」） */
  onClearSelection: () => void;
  onRetry: () => void;
  selectedId: string | null;
  onSelectSpot: (id: string) => void;
  today: string;
  hasUserLocation: boolean;
  originIsUser: boolean;
}) {
  /** 押すと消えるボタンの操作。先に一覧の見出しへフォーカスを移す（body に落とさない） */
  function fromHeading(change: () => void): void {
    panelRef.current
      ?.querySelector<HTMLElement>('#results-title')
      ?.focus({ preventScroll: true });
    change();
  }
  return (
    <section
      id="results"
      ref={panelRef}
      className={`${styles.overlayPanel} ${styles.resultsPanel} ${sheetExtent === 'peek' ? styles.sheetPeek : sheetExtent === 'full' ? styles.sheetFull : ''}`}
      aria-labelledby="results-title"
      onKeyDown={handlePanelKeyDown}
    >
      <SheetGrip onUp={extendResults} onDown={reduceResults} />
      <header className={styles.panelHeader}>
        <div>
          <h2 id="results-title" tabIndex={-1}>
            休憩スポット{' '}
            <span aria-live="polite">
              {data.status === 'ready' ? `${results.length}件` : ''}
            </span>
          </h2>
          <p>{areaName}から近い順 · 直線距離</p>
        </div>
        <button
          className={styles.closeButton}
          onClick={dismissPanel}
          aria-label="結果一覧を閉じる"
        >
          ×
        </button>
      </header>
      {filtered && (
        <div className={styles.resetBar}>
          <button
            onClick={() => {
              clearNotice('unfiltered');
              setFilters({ ...defaultFilters });
              clearSelection();
            }}
          >
            絞り込みをリセット
          </button>
        </div>
      )}
      <div className={styles.scrollBody}>
        {data.status === 'loading' && (
          <StatusPanel title="スポットを読み込んでいます…" />
        )}
        {data.status === 'error' && (
          <StatusPanel error title="スポットを読み込めませんでした">
            <p>通信環境を確認し、再試行してください。</p>
            <button onClick={retrySpots}>再試行</button>
          </StatusPanel>
        )}
        {data.status === 'ready' &&
          (results.length ? (
            <SpotList
              results={results}
              selected={selectedId}
              onSelect={selectSpot}
              onShowMap={selectSpot}
              today={today}
              hasUserLocation={hasUserLocation}
              sortedFromUser={originIsUser}
            />
          ) : widerCount !== null ? (
            <StatusPanel title="現在地の近くにはまだ登録がありません">
              {widerCount > 0 ? (
                <>
                  <p>
                    {`${defaultFilters.radius / 1000}km以内に、登録されたスポットがありません。`}
                  </p>
                  <button onClick={() => fromHeading(widen)}>
                    {`${widerRadius / 1000}km以内で探す（${widerCount}件）`}
                  </button>
                </>
              ) : (
                <>
                  <p>{`${widerRadius / 1000}km以内に、登録されたスポットがありません。`}</p>
                  <button onClick={() => fromHeading(chooseSakae)}>
                    栄周辺のスポットを見る
                  </button>
                </>
              )}
            </StatusPanel>
          ) : (
            <StatusPanel
              title={
                data.spots.length === 0
                  ? '掲載スポットを確認中です'
                  : '条件に合うスポットが見つかりません'
              }
            >
              <p>地域や検索条件を変更してみてください。</p>
              {filtered && (
                <button
                  onClick={() => {
                    clearNotice('unfiltered');
                    setFilters({ ...defaultFilters });
                  }}
                >
                  条件をクリア
                </button>
              )}
            </StatusPanel>
          ))}
      </div>
    </section>
  );
}
