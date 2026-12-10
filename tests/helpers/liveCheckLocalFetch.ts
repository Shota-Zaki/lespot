/**
 * tests/live-check-extra.test.ts が scripts/check-live.ts を子プロセスで動かすときに、
 * node の --import で先に読み込む。地図タイル（OpenFreeMap。外部）の URL を手元のモックサーバーの /tiles/ へ向け、
 * 127.0.0.1 以外への通信を止める（本番・外部のサービスを叩かないため）。
 */
const TILES = 'https://tiles.openfreemap.org/';
const local = process.env.LIVE_CHECK_TILES;
if (!local) throw new Error('LIVE_CHECK_TILES がありません');
const realFetch = globalThis.fetch;
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const target = url.startsWith(TILES)
    ? `${local}${url.slice(TILES.length)}`
    : url;
  if (!target.startsWith('http://127.0.0.1:'))
    return Promise.reject(new Error(`手元以外への通信: ${url}`));
  return realFetch(target, init);
}) as typeof fetch;
