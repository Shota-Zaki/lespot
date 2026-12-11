import { isFresh, type Spot, type SpotCategory } from './validation';

export type PinGenre = SpotCategory | 'stale';

/**
 * ピンの中の白い記号。24×24 の座標で、fill は塗り、stroke は線（太さは CSS）で描く。
 * 地図のピン（MapView）と凡例（PinLegend）が同じデータから描く。
 */
export interface PinGlyph {
  fill?: string;
  stroke?: string;
}

export interface PinTheme {
  id: PinGenre;
  label: string;
  description: string;
  /** 色は CSS のトークン（tokens.css の --pin-<genre>）が正本。ここには持たない */
  glyph: PinGlyph;
}

/**
 * ピンはカテゴリで記号と色を変える（要件書v3 3章、2026-12-11 オーナー決定：地図にスポット名は出さない）。
 * 確認期限切れのスポットはカテゴリに関係なく「要確認」の灰色の「？」にする。
 */
export const PIN_THEMES: Record<PinGenre, PinTheme> = {
  rest: {
    id: 'rest',
    label: 'ベンチ・休憩スペース',
    description: '座って休める場所',
    // ベンチ：背もたれの板・座面・2本の脚（線だけで描くと鳥居に見えるため、板は塗りにする）
    glyph: {
      fill: 'M5.5 3.5h13A1.5 1.5 0 0 1 20 5v5H4V5a1.5 1.5 0 0 1 1.5-1.5ZM2 12h20v3.5H2zM4 15.5h3V21H4zM17 15.5h3V21h-3z',
    },
  },
  smoking: {
    id: 'smoking',
    label: '喫煙所',
    description: '喫煙所',
    // たばこ：横長の棒と先端、上に煙
    glyph: {
      fill: 'M1.5 15h15v4.5h-15zM18 15h4.5v4.5H18z',
      stroke:
        'M15 11.5c0-1.8 2-1.8 2-3.6S15 6.1 15 4.3M19.5 11.5c0-1.8 2-1.8 2-3.6s-2-1.8-2-3.6',
    },
  },
  toilet: {
    id: 'toilet',
    label: 'トイレ',
    description: 'トイレ',
    // 人の形2つ（左が男性、右が女性）と仕切り
    glyph: {
      fill: 'M6.5 1.5a2.4 2.4 0 1 1 0 4.8 2.4 2.4 0 0 1 0-4.8ZM3.5 7.5h6v7.5H8.4v7.5H4.6V15H3.5zM17.5 1.5a2.4 2.4 0 1 1 0 4.8 2.4 2.4 0 0 1 0-4.8ZM15.5 7.5h4l3 9h-2.6v6h-4.8v-6h-2.6z',
      stroke: 'M12 2v20',
    },
  },
  charging: {
    id: 'charging',
    label: '充電スポット',
    description: 'スマートフォンなどを充電できる場所',
    // 稲妻
    glyph: { fill: 'M14.5 1 4.5 13.5h6.2L9 23l10.5-13h-6.3L15.5 1z' },
  },
  cafe: {
    id: 'cafe',
    label: 'カフェ',
    description: 'カフェ・飲食を伴う休憩場所',
    // 取っ手のあるカップと湯気
    glyph: {
      fill: 'M2.5 9.5h14v5.5a5.5 5.5 0 0 1-5.5 5.5H8a5.5 5.5 0 0 1-5.5-5.5z',
      stroke: 'M16.5 11h1.8a2.9 2.9 0 0 1 0 5.8h-2.3M7 2.5v4M12 2.5v4',
    },
  },
  stale: {
    id: 'stale',
    label: '要確認',
    description: '確認期限が切れているスポット',
    // 「？」
    glyph: {
      fill: 'M12 17.8a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z',
      stroke: 'M7.8 8a4.2 4.2 0 1 1 6.3 3.6c-1.3.8-2.1 1.6-2.1 3.2v.6',
    },
  },
};

/** 表示する順（凡例の並び） */
export const PIN_GENRES: readonly PinGenre[] = [
  'rest',
  'smoking',
  'toilet',
  'charging',
  'cafe',
  'stale',
];

/**
 * ピンの形（36×42 の座標）。白いしずく形の外形と、種類の色の内側の丸。
 * 記号（24×24）は内側の丸の中に 15px 角で置く（PIN_GLYPH_TRANSFORM）。
 */
export const PIN_OUTER_PATH =
  'M18 1.5C9.4 1.5 2.5 8.4 2.5 17c0 6.8 4.5 12.8 10.6 18.6 1.4 1.3 2.5 2.7 3.2 3.4a2.4 2.4 0 0 0 3.4 0c.7-.7 1.8-2.1 3.2-3.4C29 29.8 33.5 23.8 33.5 17 33.5 8.4 26.6 1.5 18 1.5Z';
export const PIN_INNER_CIRCLE = { cx: 18, cy: 17, r: 11.4 } as const;
export const PIN_GLYPH_TRANSFORM = 'translate(10.5 9.5) scale(0.625)';

export function resolvePinGenre(spot: Spot, today: string): PinGenre {
  return isFresh(spot, today) ? spot.category : 'stale';
}
