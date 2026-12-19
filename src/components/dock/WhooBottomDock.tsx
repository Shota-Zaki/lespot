import type { CSSProperties } from 'react';
import styles from './WhooBottomDock.module.css';

export type DockTab = 'post' | 'saved';

export function WhooBottomDock({
  activeTab,
  onSelectTab,
  savedCount,
  onLocate,
  geoPending,
  geoActive,
  geoMessage,
  locateLift,
  locateCovered,
}: {
  activeTab: DockTab | null;
  onSelectTab: (tab: DockTab) => void;
  savedCount: number;
  onLocate: () => void;
  geoPending: boolean;
  geoActive: boolean;
  geoMessage: string | null;
  /**
   * スマホ幅で、シート（一覧、詳細の小さい表示、投稿の詳細）の上へ現在地ボタンを持ち上げる高さ
   * （画面の下端からの px）。null のときは右下の元の位置。PC の幅では CSS が無視する。
   */
  locateLift: number | null;
  /**
   * スマホ幅で、一覧のシートの下に隠れて持ち上げる場所も無いとき、または持ち上げたボタンの下に
   * 地図のピンがあるとき true。現在地ボタンを描かず、フォーカスもさせない（位置は変えない。
   * 位置情報の吹き出しは読み上げ用に残す）。PC の幅では CSS が無視する。
   */
  locateCovered: boolean;
}) {
  return (
    <>
      <nav className={styles.centerDock} aria-label="メインアクション">
        {/* 左：投稿 */}
        <button
          type="button"
          className={`${styles.dockButton} ${activeTab === 'post' ? styles.active : ''}`}
          aria-label="投稿"
          aria-pressed={activeTab === 'post'}
          data-dock-tab="post"
          data-sheet-coverable=""
          onClick={() => onSelectTab('post')}
        >
          <span className={styles.iconWrap} aria-hidden="true">
            <svg
              width="23"
              height="23"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </span>
          <span className={styles.label} aria-hidden="true">
            投稿
          </span>
        </button>

        {/* 右：保存済みの場所 */}
        <button
          type="button"
          className={`${styles.dockButton} ${activeTab === 'saved' ? styles.active : ''}`}
          aria-label={
            savedCount > 0
              ? `保存済みの場所（${savedCount}件）`
              : '保存済みの場所'
          }
          aria-pressed={activeTab === 'saved'}
          data-dock-tab="saved"
          data-sheet-coverable=""
          onClick={() => onSelectTab('saved')}
        >
          <span className={styles.iconWrap} aria-hidden="true">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill={activeTab === 'saved' ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6.5 4.5h11a1 1 0 0 1 1 1V20l-6.5-4.2L5.5 20V5.5a1 1 0 0 1 1-1Z" />
            </svg>
            {savedCount > 0 && (
              // 件数は飾りとして描く（読み上げには aria-label の件数を使う）
              <span
                className={styles.countDot}
                aria-hidden="true"
                data-count={savedCount > 9 ? '9+' : savedCount}
              />
            )}
          </span>
          <span className={styles.label} aria-hidden="true">
            保存済み
          </span>
        </button>
      </nav>

      {/* 右下：現在地から近い順に探すボタン（背面地図へのイベント伝播防止） */}
      <div
        className={`${styles.locateDock} ${locateLift !== null ? styles.locateLifted : ''}`}
        style={
          locateLift !== null
            ? ({ '--locate-lift': `${locateLift}px` } as CSSProperties)
            : undefined
        }
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        {geoMessage && (
          <p role="status" className={styles.geoMessage}>
            {geoMessage}
          </p>
        )}
        <button
          type="button"
          className={`${styles.locateButton} ${geoActive ? styles.locateActive : ''} ${geoPending ? styles.locatePending : ''} ${locateCovered ? styles.locateCovered : ''}`}
          aria-label="現在地から探す"
          title="現在地から近い順に探す"
          data-locate-button=""
          data-sheet-coverable=""
          // 取得中も押せる（押したことを覚えておき、届いたら一覧を開く）。disabled にするとフォーカスも落ちる
          aria-busy={geoPending}
          onClick={(e) => {
            e.stopPropagation();
            onLocate();
          }}
        >
          {geoPending ? (
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              className={styles.spinnerIcon}
              aria-hidden="true"
            >
              <path d="M12 3a9 9 0 1 0 9 9" />
            </svg>
          ) : (
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="5.5" />
              <circle
                cx="12"
                cy="12"
                r="1.8"
                fill="currentColor"
                stroke="none"
              />
              <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
            </svg>
          )}
          <span
            className={`${styles.label} ${styles.locateLabel}`}
            aria-hidden="true"
          >
            現在地
          </span>
        </button>
      </div>
    </>
  );
}
