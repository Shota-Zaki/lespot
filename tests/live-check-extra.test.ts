// @vitest-environment node
// 2026-12-08（テスト役）：稼働点検の再試行を、手元の本物の HTTP サーバー（node:http）と本物の fetch で確かめる。
// 本番・外部には通信しない（地図タイルの TileJSON も手元のサーバーへ向ける）。
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PROTECTED_PATHS,
  MAP_STYLE_PATH,
  RECOVERED,
  TILE_JSON_URL,
  formatLiveResults,
  mainScriptPath,
  runLiveChecks,
  type LiveResult,
} from '../scripts/live-check';
import { loadSpotDataset } from '../scripts/spot-files';

const ROOT = resolve(__dirname, '..');
const DIST = resolve(ROOT, 'dist/index.html');
// 手元の dist があれば、その JS 名で配信する（check-live.ts の「手元のビルドとの一致」を OK にするため）
const SCRIPT =
  (existsSync(DIST) && mainScriptPath(readFileSync(DIST, 'utf8'))) ||
  '/assets/main-AAA111.js';
// 外部（OpenFreeMap）の URL。通信の前に手元のサーバーの /tiles/ へ向け直す
const TILES = 'https://tiles.openfreemap.org/';
const SPRITE = `${TILES}sprites/ofm_test/ofm`;
const OLD_SCRIPT = '/assets/main-OLD000.js';
const DATASET = loadSpotDataset();
// 実データの最新の確認日を「今日」にする（固定日だと、それより後に確認したスポットが未来の日付として FAIL になる）
const TODAY = DATASET.spots.reduce(
  (latest, spot) => (spot.verifiedAt > latest ? spot.verifiedAt : latest),
  '',
);

const SECURITY_HEADERS = {
  'content-type': 'text/html',
  'content-security-policy': "default-src 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'geolocation=(self)',
  'strict-transport-security': 'max-age=31536000',
};
const page = (script: string) =>
  `<!doctype html><html><head><script type="module" crossorigin src="${script}"></script></head><body></body></html>`;
const ADMIN_PAGE =
  '<!doctype html><html><head><title>LeSpot 管理画面</title><script type="module" crossorigin src="/assets/admin-CCC333.js"></script></head><body></body></html>';

interface Hit {
  method: string;
  path: string;
  at: number;
  cookie?: string;
  authorization?: string;
  contentLength?: string;
}
/** n回目（1から）の呼び出しに返す応答を差し替える。undefined なら正常な応答。'hang' は応答しない */
type Override = (
  n: number,
  res: ServerResponse,
) => 'hang' | boolean | undefined;

let server: Server | undefined;
const openSockets = new Set<import('node:net').Socket>();

afterEach(async () => {
  for (const s of openSockets) s.destroy();
  openSockets.clear();
  await new Promise<void>((done) =>
    server ? server.close(() => done()) : done(),
  );
  server = undefined;
});

