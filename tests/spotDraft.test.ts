import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  amenityChoiceValue,
  blank,
  draftFromSpot,
  normalizeDraftForSave,
  withAmenityBoolean,
  withPhotoRowAdded,
  withPhotoRowRemoved,
  withPhotoRowUpdated,
  withSeatingType,
} from '../src/admin/spotDraft';
import type { Spot } from '../src/lib/validation';

// 管理画面の下書きの純粋な関数。どれも引数のオブジェクトを書き換えないことも確かめる。

function spot(overrides: Partial<Spot> = {}): Spot {
  return {
    id: 'sample-01',
    name: '見本のベンチ',
    category: 'rest',
    cost: 'free',
    lat: 35.17,
    lon: 136.9,
    address: '名古屋市中区栄3',
    conditions: '無料で休憩できる',
    facilities: ['屋根あり'],
    sourceUrl: 'https://example.com/source',
    sourceLabel: '見本の出典',
    rights: '見本の利用根拠',
    verifiedAt: '2026-12-01',
    validUntil: '2027-06-01',
    published: true,
    fixture: false,
    ...overrides,
  };
}

/** fn を呼ぶ前後で、引数が書き換わっていないことを確かめて結果を返す */
function unchanged<T>(input: T, fn: (value: T) => Spot): Spot {
  const snapshot = structuredClone(input);
  const result = fn(input);
  expect(input).toEqual(snapshot);
  return result;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('amenityChoiceValue', () => {
  it('true は yes、false は no、未確認は空', () => {
    expect(amenityChoiceValue(true)).toBe('yes');
    expect(amenityChoiceValue(false)).toBe('no');
    expect(amenityChoiceValue(undefined)).toBe('');
  });
});

describe('blank', () => {
  it('確認日・確認期限は今日で、設備の真偽値は未確認（キーなし）で始まる', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-12T03:00:00Z'));
    const draft = blank();
    expect(draft.verifiedAt).toBe('2026-12-12');
    expect(draft.validUntil).toBe('2026-12-12');
    expect(draft.amenities).toEqual({ seatingTypes: [] });
    expect(draft.photos).toEqual([]);
    expect(draft.published).toBe(true);
    expect(draft.fixture).toBe(false);
  });

  it('呼ぶたびに新しいオブジェクトを返す', () => {
    const a = blank();
    const b = blank();
    expect(a).not.toBe(b);
    expect(a.amenities).not.toBe(b.amenities);
    expect(a.photos).not.toBe(b.photos);
  });
});

describe('normalizeDraftForSave', () => {
  it('文字列の前後の空白を除き、空の写真・未確認の設備・空の任意項目を落とす', () => {
    const input = spot({
      id: ' sample-01 ',
      name: ' 見本のベンチ ',
      accessNote: '  ',
      seatDetail: ' 約9席 ',
      photos: [
        { url: ' /photos/a.jpg ', caption: ' 前から ', role: 'spot' },
        { url: '  ', caption: '空', role: 'extra' },
      ],
      amenities: { indoor: false, seatingTypes: [], powerLevels: [] },
    });
    const result = unchanged(input, normalizeDraftForSave);
    expect(result.id).toBe('sample-01');
    expect(result.name).toBe('見本のベンチ');
    expect(result).not.toHaveProperty('accessNote');
    expect(result.seatDetail).toBe('約9席');
    expect(result.photos).toEqual([
      { url: '/photos/a.jpg', caption: '前から', role: 'spot' },
    ]);
    expect(result.amenities).toEqual({ indoor: false });
    expect(result.fixture).toBe(false);
  });

  it('喫煙所でないときは smokingArea を保存しない', () => {
    expect(
      normalizeDraftForSave(spot({ smokingArea: 'indoor' })),
    ).not.toHaveProperty('smokingArea');
    expect(
      normalizeDraftForSave(
        spot({ category: 'smoking', smokingArea: 'indoor' }),
      ).smokingArea,
    ).toBe('indoor');
  });

  it('設備のキーが1つも残らないときは amenities ごと外す', () => {
    expect(
      normalizeDraftForSave(spot({ amenities: { seatingTypes: [] } })),
    ).not.toHaveProperty('amenities');
  });
});

