import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SEARCH_HISTORY_KEY,
  addSearchHistoryItem,
  loadSearchHistory,
  saveSearchHistory,
  type SearchHistoryItem,
} from '../src/components/search/searchHistory';

// 検索履歴の読み書き（src/components/search/searchHistory.ts）。
// キーと保存する JSON の形は、分割前の SearchControls.tsx と同じであることを確かめる。

function item(n: number, spotId?: string): SearchHistoryItem {
  return spotId
    ? { id: `spot:${spotId}`, label: `場所${n}`, sublabel: `住所${n}`, spotId }
    : { id: `kw:語${n}`, label: `語${n}`, sublabel: 'キーワード検索' };
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('キーと保存する形', () => {
  it('キーは lespot.searchHistory.v1', () => {
    expect(SEARCH_HISTORY_KEY).toBe('lespot.searchHistory.v1');
  });

  it('分割前の形で書かれた JSON をそのまま読める', () => {
    const stored = [
      {
        id: 'spot:sample-01',
        label: '見本のベンチ',
        sublabel: '駅の北口',
        spotId: 'sample-01',
      },
      { id: 'kw:ベンチ', label: 'ベンチ', sublabel: 'キーワード検索' },
    ];
    window.localStorage.setItem(
      'lespot.searchHistory.v1',
      JSON.stringify(stored),
    );
    expect(loadSearchHistory()).toEqual(stored);
  });

  it('書く JSON は配列をそのまま JSON.stringify した形', () => {
    const items = [item(1, 'sample-01'), item(2)];
    saveSearchHistory(items);
    const raw = window.localStorage.getItem('lespot.searchHistory.v1');
    expect(raw).toBe(JSON.stringify(items));
    expect(JSON.parse(raw!)).toEqual([
      {
        id: 'spot:sample-01',
        label: '場所1',
        sublabel: '住所1',
        spotId: 'sample-01',
      },
      { id: 'kw:語2', label: '語2', sublabel: 'キーワード検索' },
    ]);
  });

  it('空の配列を書くと "[]" になる（履歴を消去）', () => {
    saveSearchHistory([item(1)]);
    saveSearchHistory([]);
    expect(window.localStorage.getItem(SEARCH_HISTORY_KEY)).toBe('[]');
    expect(loadSearchHistory()).toEqual([]);
  });
});

describe('loadSearchHistory', () => {
  it('何も無いときは空', () => {
    expect(loadSearchHistory()).toEqual([]);
  });

  it('壊れた JSON は空として扱う', () => {
    window.localStorage.setItem(SEARCH_HISTORY_KEY, '{not json');
    expect(loadSearchHistory()).toEqual([]);
  });

  it('配列でない値は空として扱う', () => {
    window.localStorage.setItem(SEARCH_HISTORY_KEY, '{"id":"kw:a"}');
    expect(loadSearchHistory()).toEqual([]);
  });

  it('id・label・sublabel が文字でない行は捨てる', () => {
    const good = item(1);
    window.localStorage.setItem(
      SEARCH_HISTORY_KEY,
      JSON.stringify([
        null,
        'kw:a',
        { id: 1, label: 'a', sublabel: 'b' },
        { id: 'kw:b', label: 'b' },
        { id: 'kw:c', label: 'c', sublabel: null },
        good,
      ]),
    );
    expect(loadSearchHistory()).toEqual([good]);
  });

  it('読むのは先頭の8件まで', () => {
    const items = Array.from({ length: 12 }, (_, i) => item(i + 1));
    window.localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(items));
    expect(loadSearchHistory()).toEqual(items.slice(0, 8));
  });

  it('localStorage を読めないときは空', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(loadSearchHistory()).toEqual([]);
  });
});

describe('saveSearchHistory', () => {
  it('書けないとき（容量超えなど）は例外を出さない', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => saveSearchHistory([item(1)])).not.toThrow();
  });
});

describe('addSearchHistoryItem', () => {
  it('新しい行を先頭に置く', () => {
    expect(addSearchHistoryItem([item(1), item(2)], item(3))).toEqual([
      item(3),
      item(1),
      item(2),
    ]);
  });

  it('同じ id の古い行を除いて先頭に移す', () => {
    const renewed = { ...item(2), sublabel: '新しい説明' };
    expect(addSearchHistoryItem([item(1), item(2), item(3)], renewed)).toEqual([
      renewed,
      item(1),
      item(3),
    ]);
  });

  it('12件までにする', () => {
    const prev = Array.from({ length: 12 }, (_, i) => item(i + 1));
    const next = addSearchHistoryItem(prev, item(99));
    expect(next).toHaveLength(12);
    expect(next[0]).toEqual(item(99));
    expect(next[11]).toEqual(item(11));
  });

  it('元の配列を書き換えない', () => {
    const prev = [item(1), item(2)];
    const before = structuredClone(prev);
    addSearchHistoryItem(prev, item(1));
    expect(prev).toEqual(before);
  });
});
