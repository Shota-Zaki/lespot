import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { matchesSpotQuery, type Filters } from '../../lib/search';
import type { Spot } from '../../lib/validation';
import type { useGeolocation } from '../../hooks/useGeolocation';
import { QUICK_AMENITY_CHIPS, type QuickChipKey } from './filterOptions';
import { FilterPanel } from './FilterPanel';
import { SearchSuggestions } from './SearchSuggestions';
import {
  addSearchHistoryItem,
  loadSearchHistory,
  saveSearchHistory,
  type SearchHistoryItem,
} from './searchHistory';
import { Icon } from '../ui/Icon';
import styles from './SearchControls.module.css';

function isMobilePortraitViewport(): boolean {
  if (
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return false;
  }
  const narrow = window.matchMedia('(max-width: 799px)').matches;
  const landscapeWide = window.matchMedia(
    '(orientation: landscape) and (min-width: 560px)',
  ).matches;
  return narrow && !landscapeWide;
}

export function SearchControls({
  area,
  chooseArea,
  filters,
  setFilters,
  onResetFilters,
  resultCount,
  geo,
  onLocate,
  onShowResults,
  spots,
  onChooseSuggestion,
}: {
  area: string;
  chooseArea: (id: string) => void;
  filters: Filters;
  setFilters: (filters: Filters) => void;
  onResetFilters: () => void;
  resultCount: number;
  geo: ReturnType<typeof useGeolocation>;
  /** 「現在地から探す」。現在地を起点にする操作は App がまとめて扱う（右下の現在地ボタンと同じ） */
  onLocate: () => void;
  onShowResults: () => void;
  spots: Spot[];
  onChooseSuggestion: (spot: Spot) => void;
}) {
  // select のラベルの文字の id。select は label の中にあるので、そのままだと選んでいる値も名前に入れる
  // ブラウザがある（読み上げで値が2回読まれる）。aria-labelledby でラベルの文字だけを名前にする（管理画面と同じ）
  const selectLabelId = useId();
  const areaLabelId = `${selectLabelId}-area`;
  const categoryLabelId = `${selectLabelId}-category`;
  const radiusLabelId = `${selectLabelId}-radius`;
  const [open, setOpen] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [searchHistory, setSearchHistory] =
    useState<SearchHistoryItem[]>(loadSearchHistory);
  const inputRef = useRef<HTMLInputElement>(null);
  const suggestionsRef = useRef<HTMLUListElement>(null);
  const controlsRef = useRef<HTMLElement>(null);
  const filterToggleRef = useRef<HTMLButtonElement>(null);
  const hasQuery = filters.query.trim().length > 0;
  const suggestions = hasQuery
    ? spots.filter((spot) => matchesSpotQuery(spot, filters.query)).slice(0, 12)
    : [];
  const searchPanelActive = mobileSearchOpen || suggestionsOpen;
  const historySpotIds = new Set(
    searchHistory
      .map((item) => item.spotId)
      .filter((id): id is string => Boolean(id)),
  );
  const supplementarySpots = spots
    .filter((spot) => !historySpotIds.has(spot.id))
    .slice(0, 10);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      if (!isMobilePortraitViewport()) {
        setMobileSearchOpen(false);
      }
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handlePointerDown = (event: PointerEvent) => {
      if (isMobilePortraitViewport()) return;
      const target = event.target as Element | null;
      if (!target) return;
      if (controlsRef.current?.contains(target)) return;
      if (target.closest('[role="dialog"]')) return;
      setSuggestionsOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  const seatingTypes = filters.seatingTypes ?? [];
  const deskLevels = filters.deskLevels ?? [];
  const roofLevels = filters.roofLevels ?? [];
  const smokingLevels = filters.smokingLevels ?? [];
  const costTiers = filters.costTiers ?? [];
  const acLevels = filters.acLevels ?? [];
  const wifiLevels = filters.wifiLevels ?? [];
  const powerLevels = filters.powerLevels ?? [];
  const seatCapacities = filters.seatCapacities ?? [];
  const smokingAreas = filters.smokingAreas ?? [];
  const stayDurations = filters.stayDurations ?? [];

  const activeConditionCount =
    QUICK_AMENITY_CHIPS.filter((chip) => Boolean(filters[chip.key])).length +
    (filters.seatingType !== 'all' ? 1 : 0) +
    (filters.category !== 'all' ? 1 : 0) +
    (filters.radius !== 3000 ? 1 : 0) +
    seatingTypes.length +
    deskLevels.length +
    roofLevels.length +
    smokingLevels.length +
    costTiers.length +
    acLevels.length +
    wifiLevels.length +
    powerLevels.length +
    seatCapacities.length +
    smokingAreas.length +
    stayDurations.length;

  function recordHistory(entry: SearchHistoryItem) {
    setSearchHistory((prev) => {
      const next = addSearchHistoryItem(prev, entry);
      saveSearchHistory(next);
      return next;
    });
  }

  function clearHistory() {
    setSearchHistory([]);
    saveSearchHistory([]);
  }

  function closeSearchPanel() {
    setMobileSearchOpen(false);
    setSuggestionsOpen(false);
    setOpen(false);
    inputRef.current?.blur();
  }

  function choose(spot: Spot) {
    recordHistory({
      id: `spot:${spot.id}`,
      label: spot.name,
      sublabel: spot.accessNote ?? spot.address,
      spotId: spot.id,
    });
    setSuggestionsOpen(false);
    setMobileSearchOpen(false);
    setOpen(false);
    inputRef.current?.blur();
    onChooseSuggestion(spot);
  }

  function submitKeywordSearch(rawText: string) {
    const keyword = rawText.trim();
    if (!keyword) return;
    recordHistory({
      id: `kw:${keyword.normalize('NFKC').toLocaleLowerCase('ja')}`,
      label: keyword,
      sublabel: 'キーワード検索',
    });
    setFilters({ ...filters, query: keyword });
    setSuggestionsOpen(false);
    setMobileSearchOpen(false);
    setOpen(false);
    inputRef.current?.blur();
    onShowResults();
  }

  function selectHistoryItem(item: SearchHistoryItem) {
    if (item.spotId) {
      const matched = spots.find((s) => s.id === item.spotId);
      if (matched) {
        choose(matched);
        return;
      }
    }
    submitKeywordSearch(item.label);
  }

  function toggleQuickChip(key: QuickChipKey) {
    setFilters({
      ...filters,
      [key]: !filters[key],
    });
  }

  function keyboard(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      setSuggestionsOpen(false);
      setMobileSearchOpen(false);
      setOpen(false);
      inputRef.current?.blur();
    } else if (event.key === 'Enter') {
      if (suggestions.length > 0) {
        event.preventDefault();
        choose(suggestions[0]!);
      } else if (hasQuery) {
        event.preventDefault();
        submitKeywordSearch(filters.query);
      }
    } else if (event.key === 'ArrowDown' && suggestions.length > 0) {
      event.preventDefault();
      suggestionsRef.current
        ?.querySelector<HTMLElement>('[role="option"]')
        ?.focus();
    }
  }

  return (
    <section
      ref={controlsRef}
      className={`${styles.controls} ${mobileSearchOpen ? styles.mobileSearchOverlay : ''}`}
      aria-label="スポット検索"
    >
      <div className={styles.topBarRow}>
        <div
          className={`${styles.searchCard} ${mobileSearchOpen ? styles.searchCardMobileFull : ''}`}
        >
          <div className={styles.searchBar}>
            {searchPanelActive ? (
              <button
                type="button"
                className={styles.backButton}
                aria-label="検索を閉じる"
                onClick={closeSearchPanel}
              >
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M15 18l-6-6 6-6" />
                </svg>
              </button>
            ) : (
              <span className={styles.brandMark} aria-hidden="true">
                L
              </span>
            )}
            <label className={styles.query}>
              <span className="srOnly">スポット名・場所</span>
              <input
                ref={inputRef}
                type="search"
                role="combobox"
                aria-label="スポット名・場所"
                aria-autocomplete="list"
                aria-controls="place-suggestions"
                aria-expanded={
                  searchPanelActive && !open && suggestions.length > 0
                }
                placeholder={
                  searchPanelActive ? 'ここで検索' : '休める場所を探す'
                }
                value={filters.query}
                onChange={(event) => {
                  setSuggestionsOpen(true);
                  if (isMobilePortraitViewport()) {
                    setMobileSearchOpen(true);
                  }
                  if (open) {
                    setOpen(false);
                  }
                  setFilters({ ...filters, query: event.target.value });
                }}
                onKeyDown={keyboard}
                onClick={() => {
                  setSuggestionsOpen(true);
                  if (isMobilePortraitViewport()) {
                    setMobileSearchOpen(true);
                  }
                }}
                onFocus={() => {
                  setSuggestionsOpen(true);
                  if (isMobilePortraitViewport()) {
                    setMobileSearchOpen(true);
                  }
                }}
              />
            </label>
            {searchPanelActive && hasQuery && (
              <button
                type="button"
                className={styles.clearQueryButton}
                aria-label="検索文字を消す"
                onClick={() => {
                  setFilters({ ...filters, query: '' });
                  setOpen(false);
                  inputRef.current?.focus();
                }}
              >
                ×
              </button>
            )}
            <button
              ref={filterToggleRef}
              type="button"
              className={`${styles.searchAction} ${activeConditionCount > 0 || open ? styles.searchActionActive : ''}`}
              aria-label={
                (open ? '検索条件を閉じる' : '検索条件を開く') +
                (activeConditionCount > 0
                  ? `（${activeConditionCount}件を指定中）`
                  : '')
              }
              aria-expanded={open}
              onClick={() => {
                setOpen((prev) => !prev);
              }}
            >
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden="true"
              >
                <path d="M4 7h16M4 17h16" />
                <circle cx="9" cy="7" r="2.5" fill="white" />
                <circle cx="15" cy="17" r="2.5" fill="white" />
              </svg>
              {activeConditionCount > 0 && (
                <span
                  className={styles.conditionBadge}
                  data-count={activeConditionCount}
                  aria-hidden="true"
                />
              )}
            </button>
          </div>
        </div>

        {/* 第1階層：1行横スクロールのワンタップ絞り込みチップ（PC・タブレット・スマホ横画面では検索バーの横に配置） */}
        {!mobileSearchOpen && (
          <div
            className={styles.quickChipsRow}
            role="group"
            aria-label="ワンタップ絞り込み"
          >
            {QUICK_AMENITY_CHIPS.map((chip) => (
              <button
                key={chip.key}
                type="button"
                className={styles.quickChip}
                aria-pressed={Boolean(filters[chip.key])}
                onClick={() => toggleQuickChip(chip.key)}
              >
                <Icon name={chip.icon} size={16} />
                {chip.shortLabel}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 検索パネル（スマホ縦画面では全画面、PC・タブレットでは検索バー直下のロングパネル：詳細検索がOFFのときに表示） */}
      {searchPanelActive && !open && (
        <SearchSuggestions
          mobileSearchOpen={mobileSearchOpen}
          hasQuery={hasQuery}
          filters={filters}
          submitKeywordSearch={submitKeywordSearch}
          suggestionsRef={suggestionsRef}
          suggestions={suggestions}
          choose={choose}
          inputRef={inputRef}
          setSuggestionsOpen={setSuggestionsOpen}
          searchHistory={searchHistory}
          clearHistory={clearHistory}
          selectHistoryItem={selectHistoryItem}
          supplementarySpots={supplementarySpots}
        />
      )}

      {open && (
        <FilterPanel
          area={area}
          chooseArea={chooseArea}
          filters={filters}
          setFilters={setFilters}
          onResetFilters={onResetFilters}
          resultCount={resultCount}
          geo={geo}
          onLocate={onLocate}
          onShowResults={onShowResults}
          focusFilterToggle={() =>
            filterToggleRef.current?.focus({ preventScroll: true })
          }
          mobileSearchOpen={mobileSearchOpen}
          areaLabelId={areaLabelId}
          categoryLabelId={categoryLabelId}
          radiusLabelId={radiusLabelId}
          toggleQuickChip={toggleQuickChip}
          setOpen={setOpen}
          setMobileSearchOpen={setMobileSearchOpen}
          setSuggestionsOpen={setSuggestionsOpen}
        />
      )}
    </section>
  );
}