describe('withAmenityBoolean', () => {
  it('値を入れる・未確認（undefined）ならキーごと外す', () => {
    const input = spot({ amenities: { toilet: true, roofLevel: 'roofed' } });
    const yes = unchanged(input, (s) => withAmenityBoolean(s, 'power', true));
    expect(yes.amenities).toEqual({
      toilet: true,
      roofLevel: 'roofed',
      power: true,
    });
    const cleared = unchanged(input, (s) =>
      withAmenityBoolean(s, 'toilet', undefined),
    );
    expect(cleared.amenities).toEqual({ roofLevel: 'roofed' });
    expect(cleared.amenities).not.toHaveProperty('toilet');
  });

  it('amenities が無い下書きにも入れられる', () => {
    const result = unchanged(spot(), (s) =>
      withAmenityBoolean(s, 'desk', false),
    );
    expect(result.amenities).toEqual({ desk: false });
  });
});

describe('withSeatingType', () => {
  it('チェックで足し、すでにあれば同じ並びのまま、外すと除く', () => {
    const input = spot({ amenities: { seatingTypes: ['bench'] } });
    const added = unchanged(input, (s) => withSeatingType(s, 'sofa', true));
    expect(added.amenities?.seatingTypes).toEqual(['bench', 'sofa']);
    const again = unchanged(input, (s) => withSeatingType(s, 'bench', true));
    expect(again.amenities?.seatingTypes).toEqual(['bench']);
    const removed = unchanged(input, (s) => withSeatingType(s, 'bench', false));
    expect(removed.amenities?.seatingTypes).toEqual([]);
  });
});

describe('写真の行', () => {
  it('追加：1枚目は場所、2枚目は目印、3枚目からは追加写真', () => {
    const first = unchanged(spot(), withPhotoRowAdded);
    expect(first.photos).toEqual([{ url: '', role: 'spot', caption: '' }]);
    const second = unchanged(first, withPhotoRowAdded);
    expect(second.photos?.[1]?.role).toBe('landmark');
    const third = unchanged(second, withPhotoRowAdded);
    expect(third.photos?.[2]?.role).toBe('extra');
  });

  it('追加：10枚あるときは同じ下書きを返す', () => {
    const full = spot({
      photos: Array.from({ length: 10 }, (_, i) => ({
        url: `/photos/${i}.jpg`,
      })),
    });
    expect(unchanged(full, withPhotoRowAdded)).toBe(full);
  });

  it('更新：指定した行だけを書き換える', () => {
    const input = spot({
      photos: [{ url: '/photos/a.jpg' }, { url: '/photos/b.jpg' }],
    });
    const result = unchanged(input, (s) =>
      withPhotoRowUpdated(s, 1, { caption: '横から' }),
    );
    expect(result.photos).toEqual([
      { url: '/photos/a.jpg' },
      { url: '/photos/b.jpg', caption: '横から' },
    ]);
  });

  it('削除：指定した行だけを除く', () => {
    const input = spot({
      photos: [{ url: '/photos/a.jpg' }, { url: '/photos/b.jpg' }],
    });
    const result = unchanged(input, (s) => withPhotoRowRemoved(s, 0));
    expect(result.photos).toEqual([{ url: '/photos/b.jpg' }]);
  });
});

describe('draftFromSpot', () => {
  it('amenities のキーをすべて残し、写真が無いときは空の配列にする', () => {
    const input = spot({
      amenities: { indoor: true, roofLevel: 'indoor', powerLevels: ['outlet'] },
    });
    const result = unchanged(input, draftFromSpot);
    expect(result.amenities).toEqual(input.amenities);
    expect(result.photos).toEqual([]);
  });

  it('amenities と写真は複製で、元のスポットと共有しない', () => {
    const input = spot({
      amenities: { toilet: true },
      photos: [{ url: '/photos/a.jpg', role: 'spot' }],
    });
    const result = unchanged(input, draftFromSpot);
    expect(result.amenities).not.toBe(input.amenities);
    expect(result.photos).not.toBe(input.photos);
    expect(result.photos?.[0]).not.toBe(input.photos?.[0]);
    expect(result.photos).toEqual(input.photos);
  });

  it('amenities が無いスポットは undefined のまま', () => {
    expect(draftFromSpot(spot()).amenities).toBeUndefined();
  });
});
