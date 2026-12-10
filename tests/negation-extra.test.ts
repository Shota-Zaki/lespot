import { describe, expect, it } from 'vitest';
import {
  getKeyBadges,
  getSpotAmenityTags,
  searchSpots,
  type Filters,
} from '../src/lib/search';
import { defaultFilters } from '../src/lib/config';
import type { Spot } from '../src/lib/validation';
import { spot } from './fixtures';

// 2026-12-08 テスト役の追加観点：トイレ・机・自販機の文の打ち消し（境界の書き方・組み合わせ・amenities との突き合わせ）
const today = '2026-10-21';
const DESK_LEVELS = ['yes', 'side_table', 'no'] as const;
type Desk = (typeof DESK_LEVELS)[number] | null;

const make = (facilities: string[], amenities?: Record<string, unknown>) =>
  ({ ...spot, facilities, ...(amenities ? { amenities } : {}) }) as Spot;

/** ワンタップ・設備タグ・「机の有無」を外から見た結果。3つがそろっていることも確かめる */
function observe(s: Spot) {
  const found = (filters: Partial<Filters>) =>
    searchSpots([s], s, { ...defaultFilters, ...filters }, today).length === 1;
  const tags = getSpotAmenityTags(s);
  const toilet = found({ toilet: true });
  const vendingMachine = found({ vendingMachine: true });
  const desk = found({ desk: true });
  const deskMatches = DESK_LEVELS.filter((lv) => found({ deskLevels: [lv] }));
  expect(tags.includes('トイレ')).toBe(toilet);
  expect(tags.includes('自販機')).toBe(vendingMachine);
  expect(tags.includes('机')).toBe(desk);
  expect(deskMatches.length).toBeLessThanOrEqual(1);
  expect(desk).toBe(
    deskMatches.includes('yes') || deskMatches.includes('side_table'),
  );
  // 複数の区分をまとめて選んだときも、1つの区分にしか一致しない
  expect(found({ deskLevels: [...DESK_LEVELS] })).toBe(deskMatches.length > 0);
  return { toilet, vendingMachine, desk: (deskMatches[0] ?? null) as Desk };
}

type Row = [
  facilities: string[],
  amenities: Record<string, unknown> | undefined,
  toilet: boolean,
  vendingMachine: boolean,
  desk: Desk,
];

