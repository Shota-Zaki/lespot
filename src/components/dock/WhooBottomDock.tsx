import styles from './WhooBottomDock.module.css';

export type DockTab = 'post' | 'chat' | 'saved';

export function WhooBottomDock({
  activeTab,
  onSelectTab,
  savedCount,
  hasUnreadChat,
  onLocate,
  geoPending,
  geoActive,
  geoMessage,
}: {
  activeTab: DockTab | null;
  onSelectTab: (tab: DockTab) => void;
  savedCount: number;
  hasUnreadChat: boolean;
  onLocate: () => void;
  geoPending: boolean;
  geoActive: boolean;
  geoMessage: string | null;
}) {
  return (
    <>
      <nav className={styles.centerDock} aria-label="メインアクション">
        {/* 左：投稿（右から「保存済みの場所」「チャット」「投稿」の順） */}
        <button
          type="button"
          className={`${styles.dockButton} ${activeTab === 'post' ? styles.active : ''}`}
          aria-label="投稿"
          aria-pressed={activeTab === 'post'}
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

        {/* 中央：チャット */}
        <button
          type="button"
          className={`${styles.dockButton} ${activeTab === 'chat' ? styles.active : ''}`}
          aria-label="チャット"
          aria-pressed={activeTab === 'chat'}
          onClick={() => onSelectTab('chat')}
        >
          <span className={styles.iconWrap} aria-hidden="true">
            <svg
              width="23"
              height="23"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v7a2.5 2.5 0 0 1-2.5 2.5H10l-3.8 3.2A.6.6 0 0 1 5 18.7V6.5Z" />
              <circle
                cx="9.2"
                cy="10"
                r="1"
                fill="currentColor"
                stroke="none"
              />
              <circle cx="12" cy="10" r="1" fill="currentColor" stroke="none" />
              <circle
                cx="14.8"
                cy="10"
                r="1"
                fill="currentColor"
                stroke="none"
              />
            </svg>
            {hasUnreadChat && <span className={styles.chatUnreadDot} />}
          </span>
          <span className={styles.label} aria-hidden="true">
            チャット
          </span>
        </button>

        {/* 右：保存済みの場所 */}
        <button
          type="button"
          className={`${styles.dockButton} ${activeTab === 'saved' ? styles.active : ''}`}
          aria-label="保存済みの場所"
          aria-pressed={activeTab === 'saved'}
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
              <span className={styles.countDot}>
                {savedCount > 9 ? '9+' : savedCount}
              </span>
            )}
          </span>
          <span className={styles.label} aria-hidden="true">
            保存済み
          </span>
        </button>
      </nav>

      {/* 右下：現在地へ戻るボタン（ワンタップ復帰・背面地図へのイベント伝播防止） */}
      <div
        className={styles.locateDock}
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
          className={`${styles.locateButton} ${geoActive ? styles.locateActive : ''} ${geoPending ? styles.locatePending : ''}`}
          aria-label="現在地から探す"
          title="現在地に戻る"
          aria-busy={geoPending}
          disabled={geoPending}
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
        </button>
      </div>
    </>
  );
}
