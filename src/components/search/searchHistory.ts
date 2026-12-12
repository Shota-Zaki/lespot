// 検索履歴（localStorage の lespot.searchHistory.v1）の読み書き。
export interface SearchHistoryItem {
  id: string;
  label: string;
  sublabel: string;
  spotId?: string;
}

export const SEARCH_HISTORY_KEY = 'lespot.searchHistory.v1';

export function loadSearchHistory(): SearchHistoryItem[] {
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

export function saveSearchHistory(items: SearchHistoryItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

/** 履歴の先頭に1件足す（同じ id の古い行は除き、12件まで）。元の配列は変えない */
export function addSearchHistoryItem(
  prev: SearchHistoryItem[],
  entry: SearchHistoryItem,
): SearchHistoryItem[] {
  return [entry, ...prev.filter((item) => item.id !== entry.id)].slice(0, 12);
}
