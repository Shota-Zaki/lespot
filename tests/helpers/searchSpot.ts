import { searchSpots, type Filters } from '../../src/lib/search';
import { defaultFilters } from '../../src/lib/config';
import type { Spot } from '../../src/lib/validation';
import { spot } from '../fixtures';

/** fixture の spot を、休憩所・条件なし・指定の facilities にしたもの（extra で上書きできる） */
export const make = (
  facilities: string[],
  extra: Partial<Spot> & { amenities?: Record<string, unknown> } = {},
) =>
  ({
    ...spot,
    category: 'rest',
    conditions: '',
    facilities,
    ...extra,
  }) as Spot;

/** today の日付で、既定の検索条件に filters を重ねて検索したとき s が見つかるか */
export const found = (s: Spot, filters: Partial<Filters>, today: string) =>
  searchSpots([s], s, { ...defaultFilters, ...filters }, today).length === 1;
