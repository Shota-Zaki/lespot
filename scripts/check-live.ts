/**
 * 公開中のLeSpotを外から点検して、結果を日本語の表で表示する。
 *   npm run check:live
 *   LESPOT_BASE_URL=http://localhost:8787 npm run check:live   # 手元の cf:dev を点検するとき
 * GET だけを送り、管理キー・Cookie は使わない（LESPOT_ADMIN_TOKEN も読まない）。
 * FAIL の点検は2回までやり直し、回復したものは WARN（再試行で回復）にする。
 * FAIL が1つでもあれば終了コード1。WARN だけなら0。手順と判断は docs/OPERATIONS.md。
 */
import { existsSync, readFileSync } from 'node:fs';
import { formatLiveResults, runLiveChecks } from './live-check';
import { loadSpotDataset } from './spot-files';

const DEFAULT_BASE_URL = 'https://lespot.zakkolab.com';
const baseUrl = process.env.LESPOT_BASE_URL || DEFAULT_BASE_URL;

const distIndexHtml = existsSync('dist/index.html')
  ? readFileSync('dist/index.html', 'utf8')
  : undefined;

let localSpotCount: number | undefined;
try {
  localSpotCount = loadSpotDataset().spots.length;
} catch {
  console.log('! data/spots/ を読めないため、件数の比較を飛ばします');
}

console.log(`点検先：${baseUrl}`);
if (!distIndexHtml)
  console.log(
    '! dist/index.html がないため、手元のビルドとの比較を飛ばします（npm run build の後に実行すると比べます）',
  );

// FAIL の点検だけ、5秒後とその10秒後の2回までやり直す（反映の直後の一時的な失敗を見分けるため。docs/OPERATIONS.md）
const results = await runLiveChecks({
  baseUrl,
  fetch,
  distIndexHtml,
  localSpotCount,
  retry: { delaysMs: [5000, 10000] },
});

for (const line of formatLiveResults(results)) console.log(line);

const fails = results.filter((r) => r.level === 'FAIL').length;
if (fails > 0) {
  console.error(
    'FAIL があります。docs/OPERATIONS.md の「障害時の連絡・停止判断」を見てください。',
  );
  // process.exit(1) だと、Windows で接続失敗の後に libuv の Assertion で終了コード127になるため
  process.exitCode = 1;
}