async function startServer(overrides: Record<string, Override> = {}) {
  const hits: Hit[] = [];
  const counts = new Map<string, number>();
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    const n = (counts.get(path) ?? 0) + 1;
    counts.set(path, n);
    hits.push({
      method: req.method ?? '',
      path,
      at: Date.now(),
      cookie: req.headers.cookie,
      authorization: req.headers.authorization,
      contentLength: req.headers['content-length'],
    });
    const custom = overrides[path]?.(n, res);
    if (custom === 'hang' || custom === true) return;
    const send = (
      status: number,
      body: string,
      headers: Record<string, string>,
    ) => {
      res.writeHead(status, headers);
      res.end(body);
    };
    const json = (body: unknown, status = 200) =>
      send(status, JSON.stringify(body), {
        'content-type': 'application/json',
      });
    if (path === '/') return send(200, page(SCRIPT), SECURITY_HEADERS);
    if (path === SCRIPT)
      return send(200, 'export {}', { 'content-type': 'text/javascript' });
    if (path === '/admin.html')
      return send(200, ADMIN_PAGE, { 'content-type': 'text/html' });
    if (path === '/api/spots') return json(DATASET);
    if (path === '/api/submissions') return json({ submissions: [] });
    if (path === '/api/auth-providers')
      return json({ google: false, line: true });
    if (path === MAP_STYLE_PATH)
      return json({ version: 8, layers: [], sprite: SPRITE });
    if (path === '/tiles/sprites/ofm_test/ofm.json')
      return json({
        bus: { x: 0, y: 0, width: 16, height: 16, pixelRatio: 1 },
      });
    if (path === '/tiles/planet')
      return json({
        tilejson: '3.0.0',
        vector_layers: [{ id: 'transportation' }],
      });
    if ((PROTECTED_PATHS as readonly string[]).includes(path))
      return json({ error: 'ログインが必要です' }, 401);
    send(404, 'not found', { 'content-type': 'text/plain' });
  });
  server.on('connection', (s) => {
    openSockets.add(s);
    s.on('close', () => openSockets.delete(s));
  });
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
  const base = () =>
    `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  const count = (path: string) => hits.filter((h) => h.path === path).length;
  return { base: base(), hits, count };
}

/** 本物の fetch。TileJSON だけ手元のサーバーへ向け、手元以外への通信は失敗させる */
function localFetch(base: string): typeof fetch {
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const target = url.startsWith(TILES)
      ? `${base}/tiles/${url.slice(TILES.length)}`
      : url;
    if (!target.startsWith(base))
      return Promise.reject(new Error(`手元以外への通信: ${url}`));
    return fetch(target, init);
  }) as typeof fetch;
}

async function check(
  base: string,
  retry: boolean,
): Promise<{ results: LiveResult[]; waits: number[] }> {
  const waits: number[] = [];
  const results = await runLiveChecks({
    baseUrl: base,
    fetch: localFetch(base),
    today: TODAY,
    localSpotCount: DATASET.spots.length,
    ...(retry
      ? {
          retry: {
            delaysMs: [5000, 10000],
            sleep: async (ms: number) => {
              waits.push(ms);
            },
          },
        }
      : {}),
  });
  return { results, waits };
}

const byName = (results: LiveResult[], name: string) =>
  results.filter((r) => r.name === name);
const fails = (results: LiveResult[]) =>
  results.filter((r) => r.level === 'FAIL');
const status = (code: number) => (_n: number, res: ServerResponse) => {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end('{"error":"x"}');
  return true;
};

describe('runLiveChecks の再試行（手元の HTTP サーバー）', () => {
  it('すべて正常なら、再試行ありでも各 URL を1回ずつしか呼ばず、待たない（再試行なしと同じ回数）', async () => {
    expect(TILE_JSON_URL.startsWith(TILES)).toBe(true);
    const plain = await startServer();
    const a = await check(plain.base, false);
    const plainPaths = plain.hits.map((h) => h.path);
    await new Promise<void>((done) => server!.close(() => done()));
    server = undefined;
    const withRetry = await startServer();
    const b = await check(withRetry.base, true);
    expect(withRetry.hits.map((h) => h.path)).toEqual(plainPaths);
    expect(new Set(plainPaths).size).toBe(plainPaths.length);
    expect(b.waits).toEqual([]);
    expect(fails(b.results)).toEqual([]);
    expect(b.results.filter((r) => r.level === 'WARN')).toEqual(
      a.results.filter((r) => r.level === 'WARN'),
    );
  });

  it('503 から回復：WARN（再試行で回復・503）、FAIL 0、待ちは5秒の1回、/api/spots は2回、ほかは1回', async () => {
    const s = await startServer({
      '/api/spots': (n, res) => (n === 1 ? status(503)(n, res) : undefined),
    });
    const { results, waits } = await check(s.base, true);
    const r = byName(results, '/api/spots');
    expect(r).toHaveLength(1);
    expect(r[0]?.level).toBe('WARN');
    expect(r[0]?.detail).toContain(RECOVERED);
    expect(r[0]?.detail).toContain('503');
    expect(fails(results)).toEqual([]);
    expect(waits).toEqual([5000]);
    expect(s.count('/api/spots')).toBe(2);
    for (const path of new Set(s.hits.map((h) => h.path)))
      if (path !== '/api/spots')
        expect([path, s.count(path)]).toEqual([path, 1]);
    const lines = formatLiveResults(results);
    expect(lines.at(-1)).toMatch(/^結果：OK \d+件、WARN 1件、FAIL 0件$/);
    const recoveredAt = lines.findIndex((l) =>
      l.startsWith('再試行で回復した項目'),
    );
    expect(recoveredAt).toBeGreaterThan(0);
    expect(lines.slice(recoveredAt + 1, -2)).toEqual([
      expect.stringContaining('公開API／/api/spots：再試行で回復'),
    ]);
    expect(lines.some((l) => l.startsWith('FAIL の項目'))).toBe(false);
  });

  it('ずっと 503：FAIL（503・再試行2回）、/api/spots は3回、待ちは5秒と10秒', async () => {
    const s = await startServer({ '/api/spots': status(503) });
    const { results, waits } = await check(s.base, true);
    const r = byName(results, '/api/spots');
    expect(r).toHaveLength(1);
    expect(r[0]?.level).toBe('FAIL');
    expect(r[0]?.detail).toContain('503');
    expect(r[0]?.detail).toContain('再試行2回');
    expect(s.count('/api/spots')).toBe(3);
    expect(waits).toEqual([5000, 10000]);
    const lines = formatLiveResults(results);
    const last = lines.at(-1)!;
    expect(last).toMatch(/^結果：OK \d+件、WARN 0件、FAIL 1件$/);
    // FAIL の一覧は「結果：」の行の直前（空行を挟む）
    expect(lines.at(-3)).toContain('公開API／/api/spots：');
    expect(lines.at(-4)).toBe('FAIL の項目（1件）');
  });

  it('古い JS の 404 から回復：/ を取り直し、画面のJS は WARN、FAIL 0', async () => {
    const s = await startServer({
      '/': (n, res) => {
        if (n !== 1) return undefined;
        res.writeHead(200, SECURITY_HEADERS);
        res.end(page(OLD_SCRIPT));
        return true;
      },
    });
    const { results, waits } = await check(s.base, true);
    const js = byName(results, '画面のJS');
    expect(js).toHaveLength(1);
    expect(js[0]?.level).toBe('WARN');
    expect(js[0]?.detail).toContain(RECOVERED);
    expect(js[0]?.detail).toContain('404');
    expect(byName(results, 'トップページ（/）')[0]?.level).toBe('OK');
    expect(byName(results, 'トップページ（/）')).toHaveLength(1);
    expect(byName(results, 'セキュリティヘッダー')).toHaveLength(1);
    expect(fails(results)).toEqual([]);
    expect(s.count('/')).toBe(2);
    expect(s.count(OLD_SCRIPT)).toBe(1);
    expect(s.count(SCRIPT)).toBe(1);
    expect(waits).toEqual([5000]);
  });

  it('時間切れ（10秒応答なし）から回復：/api/submissions は WARN（時間切れの説明つき）', async () => {
    const s = await startServer({
      '/api/submissions': (n) => (n === 1 ? 'hang' : undefined),
    });
    const { results, waits } = await check(s.base, true);
    const r = byName(results, '/api/submissions');
    expect(r).toHaveLength(1);
    expect(r[0]?.level).toBe('WARN');
    expect(r[0]?.detail).toContain(RECOVERED);
    expect(r[0]?.detail).toContain('10秒以内に応答がありません');
    expect(fails(results)).toEqual([]);
    expect(s.count('/api/submissions')).toBe(2);
    expect(waits).toEqual([5000]);
  }, 30_000);

  it('【重大】（認証なしの管理APIが 200 の JSON）はやり直さず FAIL、待たない', async () => {
    const s = await startServer({
      '/api/admin/spots': (_n, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{"spots":[]}');
        return true;
      },
    });
    const { results, waits } = await check(s.base, true);
    const r = byName(results, '認証なしの /api/admin/spots');
    expect(r).toHaveLength(1);
    expect(r[0]?.level).toBe('FAIL');
    expect(r[0]?.detail).toContain('【重大】');
    expect(r[0]?.detail).not.toContain('再試行');
    expect(s.count('/api/admin/spots')).toBe(1);
    expect(waits).toEqual([]);
    const lines = formatLiveResults(results);
    expect(lines.at(-1)).toMatch(/FAIL 1件$/);
    expect(lines.at(-3)).toContain('【重大】');
  });

  it('再試行を含むすべての要求が GET で、Cookie・Authorization・本文が無い', async () => {
    const s = await startServer({
      '/api/spots': status(503),
      '/api/auth-providers': (n, res) =>
        n === 1 ? status(500)(n, res) : undefined,
    });
    await check(s.base, true);
    expect(s.count('/api/spots')).toBe(3);
    expect(s.count('/api/auth-providers')).toBe(2);
    for (const h of s.hits) {
      expect([h.path, h.method]).toEqual([h.path, 'GET']);
      expect(h.cookie).toBeUndefined();
      expect(h.authorization).toBeUndefined();
      expect(h.contentLength ?? '0').toBe('0');
    }
  });
});

/** scripts/check-live.ts を子プロセスで動かす（本物の5秒・10秒の待ち）。手元のサーバーだけに通信する */
function runCheckLive(base: string) {
  return new Promise<{ code: number | null; out: string; ms: number }>(
    (done, fail) => {
      const started = Date.now();
      const child = spawn(
        process.execPath,
        [
          '--import',
          'tsx',
          '--import',
          pathToFileURL(resolve(ROOT, 'tests/helpers/liveCheckLocalFetch.ts'))
            .href,
          'scripts/check-live.ts',
        ],
        {
          cwd: ROOT,
          env: {
            ...process.env,
            LESPOT_BASE_URL: base,
            LIVE_CHECK_TILES: `${base}/tiles/`,
          },
        },
      );
      let out = '';
      child.stdout.on('data', (d) => (out += String(d)));
      child.stderr.on('data', (d) => (out += String(d)));
      child.on('error', fail);
      child.on('close', (code) =>
        done({ code, out, ms: Date.now() - started }),
      );
    },
  );
}

describe('scripts/check-live.ts（子プロセス・手元の HTTP サーバー）', () => {
  it('すべて正常なら終了コード0、FAIL・回復の一覧は出ない', async () => {
    const s = await startServer();
    const { code, out } = await runCheckLive(s.base);
    expect(code, out).toBe(0);
    expect(out).toMatch(/結果：OK \d+件、WARN \d+件、FAIL 0件/);
    expect(out).not.toContain('FAIL の項目');
    expect(out).not.toContain('再試行で回復した項目');
    for (const path of new Set(s.hits.map((h) => h.path)))
      expect([path, s.count(path)]).toEqual([path, 1]);
  }, 30_000);

  it('1回目だけ 503 なら、約5秒待ってやり直し、WARN（再試行で回復）で終了コード0', async () => {
    const s = await startServer({
      '/api/spots': (n, res) => (n === 1 ? status(503)(n, res) : undefined),
    });
    const { code, out } = await runCheckLive(s.base);
    expect(code, out).toBe(0);
    const spots = s.hits.filter((h) => h.path === '/api/spots');
    expect(spots).toHaveLength(2);
    const gap = spots[1]!.at - spots[0]!.at;
    expect(gap).toBeGreaterThanOrEqual(4900);
    expect(gap).toBeLessThan(8000);
    const lines = out.trimEnd().split(/\r?\n/);
    const resultAt = lines.findIndex((l) => l.startsWith('結果：'));
    expect(lines[resultAt]).toMatch(/WARN \d+件、FAIL 0件/);
    expect(lines.slice(resultAt - 3, resultAt)).toEqual([
      expect.stringMatching(/^再試行で回復した項目（1件。WARN）$/),
      expect.stringContaining('公開API／/api/spots：再試行で回復（1回目）'),
      '',
    ]);
  }, 30_000);

  it('ずっと 503 なら、5秒・10秒待って計3回、FAIL の一覧を「結果：」の直前に出し終了コード1', async () => {
    const s = await startServer({ '/api/spots': status(503) });
    const { code, out } = await runCheckLive(s.base);
    expect(code, out).toBe(1);
    const spots = s.hits.filter((h) => h.path === '/api/spots');
    expect(spots).toHaveLength(3);
    const gaps = [spots[1]!.at - spots[0]!.at, spots[2]!.at - spots[1]!.at];
    expect(gaps[0]).toBeGreaterThanOrEqual(4900);
    expect(gaps[0]).toBeLessThan(8000);
    expect(gaps[1]).toBeGreaterThanOrEqual(9900);
    expect(gaps[1]).toBeLessThan(13000);
    const lines = out.trimEnd().split(/\r?\n/);
    const resultAt = lines.findIndex((l) => l.startsWith('結果：'));
    expect(lines[resultAt]).toMatch(/FAIL 1件$/);
    expect(lines.slice(resultAt - 3, resultAt)).toEqual([
      'FAIL の項目（1件）',
      expect.stringMatching(/^ {2}- 公開API／\/api\/spots：.*503.*再試行2回/),
      '',
    ]);
    // 他の URL は1回ずつ
    for (const path of new Set(s.hits.map((h) => h.path)))
      if (path !== '/api/spots')
        expect([path, s.count(path)]).toEqual([path, 1]);
  }, 40_000);
});
