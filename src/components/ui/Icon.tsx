/** 24×24 の線のアイコン（自前で描いたもの）。文字の横に置く飾りなので、読み上げには出さない */
const PATHS = {
  // 右へ曲がる矢印（経路）
  directions: 'M5 20v-7a3 3 0 0 1 3-3h11M15 6l4 4-4 4',
  bookmark: 'M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1Z',
  share:
    'M12 15V4M8 7.5 12 3.5l4 4M6 11.5H5a1 1 0 0 0-1 1V19a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-6.5a1 1 0 0 0-1-1h-1',
  list: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  expand: 'm6 15 6-6 6 6',
  collapse: 'm6 9 6 6 6-6',
  place:
    'M12 21s-6.5-5.8-6.5-10.8a6.5 6.5 0 1 1 13 0C18.5 15.2 12 21 12 21ZM12 12.4a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4Z',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM20 20l-4-4',
  // ワンタップ絞り込み
  yen: 'm6 4 6 8 6-8M12 12v8M7.5 12.5h9M7.5 16h9',
  smoking: 'M3 15h13v4H3zM19 15v4M22 15v4M19 12c0-3-4-2-4-5s1-3 1-3',
  roof: 'm3 11 9-7 9 7M6 9.5V20h12V9.5',
  toilet:
    'M7 6.5A1.7 1.7 0 1 0 7 3a1.7 1.7 0 0 0 0 3.5ZM17 6.5A1.7 1.7 0 1 0 17 3a1.7 1.7 0 0 0 0 3.5ZM5 9.5h4v5H8V21H6v-6.5H5zM16 9.5h2l2 6h-2V21h-2v-5.5h-2zM12 4v17',
  power: 'M13 3 5.5 13.5H11L10 21l8-11h-5.5z',
  desk: 'M3 8h18M5 8v11M19 8v11M13 8v5h6',
  vending: 'M6 3h12v18H6zM9 6.5h6v6H9zM9 16.5h6',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({
  name,
  size = 18,
  filled = false,
}: {
  name: IconName;
  size?: number;
  filled?: boolean;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
