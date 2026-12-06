/**
 * 地図の初回表示を早めるための <link> タグを作る（I-19）。vite.config.ts のプラグインが
 * ビルド時に index.html だけへ入れる（admin.html には入れない）。
 *
 * - preconnect：地図のスタイル（public/map-style.json）が使うタイルの配信元へ、先に接続しておく。
 *   外部の配信元は MAP_TILE_ORIGIN だけに限る（CSP の connect-src と同じ）。
 *
 * 地図チャンクの modulepreload とスタイル・TileJSON の preload は、2026-12-06 の計測で
 * 操作できるまでの時間が悪くなる、または効果が無かったため入れていない
 * （docs/worklog/2026-12-06-zaki-map-performance.md）。
 *
 * スタイルを `npm run map:style` で作り直したときも、ビルドのたびにこの関数が読み直すので追従する。
 */

/** 地図のタイル・スプライト・フォントの配信元（OpenFreeMap） */
export const MAP_TILE_ORIGIN = 'https://tiles.openfreemap.org';

export interface LinkTag {
  tag: 'link';
  attrs: Record<string, string | true>;
}

function stringsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value))
    return value.filter((v): v is string => typeof v === 'string');
  return [];
}

/** スタイルの中の外部 URL（source の url・tiles、sprite、glyphs）のオリジン */
export function styleOrigins(style: unknown): string[] {
  if (!style || typeof style !== 'object') return [];
  const s = style as {
    sources?: Record<string, { url?: unknown; tiles?: unknown }>;
    sprite?: unknown;
    glyphs?: unknown;
  };
  const urls: string[] = [...stringsOf(s.sprite), ...stringsOf(s.glyphs)];
  for (const source of Object.values(s.sources ?? {})) {
    if (!source || typeof source !== 'object') continue;
    urls.push(...stringsOf(source.url), ...stringsOf(source.tiles));
  }
  const origins = new Set<string>();
  for (const url of urls) {
    try {
      // glyphs の {fontstack} などのテンプレートがあっても、オリジンは取れる
      const origin = new URL(url).origin;
      if (origin !== 'null') origins.add(origin);
    } catch {
      // 相対 URL などは外部の配信元ではないので扱わない
    }
  }
  return [...origins];
}

/** index.html に入れるタグ。外部オリジンは MAP_TILE_ORIGIN だけで、スタイルが使っているときだけ出す */
export function mapPreloadTags(style: unknown): LinkTag[] {
  if (!styleOrigins(style).includes(MAP_TILE_ORIGIN)) return [];
  // タイルは fetch（CORS・Cookie なし）で取るので、crossorigin 付きの接続を用意する
  return [
    {
      tag: 'link',
      attrs: { rel: 'preconnect', href: MAP_TILE_ORIGIN, crossorigin: true },
    },
  ];
}
