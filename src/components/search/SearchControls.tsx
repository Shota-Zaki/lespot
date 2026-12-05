import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  acLevelLabels,
  areas,
  categories,
  costTierLabels,
  deskLevelLabels,
  powerLevelLabels,
  roofLevelLabels,
  seatCapacityLabels,
  seatingTypeLabels,
  smokingAreaLabels,
  smokingLevelLabels,
  stayDurationLabels,
  wifiLevelLabels,
} from '../../lib/config';
import {
  matchesSpotQuery,
  toggleMultiFilterOption,
  type Filters,
} from '../../lib/search';
import type { TelemetryEventId } from '../../lib/telemetry';
import type {
  AcLevel,
  CostTier,
  DeskLevel,
  PowerLevel,
  RoofLevel,
  SeatCapacity,
  SeatingType,
  SmokingArea,
  SmokingLevel,
  Spot,
  StayDuration,
  WifiLevel,
} from '../../lib/validation';
import type { useGeolocation } from '../../hooks/useGeolocation';
import styles from './SearchControls.module.css';

type QuickChipKey =
  | 'freeOnly'
  | 'smokingSpace'
  | 'indoor'
  | 'toilet'
  | 'power'
  | 'desk'
  | 'vendingMachine';

interface SearchHistoryItem {
  id: string;
  label: string;
  sublabel: string;
  spotId?: string;
}

const SEARCH_HISTORY_KEY = 'lespot.searchHistory.v1';

function loadSearchHistory(): SearchHistoryItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SEARCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SearchHistoryItem =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as { id?: unknown }).id === 'string' &&
          typeof (item as { label?: unknown }).label === 'string' &&
          typeof (item as { sublabel?: unknown }).sublabel === 'string',
      )
      .slice(0, 8);
  } catch {
    return [];
  }
}

