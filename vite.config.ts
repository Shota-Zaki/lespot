import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { mapPreloadTags } from './scripts/mapPreload.ts';

/**
 * 地図の初回表示を早めるタグを index.html だけに入れる（I-19、scripts/mapPreload.ts）。
 * スタイルはビルドのたびに public/map-style.json から読み直す。
 */
function mapPreload(): Plugin {
  let publicDir = '';
  return {
    name: 'lespot-map-preload',
    apply: 'build',
    // 起動した場所に関係なく、設定の publicDir（既定は root/public）から読む
    configResolved(config) {
      publicDir = config.publicDir;
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        if (ctx.path !== '/index.html') return;
        const style: unknown = JSON.parse(
          readFileSync(join(publicDir, 'map-style.json'), 'utf8'),
        );
        return mapPreloadTags(style).map((tag) => ({
          ...tag,
          injectTo: 'head' as const,
        }));
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), mapPreload()],
  server: { host: '0.0.0.0', port: 3000, allowedHosts: true },
  build: {
    rollupOptions: {
      input: { main: 'index.html', admin: 'admin.html' },
      output: {
        // maplibre を地図の画面のコードと別のファイルにする。アプリを直してデプロイしても
        // maplibre のファイル名（内容のハッシュ）は変わらず、再訪ではキャッシュから読める
        codeSplitting: {
          groups: [{ name: 'maplibre', test: /node_modules[\\/]maplibre-gl/ }],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}'],
  },
});