describe('toilet, desk and vending machine: boundary wording (tester)', () => {
  it.each<Row>([
    // 打ち消しの書き方の違い
    [['トイレ無し'], undefined, false, false, null],
    [['トイレナシ'], undefined, false, false, null],
    [['トイレなしです'], undefined, false, false, null],
    [['トイレ×'], undefined, false, false, null],
    [['自販機×'], undefined, false, false, null],
    [['トイレはありません'], undefined, false, false, null],
    [['トイレ:なし'], undefined, false, false, null],
    [['化粧室なし'], undefined, false, false, null],
    [['自動販売機なし'], undefined, false, false, null],
    // 全角・半角・空白
    [['ﾄｲﾚなし'], undefined, false, false, null],
    [['ﾄｲﾚあり'], undefined, true, false, null],
    [['  トイレあり  '], undefined, true, false, null],
    [['トイレ　あり'], undefined, false, false, null],
    [['トイレ あり'], undefined, false, false, null],
    [['トイレあり', ''], undefined, true, false, null],
    // 修飾・数
    [['多目的トイレあり'], undefined, true, false, null],
    [['車いす対応トイレあり'], undefined, true, false, null],
    [['トイレ2か所'], undefined, true, false, null],
    [['自販機2台'], undefined, false, true, null],
    [['お手洗い'], undefined, true, false, null],
    // 決まった形にない修飾・注記は不明（「あり」にしない）
    [['男女別トイレ'], undefined, false, false, null],
    [['トイレットペーパーあり'], undefined, false, false, null],
    [['自販機（有料）'], undefined, false, false, null],
    [['自販機（24時間）'], undefined, false, false, null],
    [['トイレなし（現物未確認）'], undefined, false, false, null],
    [['トイレ（現物未確認）'], undefined, true, false, null],
    // 机：テーブル席・カウンター席・サイドテーブル
    [['テーブル席あり'], undefined, false, false, 'yes'],
    [['テーブル席なし'], undefined, false, false, 'no'],
    [['カウンター席'], undefined, false, false, null],
    [['カウンター'], undefined, false, false, null],
    [['小テーブルあり'], undefined, false, false, 'side_table'],
    [['小テーブルなし'], undefined, false, false, null],
    [['サイドテーブル'], undefined, false, false, 'side_table'],
    [['机2台'], undefined, false, false, 'yes'],
    [['屋根付きテーブル席'], undefined, false, false, null],
    [['テーブル席にコンセントあり'], undefined, false, false, null],
    // 複数行・複数の節
    [['トイレあり', '自販機なし', '机あり'], undefined, true, false, 'yes'],
    [['トイレあり・自販機なし'], undefined, true, false, null],
    [['自販機・トイレなし'], undefined, false, false, null],
    [['机なし', 'サイドテーブルあり'], undefined, false, false, null],
    [['机なし', 'サイドテーブルなし'], undefined, false, false, 'no'],
    [['お手洗いあり', 'トイレなし'], undefined, false, false, null],
    [['屋根あり', 'トイレなし'], undefined, false, false, null],
    [['電源なし', '机あり'], undefined, false, false, 'yes'],
    [['2階', '自販機'], undefined, false, false, null],
    [['屋根あり ※故障中', 'トイレあり'], undefined, false, false, null],
    [
      ['コンセントあり ※1時間100円', 'トイレあり'],
      undefined,
      false,
      false,
      null,
    ],
    [['ベンチ（背もたれあり）', 'トイレ'], undefined, true, false, null],
    [['OSM上のタグ：自販機'], undefined, false, true, null],
    // amenities と文
    [['トイレあり'], { toilet: true }, true, false, null],
    // 修正1周目で変更（変更前は true）：打ち消しが「トイレ」にもかかるかもしれない行は、指定値の「あり」も不明にする
    [['トイレ・自販機なし'], { toilet: true }, false, false, null],
    [['自販機なし'], { vendingMachine: false }, false, false, null],
    [['自販機あり'], { vendingMachine: false }, false, false, null],
    [['故障中'], { vendingMachine: false }, false, false, null],
    [['机あり'], { deskLevel: 'side_table' }, false, false, 'side_table'],
    [['サイドテーブルあり'], { deskLevel: 'no' }, false, false, null],
    [['サイドテーブルなし'], { deskLevel: 'no' }, false, false, 'no'],
    [['机なし'], { deskLevel: 'yes' }, false, false, null],
    [['机なし'], { deskLevel: 'side_table' }, false, false, null],
    [[], { deskLevel: 'side_table', desk: true }, false, false, 'side_table'],
    [[], { deskLevel: 'no', desk: true }, false, false, null],
    [[], { deskLevel: 'no', desk: false }, false, false, 'no'],
    [['故障中'], { deskLevel: 'yes' }, false, false, 'yes'],
    [['故障中'], { desk: false }, false, false, 'no'],
    [['机なし'], { desk: true }, false, false, null],
    [['テーブル席'], { desk: false }, false, false, null],
    [[], { toilet: false, desk: true }, false, false, 'yes'],
    [
      ['トイレなし', '自販機なし', '机なし'],
      { toilet: true, vendingMachine: true, desk: true },
      false,
      false,
      null,
    ],
  ])(
    '%j %j → toilet %s, vending %s, desk %s',
    (facilities, amenities, toilet, vendingMachine, desk) => {
      expect(observe(make(facilities, amenities))).toEqual({
        toilet,
        vendingMachine,
        desk,
      });
    },
  );

  it('keeps the three views in agreement for every pair of lines and amenity values', () => {
    const lines = [
      'トイレ',
      'トイレなし',
      'トイレ（故障中）',
      '自販機',
      '自販機なし',
      'トイレ・自販機なし',
      '机あり',
      '机なし',
      'サイドテーブルあり',
      'サイドテーブルなし',
      'テーブル席',
      '屋根あり',
      '電源なし',
      '故障中',
      'ベンチ3台',
    ];
    const amenities: (Record<string, unknown> | undefined)[] = [
      undefined,
      { toilet: true },
      { toilet: false },
      { vendingMachine: true },
      { vendingMachine: false },
      { desk: true },
      { desk: false },
      { deskLevel: 'yes' },
      { deskLevel: 'side_table' },
      { deskLevel: 'no' },
    ];
    for (const a of lines)
      for (const b of lines)
        for (const am of amenities) {
          const v = observe(make([a, b], am));
          // 文に「なし」しか無い項目は、ワンタップ・タグに「あり」と出ない
          const facilities = [a, b];
          if (
            am?.toilet !== true &&
            facilities.every((l) => !/^トイレ$/.test(l))
          )
            expect(v.toilet).toBe(false);
          if (
            am?.vendingMachine !== true &&
            facilities.every((l) => l !== '自販機')
          )
            expect(v.vendingMachine).toBe(false);
          if (
            am?.desk !== true &&
            am?.deskLevel !== 'yes' &&
            am?.deskLevel !== 'side_table' &&
            facilities.every(
              (l) =>
                l !== '机あり' &&
                l !== 'サイドテーブルあり' &&
                l !== 'テーブル席',
            )
          )
            expect(v.desk).not.toBe('yes');
        }
  });

  it('does not change the roof and power badges when a toilet, desk or vending line is added', () => {
    const label = (s: Spot, kind: string) =>
      getKeyBadges(s).find((b) => b.kind === kind)?.label;
    for (const extra of [
      'トイレなし',
      'トイレあり',
      '自販機なし',
      '机なし',
      'テーブル席',
      '多目的トイレ',
    ]) {
      const s = make(['屋根あり', '電源あり', extra]);
      expect([extra, label(s, 'roof'), label(s, 'power')]).toEqual([
        extra,
        '屋根あり',
        '電源あり',
      ]);
    }
    // 読めない行は今までどおり屋根・電源も「？」
    const unclear = make(['屋根あり', '電源あり', 'トイレ（故障中）']);
    expect(label(unclear, 'roof')).toBe('屋根？');
    expect(label(unclear, 'power')).toBe('電源？');
  });
});

