import { describe, expect, it } from 'vitest';
import { defaultFilters } from '../src/lib/config';
import { isDefaultFilters, type Filters } from '../src/lib/search';

const base = (): Filters => ({ ...defaultFilters });

/** 既定から1項目だけ変えた絞り込み（22項目）。どれも「既定ではない」 */
const changedOne: [string, Partial<Filters>][] = [
  ['query', { query: 'ベンチ' }],
  ['category', { category: 'rest' }],
  ['radius', { radius: 1000 }],
  ['freeOnly', { freeOnly: true }],
  ['smokingSpace', { smokingSpace: true }],
  ['indoor', { indoor: true }],
  ['toilet', { toilet: true }],
  ['power', { power: true }],
  ['desk', { desk: true }],
  ['seatingType', { seatingType: 'bench' }],
  ['vendingMachine', { vendingMachine: true }],
  ['seatingTypes', { seatingTypes: ['bench'] }],
  ['deskLevels', { deskLevels: ['yes'] }],
  ['roofLevels', { roofLevels: ['indoor'] }],
  ['smokingLevels', { smokingLevels: ['no_smoking'] }],
  ['costTiers', { costTiers: ['free'] }],
  ['acLevels', { acLevels: ['strong'] }],
  ['wifiLevels', { wifiLevels: ['yes'] }],
  ['powerLevels', { powerLevels: ['outlet'] }],
  ['seatCapacities', { seatCapacities: ['1-2'] }],
  ['smokingAreas', { smokingAreas: ['indoor'] }],
  ['stayDurations', { stayDurations: ['short_15m'] }],
];

const optionalKeys = [
  'freeOnly',
  'smokingSpace',
  'seatingTypes',
  'deskLevels',
  'roofLevels',
  'smokingLevels',
  'costTiers',
  'acLevels',
  'wifiLevels',
  'powerLevels',
  'seatCapacities',
  'smokingAreas',
  'stayDurations',
] as const;

describe('isDefaultFilters', () => {
  it('既定の絞り込みなら true', () => {
    expect(isDefaultFilters(base())).toBe(true);
    expect(isDefaultFilters(defaultFilters)).toBe(true);
  });

  it('22項目をすべて確かめている', () => {
    expect(changedOne.map(([key]) => key).sort()).toEqual(
      Object.keys(defaultFilters).sort(),
    );
  });

  it.each(changedOne)('%s だけを変えると false', (_key, change) => {
    expect(isDefaultFilters({ ...base(), ...change })).toBe(false);
  });

  it.each(optionalKeys)('%s が undefined なら既定として扱う', (key) => {
    const filters: Filters = { ...base() };
    delete filters[key];
    expect(isDefaultFilters(filters)).toBe(true);
  });

  it('freeOnly・smokingSpace と配列の条件をすべて undefined にしても true', () => {
    const filters: Filters = { ...base() };
    for (const key of optionalKeys) delete filters[key];
    expect(isDefaultFilters(filters)).toBe(true);
  });

  it('空の配列は既定として扱う', () => {
    expect(isDefaultFilters({ ...base(), costTiers: [], roofLevels: [] })).toBe(
      true,
    );
  });

  it('検索語は trim しない（空白だけでも既定ではない）', () => {
    expect(isDefaultFilters({ ...base(), query: ' ' })).toBe(false);
  });

  it('引数のオブジェクトを書き換えない', () => {
    const filters: Filters = { ...base(), costTiers: ['free'], query: 'x' };
    const before = structuredClone(filters);
    isDefaultFilters(filters);
    expect(filters).toEqual(before);
  });
});
