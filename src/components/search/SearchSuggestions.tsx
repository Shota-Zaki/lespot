import type { RefObject } from 'react';
import type { Filters } from '../../lib/search';
import type { Spot } from '../../lib/validation';
import type { SearchHistoryItem } from './searchHistory';
import styles from './SearchControls.module.css';

/** 検索パネル（検索候補・検索履歴・ほかのスポット）。開閉と履歴の状態は SearchControls が持つ */
export function SearchSuggestions({
  mobileSearchOpen,
  hasQuery,
  filters,
  submitKeywordSearch,
  suggestionsRef,
  suggestions,
  choose,
  inputRef,
  setSuggestionsOpen,
  searchHistory,
  clearHistory,
  selectHistoryItem,
  supplementarySpots,
}: {
  mobileSearchOpen: boolean;
  hasQuery: boolean;
  filters: Filters;
  submitKeywordSearch: (rawText: string) => void;
  suggestionsRef: RefObject<HTMLUListElement | null>;
  suggestions: Spot[];
  choose: (spot: Spot) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  setSuggestionsOpen: (open: boolean) => void;
  searchHistory: SearchHistoryItem[];
  clearHistory: () => void;
  selectHistoryItem: (item: SearchHistoryItem) => void;
  supplementarySpots: Spot[];
}) {
  return (
    <div
      className={
        mobileSearchOpen ? styles.mobileSearchBody : styles.pcSearchHistoryPanel
      }
      role="region"
      aria-label="全画面検索"
    >
      {hasQuery ? (
        <div className={styles.mobileHistorySection}>
          <div className={styles.mobileHistoryHeader}>
            <span>検索候補</span>
          </div>
          <button
            type="button"
            className={styles.mobileLoginPrompt}
            onClick={() => submitKeywordSearch(filters.query)}
          >
            <span className={styles.mobileRowIcon} aria-hidden="true">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
            </span>
            <span className={styles.mobileRowText}>
              <strong>「{filters.query.trim()}」で検索</strong>
              <small>条件に合う休憩スポットを表示</small>
            </span>
          </button>
          <ul
            id="place-suggestions"
            ref={suggestionsRef}
            className={styles.mobileResultList}
            role="listbox"
            aria-label="検索候補"
            // 候補が無いときは、空の一覧を読み上げさせない
            hidden={suggestions.length === 0}
          >
            {suggestions.map((spot) => (
              <li
                key={spot.id}
                role="option"
                aria-selected={false}
                tabIndex={0}
                className={styles.mobileResultRow}
                onClick={() => choose(spot)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    choose(spot);
                  } else if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    (
                      event.currentTarget
                        .nextElementSibling as HTMLElement | null
                    )?.focus();
                  } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    const previous = event.currentTarget
                      .previousElementSibling as HTMLElement | null;
                    if (previous) previous.focus();
                    else inputRef.current?.focus();
                  } else if (event.key === 'Escape') {
                    setSuggestionsOpen(false);
                    inputRef.current?.focus();
                  }
                }}
              >
                <span className={styles.mobileRowIcon} aria-hidden="true">
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12 21s-6-5.6-6-10.2a6 6 0 1 1 12 0C18 15.4 12 21 12 21Z" />
                    <circle cx="12" cy="10.8" r="2.2" />
                  </svg>
                </span>
                <div className={styles.mobileRowText}>
                  <strong>{spot.name}</strong>
                  <small>{spot.accessNote ?? spot.address}</small>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className={styles.mobileHistorySection}>
          <div className={styles.mobileHistoryHeader}>
            <span>検索履歴</span>
            {searchHistory.length > 0 && (
              <button
                type="button"
                className={styles.mobileHistoryClear}
                onClick={clearHistory}
              >
                履歴を消去
              </button>
            )}
          </div>

          <ul className={styles.mobileResultList} aria-label="検索履歴">
            {searchHistory.map((item) => (
              <li key={item.id} className={styles.mobileHistoryListItem}>
                <button
                  type="button"
                  className={styles.mobileResultButton}
                  onClick={() => selectHistoryItem(item)}
                >
                  <span className={styles.mobileRowIcon} aria-hidden="true">
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="12" cy="12" r="8.5" />
                      <path d="M12 7.5V12l3 2" />
                    </svg>
                  </span>
                  <span className={styles.mobileRowText}>
                    <strong>{item.label}</strong>
                    <small>{item.sublabel}</small>
                  </span>
                </button>
              </li>
            ))}
            {supplementarySpots.map((spot) => (
              <li
                key={`spot-history-${spot.id}`}
                className={styles.mobileHistoryListItem}
              >
                {/* 履歴の行と同じく、ふつうのボタンにする（一覧は listbox ではないため） */}
                <button
                  type="button"
                  className={styles.mobileResultButton}
                  onClick={() => choose(spot)}
                >
                  <span className={styles.mobileRowIcon} aria-hidden="true">
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 21s-6-5.6-6-10.2a6 6 0 1 1 12 0C18 15.4 12 21 12 21Z" />
                      <circle cx="12" cy="10.8" r="2.2" />
                    </svg>
                  </span>
                  <span className={styles.mobileRowText}>
                    <strong>{spot.name}</strong>
                    <small>{spot.accessNote ?? spot.address}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