// 修正1周目の決定（2026-12-08）：「は・が・も」とコロン付きを読む、肯定の語尾が無い節の後ろの打ち消し、
// 指定値の「あり」と注記付きの行。抜け道（有料・故障中・不可・2階）が「あり」にならないこと
describe('toilet, desk and vending machine: particles, colons and remarks (tester, round 2)', () => {
  it.each<Row>([
    [['トイレ：あり'], undefined, true, false, null],
    [['トイレ:あり'], undefined, true, false, null],
    [['トイレは:あり'], undefined, true, false, null],
    [['自販機があります'], undefined, false, true, null],
    [['サイドテーブルはあり'], undefined, false, false, 'side_table'],
    [['トイレはなし'], undefined, false, false, null],
    [['トイレはありません'], undefined, false, false, null],
    [['机はありません'], undefined, false, false, 'no'],
    [['テーブルはなし'], undefined, false, false, 'no'],
    [['サイドテーブルはなし'], undefined, false, false, null],
    // 読まない書き方（不明のまま）
    [['トイレ×'], undefined, false, false, null],
    [['トイレは不可'], undefined, false, false, null],
    [['トイレは2階'], undefined, false, false, null],
    [['トイレは有料'], undefined, false, false, null],
    [['トイレは無料'], undefined, false, false, null],
    [['トイレはあり（故障中）'], undefined, false, false, null],
    [['トイレはあり。故障中'], undefined, false, false, null],
    [['トイレはあるが故障中'], undefined, false, false, null],
    [['トイレはあり（現物未確認）'], undefined, true, false, null],
    // 肯定の語尾が無い節の後ろの打ち消し
    [['多目的トイレ・自販機なし'], undefined, false, false, null],
    [['トイレ3か所・自販機なし'], undefined, false, false, null],
    [['トイレはあり・自販機なし'], undefined, true, false, null],
    [['トイレ・自販機'], undefined, true, true, null],
    // 指定値の「あり」と、その項目の注記付きの行
    [['トイレ（故障中）'], { toilet: true }, false, false, null],
    [['トイレは2階'], { toilet: true }, false, false, null],
    [['自販機（有料）'], { vendingMachine: true }, false, false, null],
    [['多目的トイレ・自販機なし'], { toilet: true }, false, false, null],
    [['机（故障中）'], { desk: true }, false, false, null],
    [['机（故障中）'], { deskLevel: 'side_table' }, false, false, null],
    // 指定値の「なし」は変えない。どの項目の語も含まない読めない行は指定値を変えない
    [['机（故障中）'], { deskLevel: 'no' }, false, false, 'no'],
    [['ロッカー'], { toilet: true }, true, false, null],
  ])(
    '%j %j → toilet %s, vending %s, desk %s',
    (facilities, amenities, toilet, vendingMachine, desk) => {
      expect(observe(make(facilities, amenities))).toEqual({
        toilet,
        vendingMachine,
        desk,
      });
    },
  );

  it('keeps the roof and power badges next to the particle forms, but not next to remarks', () => {
    const labels = (s: Spot) =>
      ['roof', 'power'].map(
        (kind) => getKeyBadges(s).find((b) => b.kind === kind)?.label,
      );
    for (const extra of ['トイレ:あり', 'トイレはなし', '机はありません'])
      expect([extra, ...labels(make(['屋根あり', '電源あり', extra]))]).toEqual(
        [extra, '屋根あり', '電源あり'],
      );
    for (const extra of [
      'トイレは有料',
      'トイレはあり（故障中）',
      'トイレ×',
      'トイレは不可',
    ])
      expect([extra, ...labels(make(['屋根あり', '電源あり', extra]))]).toEqual(
        [extra, '屋根？', '電源？'],
      );
  });
});