function saveSearchHistory(items: SearchHistoryItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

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

const QUICK_AMENITY_CHIPS: ReadonlyArray<{
  key: QuickChipKey;
  shortLabel: string;
  detailLabel: string;
}> = [
  { key: 'freeOnly', shortLabel: '無料', detailLabel: '無料のみ' },
  {
    key: 'smokingSpace',
    shortLabel: '喫煙スペース',
    detailLabel: '喫煙スペースあり',
  },
  { key: 'indoor', shortLabel: '屋内', detailLabel: '屋内（屋根付き）' },
  { key: 'toilet', shortLabel: 'トイレ', detailLabel: 'トイレあり' },
  { key: 'power', shortLabel: '充電', detailLabel: '充電あり' },
  { key: 'desk', shortLabel: '机あり', detailLabel: '机あり' },
  { key: 'vendingMachine', shortLabel: '自販機', detailLabel: '自販機あり' },
];

const SEATING_TYPE_OPTIONS: ReadonlyArray<{
  value: SeatingType;
  label: string;
}> = [
  { value: 'bench_backrest', label: seatingTypeLabels.bench_backrest },
  { value: 'bench_backless', label: seatingTypeLabels.bench_backless },
  { value: 'single_chair', label: seatingTypeLabels.single_chair },
  { value: 'counter', label: seatingTypeLabels.counter },
  { value: 'other', label: seatingTypeLabels.other },
];

const DESK_LEVEL_OPTIONS: ReadonlyArray<{
  value: DeskLevel;
  label: string;
}> = [
  { value: 'yes', label: deskLevelLabels.yes },
  { value: 'side_table', label: deskLevelLabels.side_table },
  { value: 'no', label: deskLevelLabels.no },
];

const ROOF_LEVEL_OPTIONS: ReadonlyArray<{
  value: RoofLevel;
  label: string;
}> = [
  { value: 'indoor', label: roofLevelLabels.indoor },
  { value: 'roofed', label: roofLevelLabels.roofed },
  { value: 'outdoor', label: roofLevelLabels.outdoor },
];

const SMOKING_LEVEL_OPTIONS: ReadonlyArray<{
  value: SmokingLevel;
  label: string;
}> = [
  { value: 'allowed', label: smokingLevelLabels.allowed },
  { value: 'no_smoking_nearby', label: smokingLevelLabels.no_smoking_nearby },
  { value: 'no_smoking', label: smokingLevelLabels.no_smoking },
];

const COST_TIER_OPTIONS: ReadonlyArray<{
  value: Exclude<CostTier, 'unknown'>;
  label: string;
}> = [
  { value: 'free', label: costTierLabels.free },
  { value: 'conditional_free', label: costTierLabels.conditional_free },
  { value: 'paid', label: costTierLabels.paid },
];

const AC_LEVEL_OPTIONS: ReadonlyArray<{
  value: AcLevel;
  label: string;
}> = [
  { value: 'strong', label: acLevelLabels.strong },
  { value: 'weak', label: acLevelLabels.weak },
  { value: 'none', label: acLevelLabels.none },
];

const WIFI_LEVEL_OPTIONS: ReadonlyArray<{
  value: WifiLevel;
  label: string;
}> = [
  { value: 'yes', label: wifiLevelLabels.yes },
  { value: 'no', label: wifiLevelLabels.no },
];

const POWER_LEVEL_OPTIONS: ReadonlyArray<{
  value: PowerLevel;
  label: string;
}> = [
  { value: 'outlet', label: powerLevelLabels.outlet },
  { value: 'usb', label: powerLevelLabels.usb },
  { value: 'both', label: powerLevelLabels.both },
  { value: 'paid_nearby', label: powerLevelLabels.paid_nearby },
  { value: 'none', label: powerLevelLabels.none },
];

const SEAT_CAPACITY_OPTIONS: ReadonlyArray<{
  value: SeatCapacity;
  label: string;
}> = (Object.keys(seatCapacityLabels) as SeatCapacity[]).map((value) => ({
  value,
  label: seatCapacityLabels[value],
}));

const SMOKING_AREA_OPTIONS: ReadonlyArray<{
  value: SmokingArea;
  label: string;
}> = [
  { value: 'indoor', label: smokingAreaLabels.indoor },
  { value: 'outdoor', label: smokingAreaLabels.outdoor },
];

const STAY_DURATION_OPTIONS: ReadonlyArray<{
  value: StayDuration;
  label: string;
}> = [
  { value: 'short_15m', label: stayDurationLabels.short_15m },
  { value: 'medium_1h', label: stayDurationLabels.medium_1h },
  { value: 'long', label: stayDurationLabels.long },
];

function MultiChoiceSection<T extends string>({
  title,
  options,
  selected,
  onClear,
  onToggle,
}: {
  title: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  selected: readonly T[];
  onClear: () => void;
  onToggle: (value: T) => void;
}) {
  const isUnrestricted = selected.length === 0;
  return (
    <div className={styles.sectionBlock}>
      <span className={styles.sectionTitle}>{title}（複数選択可）</span>
      <div className={styles.chips} role="group" aria-label={title}>
        <button type="button" aria-pressed={isUnrestricted} onClick={onClear}>
          指定なし
        </button>
        {options.map((opt) => (
          <button
            key={opt.value}
            type="button"
            aria-pressed={selected.includes(opt.value)}
            onClick={() => onToggle(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SearchControls({
  area,
  chooseArea,
  filters,
  setFilters,
  onResetFilters,
  resultCount,
  geo,
  onShowResults,
  spots,
  onChooseSuggestion,
  onOpenFakeDoor,
}: {
  area: string;
  chooseArea: (id: string) => void;
  filters: Filters;
  setFilters: (filters: Filters) => void;
  onResetFilters: () => void;
  resultCount: number;
  geo: ReturnType<typeof useGeolocation>;
  onShowResults: () => void;
  spots: Spot[];
  onChooseSuggestion: (spot: Spot) => void;
  onOpenFakeDoor?: (eventId: TelemetryEventId, targetName?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [searchHistory, setSearchHistory] =
    useState<SearchHistoryItem[]>(loadSearchHistory);
  const inputRef = useRef<HTMLInputElement>(null);
  const suggestionsRef = useRef<HTMLUListElement>(null);
  const controlsRef = useRef<HTMLElement>(null);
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
      const next = [
        entry,
        ...prev.filter((item) => item.id !== entry.id),
      ].slice(0, 12);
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
                  searchPanelActive
                    ? 'ここで検索'
                    : '今すぐ無料で休める場所を探そう'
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
                {chip.shortLabel}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 検索パネル（スマホ縦画面では全画面、PC・タブレットでは検索バー直下のロングパネル：詳細検索がOFFのときに表示） */}
      {searchPanelActive && !open && (
        <div
          className={
            mobileSearchOpen
              ? styles.mobileSearchBody
              : styles.pcSearchHistoryPanel
          }
          role="region"
          aria-label="全画面検索"
        >
          {/* 検索欄の真下：保存済みスポット行（横スクロールショートカット） */}
          <div className={styles.mobileSavedRow} aria-label="保存済みスポット">
            <button
              type="button"
              className={styles.mobileSavedItem}
              onClick={() =>
                onOpenFakeDoor?.('fake_door_account', '保存済みスポット')
              }
            >
              <span className={styles.mobileSavedIcon} aria-hidden="true">
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M6.5 4.5h11a1 1 0 0 1 1 1V20l-6.5-4.2L5.5 20V5.5a1 1 0 0 1 1-1Z" />
                </svg>
              </span>
              <span className={styles.mobileSavedText}>
                <strong>保存済みスポット</strong>
                <small>ログインして保存</small>
              </span>
            </button>

            <button
              type="button"
              className={styles.mobileSavedItem}
              onClick={() =>
                onOpenFakeDoor?.('fake_door_account', 'よく行く場所')
              }
            >
              <span className={styles.mobileSavedIcon} aria-hidden="true">
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polygon points="12 3 14.9 8.9 21.4 9.8 16.7 14.4 17.8 20.8 12 17.8 6.2 20.8 7.3 14.4 2.6 9.8 9.1 8.9 12 3" />
                </svg>
              </span>
              <span className={styles.mobileSavedText}>
                <strong>お気に入り</strong>
                <small>場所を設定</small>
              </span>
            </button>

            <button
              type="button"
              className={styles.mobileSavedItem}
              onClick={() =>
                onOpenFakeDoor?.('fake_door_dock_saved', 'マイリスト')
              }
            >
              <span
                className={`${styles.mobileSavedIcon} ${styles.mobileSavedIconAccent}`}
                aria-hidden="true"
              >
                <svg
                  width="19"
                  height="19"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                >
                  <path d="M8 6h13M8 12h13M8 18h13" />
                  <circle
                    cx="4"
                    cy="6"
                    r="1.2"
                    fill="currentColor"
                    stroke="none"
                  />
                  <circle
                    cx="4"
                    cy="12"
                    r="1.2"
                    fill="currentColor"
                    stroke="none"
                  />
                  <circle
                    cx="4"
                    cy="18"
                    r="1.2"
                    fill="currentColor"
                    stroke="none"
                  />
                </svg>
              </span>
              <span className={styles.mobileSavedText}>
                <strong>マイリスト</strong>
                <small>ログインして作成</small>
              </span>
            </button>
          </div>

          <div className={styles.mobileSectionDivider} aria-hidden="true" />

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
                {searchHistory.length > 0 ? (
                  <button
                    type="button"
                    className={styles.mobileHistoryClear}
                    onClick={clearHistory}
                  >
                    履歴を消去
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.mobileHistoryInfo}
                    aria-label="検索履歴について"
                    onClick={() =>
                      onOpenFakeDoor?.('fake_door_account', '検索履歴の同期')
                    }
                  >
                    i
                  </button>
                )}
              </div>

              {searchHistory.length === 0 && (
                <button
                  type="button"
                  className={styles.mobileLoginPrompt}
                  onClick={() =>
                    onOpenFakeDoor?.(
                      'fake_door_account',
                      'ログインしてスポットを保存',
                    )
                  }
                >
                  <span className={styles.mobileRowIcon} aria-hidden="true">
                    <svg
                      width="19"
                      height="19"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="12" cy="8.5" r="3.5" />
                      <path d="M5.5 19.5a6.5 6.5 0 0 1 13 0" />
                    </svg>
                  </span>
                  <span className={styles.mobileRowText}>
                    <strong>ログインしてスポットを保存</strong>
                    <small>
                      お気に入りや検索履歴をアカウントに保存（近日公開）
                    </small>
                  </span>
                </button>
              )}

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
      )}

      {open && (
        <div
          className={`${styles.filterPanel} ${mobileSearchOpen ? styles.filterPanelMobileFull : ''}`}
          role="region"
          aria-label="こだわり条件メニュー"
        >
          <div className={styles.protoHeader}>
            <span className={styles.protoBadge}>
              掲載スポットはすべて無料対象（プロトタイプ版）
            </span>
          </div>

          <div className={styles.location}>
            <label>
              検索する地域
              <select value={area} onChange={(e) => chooseArea(e.target.value)}>
                {area === 'map' && <option value="map">地図の表示範囲</option>}
                {area === 'current' && <option value="current">現在地</option>}
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={styles.locate}
              onClick={() => geo.locate()}
              disabled={geo.pending}
            >
              {geo.pending ? '取得中…' : '現在地から探す'}
            </button>
          </div>

          {/* カテゴリと直線距離を席のタイプなどの上に配置 */}
          <div className={styles.filters}>
            <label>
              カテゴリ
              <select
                value={filters.category}
                onChange={(e) =>
                  setFilters({
                    ...filters,
                    category: e.target.value as Filters['category'],
                  })
                }
              >
                <option value="all">すべて</option>
                {Object.entries(categories).map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              直線距離
              <select
                value={filters.radius}
                onChange={(e) =>
                  setFilters({ ...filters, radius: Number(e.target.value) })
                }
              >
                {[500, 1000, 3000, 10000].map((r) => (
                  <option key={r} value={r}>
                    {r < 1000 ? `${r}m` : `${r / 1000}km`}以内
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* 1. 席のタイプ */}
          <MultiChoiceSection
            title="席のタイプ"
            options={SEATING_TYPE_OPTIONS}
            selected={seatingTypes}
            onClear={() =>
              setFilters({ ...filters, seatingType: 'all', seatingTypes: [] })
            }
            onToggle={(val) =>
              setFilters({
                ...filters,
                seatingType: 'all',
                seatingTypes: toggleMultiFilterOption(seatingTypes, val),
              })
            }
          />

          {/* 2. 机の有無 */}
          <MultiChoiceSection
            title="机の有無"
            options={DESK_LEVEL_OPTIONS}
            selected={deskLevels}
            onClear={() => setFilters({ ...filters, deskLevels: [] })}
            onToggle={(val) =>
              setFilters({
                ...filters,
                deskLevels: toggleMultiFilterOption(deskLevels, val),
              })
            }
          />

          {/* 3. 喫煙環境の有無 */}
          <MultiChoiceSection
            title="喫煙環境の有無"
            options={SMOKING_LEVEL_OPTIONS}
            selected={smokingLevels}
            onClear={() => setFilters({ ...filters, smokingLevels: [] })}
            onToggle={(val) =>
              setFilters({
                ...filters,
                smokingLevels: toggleMultiFilterOption(smokingLevels, val),
              })
            }
          />

          {/* 4. 屋内・屋根の有無 */}
          <MultiChoiceSection
            title="屋内・屋根の有無"
            options={ROOF_LEVEL_OPTIONS}
            selected={roofLevels}
            onClear={() => setFilters({ ...filters, roofLevels: [] })}
            onToggle={(val) =>
              setFilters({
                ...filters,
                roofLevels: toggleMultiFilterOption(roofLevels, val),
              })
            }
          />

          {/* 5. 料金区分 */}
          <MultiChoiceSection
            title="料金区分"
            options={COST_TIER_OPTIONS}
            selected={costTiers}
            onClear={() => setFilters({ ...filters, costTiers: [] })}
            onToggle={(val) =>
              setFilters({
                ...filters,
                costTiers: toggleMultiFilterOption(costTiers, val),
              })
            }
          />

          {/* 6. 空調の有無 */}
          <MultiChoiceSection
            title="空調の有無"
            options={AC_LEVEL_OPTIONS}
            selected={acLevels}
            onClear={() => setFilters({ ...filters, acLevels: [] })}
            onToggle={(val) =>
              setFilters({
                ...filters,
                acLevels: toggleMultiFilterOption(acLevels, val),
              })
            }
          />

          {/* 7. フリーWi-Fiの有無 */}
          <MultiChoiceSection
            title="フリーWi-Fiの有無"
            options={WIFI_LEVEL_OPTIONS}
            selected={wifiLevels}
            onClear={() => setFilters({ ...filters, wifiLevels: [] })}
            onToggle={(val) =>
              setFilters({
                ...filters,
                wifiLevels: toggleMultiFilterOption(wifiLevels, val),
              })
            }
          />

          {/* 8. 充電・電源の有無 */}
          <MultiChoiceSection
            title="充電・電源の有無"
            options={POWER_LEVEL_OPTIONS}
            selected={powerLevels}
            onClear={() => setFilters({ ...filters, powerLevels: [] })}
            onToggle={(val) =>
              setFilters({
                ...filters,
                powerLevels: toggleMultiFilterOption(powerLevels, val),
              })
            }
          />

          {/* 9. 座れる人数の目安 */}
          <MultiChoiceSection
            title="座れる人数の目安"
            options={SEAT_CAPACITY_OPTIONS}
            selected={seatCapacities}
            onClear={() => setFilters({ ...filters, seatCapacities: [] })}
            onToggle={(val) =>
              setFilters({
                ...filters,
                seatCapacities: toggleMultiFilterOption(seatCapacities, val),
              })
            }
          />

          {/* 10. 喫煙所の屋内／屋外 */}
          <MultiChoiceSection
            title="喫煙所の屋内／屋外"
            options={SMOKING_AREA_OPTIONS}
            selected={smokingAreas}
            onClear={() => setFilters({ ...filters, smokingAreas: [] })}
            onToggle={(val) =>
              setFilters({
                ...filters,
                smokingAreas: toggleMultiFilterOption(smokingAreas, val),
              })
            }
          />

          {/* 11. 滞在時間の目安 */}
          <MultiChoiceSection
            title="滞在時間の目安"
            options={STAY_DURATION_OPTIONS}
            selected={stayDurations}
            onClear={() => setFilters({ ...filters, stayDurations: [] })}
            onToggle={(val) =>
              setFilters({
                ...filters,
                stayDurations: toggleMultiFilterOption(stayDurations, val),
              })
            }
          />

          <div className={styles.sectionBlock}>
            <span className={styles.sectionTitle}>
              クイック設備・条件（複数選択可）
            </span>
            <div className={styles.chips} aria-label="こだわり設備">
              {QUICK_AMENITY_CHIPS.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  aria-pressed={Boolean(filters[chip.key])}
                  onClick={() => toggleQuickChip(chip.key)}
                >
                  {chip.detailLabel}
                </button>
              ))}
            </div>
          </div>

          {geo.message && (
            <p role="status" className={styles.message}>
              {geo.message}
            </p>
          )}

          <div className={styles.drawerFooter}>
            <button
              type="button"
              className={styles.resetButton}
              onClick={onResetFilters}
            >
              条件をリセット
            </button>
            <button
              type="button"
              className={styles.applyButton}
              onClick={() => {
                setOpen(false);
                setMobileSearchOpen(false);
                setSuggestionsOpen(false);
                onShowResults();
              }}
            >
              この条件で探す（{resultCount}件）
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
