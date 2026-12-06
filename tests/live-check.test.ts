// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  PROTECTED_PATHS,
  MAP_STYLE_PATH,
  TILE_JSON_URL,
  isAdminHtml,
  mainScriptPath,
  runLiveChecks,
  type LiveResult,
} from '../scripts/live-check';
import { spot } from './fixtures';

const BASE = 'https://lespot.test';
const SPRITE = 'https://tiles.openfreemap.org/sprites/ofm_test/ofm';
const TODAY = '2026-12-06';
const SCRIPT = '/assets/main-AAA111.js';
const html = (script = SCRIPT) =>
  `<!doctype html><html><head><script type="module" crossorigin src="${script}"></script><link rel="modulepreload" href="/assets/global-x.js"></head><body></body></html>`;
const ADMIN_PAGE =
  '<!doctype html><html><head><title>LeSpot 管理画面</title><script type="module" crossorigin src="/assets/admin-CCC333.js"></script></head><body></body></html>';

const freshSpot = {
  ...spot,
  id: 'live-a',
  name: 'Live check A',
  fixture: false,
  verifiedAt: '2026-12-01',
  validUntil: '2026-12-31',
};

const SECURITY_HEADERS = {
  'content-type': 'text/html',
  'content-security-policy': "default-src 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'geolocation=(self)',
};

type Route = () => Response | Promise<Response>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/** すべて正常な応答。上書きしたい URL だけ差し替える */
function routes(overrides: Record<string, Route> = {}): Record<string, Route> {
  const base: Record<string, Route> = {
    [`${BASE}/`]: () =>
      new Response(html(), { status: 200, headers: SECURITY_HEADERS }),
    [`${BASE}${SCRIPT}`]: () =>
      new Response('export {}', {
        headers: { 'content-type': 'text/javascript' },
      }),
    [`${BASE}/admin.html`]: () =>
      new Response(ADMIN_PAGE, {
        headers: { 'content-type': 'text/html' },
      }),
    [`${BASE}/api/spots`]: () => json({ schemaVersion: 1, spots: [freshSpot] }),
    [`${BASE}/api/submissions`]: () => json({ submissions: [] }),
    [`${BASE}/api/auth-providers`]: () => json({ google: false, line: true }),
    [`${BASE}${MAP_STYLE_PATH}`]: () =>
      json({ version: 8, layers: [], sprite: SPRITE }),
    [`${SPRITE}.json`]: () =>
      json({ bus: { x: 0, y: 0, width: 16, height: 16, pixelRatio: 1 } }),
    [TILE_JSON_URL]: () =>
      json({ tilejson: '3.0.0', vector_layers: [{ id: 'transportation' }] }),
  };
  for (const path of PROTECTED_PATHS)
    base[`${BASE}${path}`] = () => json({ error: 'ログインが必要です' }, 401);
  return { ...base, ...overrides };
}

function fakeFetch(table: Record<string, Route>) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const route = table[url];
    if (!route) throw new Error(`想定外のURL: ${url}`);
    return route();
  });
}

async function run(
  overrides: Record<string, Route> = {},
  extra: { distIndexHtml?: string; localSpotCount?: number } = {},
) {
  const fetchMock = fakeFetch(routes(overrides));
  const results = await runLiveChecks({
    baseUrl: `${BASE}/`,
    fetch: fetchMock as unknown as typeof fetch,
    today: TODAY,
    ...extra,
  });
  return { results, fetchMock };
}

const find = (results: LiveResult[], name: string) =>
  results.find((r) => r.name === name);
const levels = (results: LiveResult[], level: LiveResult['level']) =>
  results.filter((r) => r.level === level);

describe('runLiveChecks（公開中のサイトの稼働点検）', () => {
  it('すべて正常なら FAIL も WARN もない', async () => {
    const { results } = await run({}, { localSpotCount: 1 });
    expect(levels(results, 'FAIL')).toEqual([]);
    expect(levels(results, 'WARN')).toEqual([]);
    expect(find(results, '/api/spots')?.detail).toContain('1件');
    expect(find(results, '/api/auth-providers')?.detail).toContain('line=true');
    for (const path of PROTECTED_PATHS)
      expect(find(results, `認証なしの ${path}`)?.level).toBe('OK');
  });

  it('すべての呼び出しが GET で、Authorization・Cookie などのヘッダーを付けない', async () => {
    const { fetchMock } = await run();
    expect(fetchMock).toHaveBeenCalled();
    for (const [, init] of fetchMock.mock.calls as unknown as [
      string,
      RequestInit | undefined,
    ][]) {
      expect(init?.method).toBe('GET');
      expect(init?.headers).toBeUndefined();
      expect(init?.credentials).toBeUndefined();
      expect(init?.body).toBeUndefined();
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it('認証なしの管理APIが200なら、重大な FAIL にする', async () => {
    const { results } = await run({
      [`${BASE}/api/admin/spots`]: () => json({ spots: [] }),
    });
    const r = find(results, '認証なしの /api/admin/spots');
    expect(r?.level).toBe('FAIL');
    expect(r?.detail).toContain('重大');
  });

  it('認証なしの管理APIが401以外（例：500）でも FAIL にする', async () => {
    const { results } = await run({
      [`${BASE}/api/favorites`]: () => json({}, 500),
    });
    expect(find(results, '認証なしの /api/favorites')?.level).toBe('FAIL');
  });

  it('/api/spots が503・不正なJSON・0件なら FAIL にし、本文を出さない', async () => {
    for (const response of [
      () => json({ error: '処理できませんでした' }, 503),
      () =>
        new Response('<html>secret-body</html>', {
          headers: { 'content-type': 'application/json' },
        }),
      () => json({ schemaVersion: 1, spots: [] }),
      () => json({ schemaVersion: 1, spots: [{ id: 'broken' }] }),
    ]) {
      const { results } = await run({ [`${BASE}/api/spots`]: response });
      const r = find(results, '/api/spots');
      expect(r?.level).toBe('FAIL');
      expect(r?.detail).not.toContain('secret-body');
    }
  });

  it('件数が手元と違えば WARN、確認期限切れがあれば WARN', async () => {
    const expired = {
      ...spot,
      id: 'live-b',
      name: 'Live check B',
      fixture: false,
      verifiedAt: '2026-10-01',
      validUntil: '2026-10-31',
    };
    const { results } = await run(
      {
        [`${BASE}/api/spots`]: () =>
          json({ schemaVersion: 1, spots: [freshSpot, expired] }),
      },
      { localSpotCount: 25 },
    );
    expect(levels(results, 'FAIL')).toEqual([]);
    expect(find(results, '件数（手元の data/spots/ と比較）')?.level).toBe(
      'WARN',
    );
    const stale = find(results, '確認期限切れ');
    expect(stale?.level).toBe('WARN');
    expect(stale?.detail).toContain('1件');
  });

  it('地図タイルの失敗は WARN にとどめる', async () => {
    const { results } = await run({
      [`${BASE}${MAP_STYLE_PATH}`]: () => json({}, 503),
      [TILE_JSON_URL]: () => {
        throw new TypeError('fetch failed');
      },
    });
    expect(levels(results, 'FAIL')).toEqual([]);
    expect(find(results, '地図スタイル')?.level).toBe('WARN');
    expect(find(results, 'TileJSON')?.level).toBe('WARN');
  });

  it('fetch が失敗（reject）しても例外を外へ出さず、FAIL にする', async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const results = await runLiveChecks({
      baseUrl: BASE,
      fetch: fetchMock as unknown as typeof fetch,
      today: TODAY,
    });
    expect(find(results, 'トップページ（/）')?.level).toBe('FAIL');
    expect(find(results, '/api/spots')?.level).toBe('FAIL');
    expect(find(results, '認証なしの /api/admin/spots')?.level).toBe('FAIL');
    expect(find(results, '地図スタイル')?.level).toBe('WARN');
  });

  it('セキュリティヘッダーが欠けたら FAIL にする', async () => {
    const { 'permissions-policy': _omit, ...partial } = SECURITY_HEADERS;
    void _omit;
    const { results } = await run({
      [`${BASE}/`]: () =>
        new Response(html(), { status: 200, headers: partial }),
    });
    const r = find(results, 'セキュリティヘッダー');
    expect(r?.level).toBe('FAIL');
    expect(r?.detail).toContain('Permissions-Policy');
  });

  it('手元の dist と配信中の JS 名が違えば WARN、dist がなければ比べない', async () => {
    const same = await run({}, { distIndexHtml: html() });
    expect(find(same.results, '手元のビルドとの一致')?.level).toBe('OK');

    const differ = await run(
      {},
      { distIndexHtml: html('/assets/main-BBB222.js') },
    );
    expect(find(differ.results, '手元のビルドとの一致')?.level).toBe('WARN');

    const none = await run();
    expect(find(none.results, '手元のビルドとの一致')).toBeUndefined();
  });

  it('トップページが200以外なら FAIL にし、JS は取りに行かない', async () => {
    const { results, fetchMock } = await run({
      [`${BASE}/`]: () =>
        new Response('maintenance', {
          status: 503,
          headers: { 'content-type': 'text/plain' },
        }),
    });
    const top = find(results, 'トップページ（/）');
    expect(top?.level).toBe('FAIL');
    expect(top?.detail).toContain('503');
    expect(top?.detail).not.toContain('maintenance');
    expect(find(results, 'セキュリティヘッダー')).toBeUndefined();
    expect(find(results, '画面のJS')).toBeUndefined();
    const urls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(urls).not.toContain(`${BASE}${SCRIPT}`);
  });

  it('HTMLに入口のJSがない・JSが404なら「画面のJS」を FAIL にする', async () => {
    const noScript = await run({
      [`${BASE}/`]: () =>
        new Response('<!doctype html><p>x</p>', {
          status: 200,
          headers: SECURITY_HEADERS,
        }),
    });
    expect(find(noScript.results, '画面のJS')?.level).toBe('FAIL');

    const missing = await run({
      [`${BASE}${SCRIPT}`]: () => new Response('nf', { status: 404 }),
    });
    const js = find(missing.results, '画面のJS');
    expect(js?.level).toBe('FAIL');
    expect(js?.detail).toContain('404');
  });

  it('管理画面がHTMLでなければ FAIL にする', async () => {
    const { results } = await run({
      [`${BASE}/admin.html`]: () => json({}, 200),
    });
    expect(find(results, '管理画面（/admin.html）')?.level).toBe('FAIL');
  });

  it('/api/submissions・/api/auth-providers の形式違い・状態異常は FAIL にし、本文を出さない', async () => {
    for (const [path, response] of [
      ['/api/submissions', () => json({ items: ['secret-body'] })],
      ['/api/submissions', () => json({ error: 'secret-body' }, 500)],
      ['/api/auth-providers', () => json({ google: 'yes', line: true })],
      ['/api/auth-providers', () => json({ google: true })],
      [
        '/api/auth-providers',
        () =>
          new Response('<html>secret-body</html>', {
            headers: { 'content-type': 'text/html' },
          }),
      ],
    ] as const) {
      const { results } = await run({ [`${BASE}${path}`]: response });
      const r = find(results, path);
      expect(r?.level, `${path}`).toBe('FAIL');
      expect(r?.detail).not.toContain('secret-body');
    }
  });

  it('タイムアウト（TimeoutError）は「10秒以内に応答がありません」の FAIL にする', async () => {
    const fetchMock = vi.fn(async () => {
      throw new DOMException('The operation was aborted', 'TimeoutError');
    });
    const results = await runLiveChecks({
      baseUrl: BASE,
      fetch: fetchMock as unknown as typeof fetch,
      today: TODAY,
    });
    const top = find(results, 'トップページ（/）');
    expect(top?.level).toBe('FAIL');
    expect(top?.detail).toContain('10秒以内に応答がありません');
    expect(find(results, 'TileJSON')?.level).toBe('WARN');
  });

  it('通信が全部失敗しても、認証の項目は管理APIごとに1件ずつ出る', async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const results = await runLiveChecks({
      baseUrl: BASE,
      fetch: fetchMock as unknown as typeof fetch,
      today: TODAY,
    });
    const auth = results.filter((r) => r.group === '認証');
    expect(auth.map((r) => r.name)).toEqual(
      PROTECTED_PATHS.map((p) => `認証なしの ${p}`),
    );
    expect(auth.every((r) => r.level === 'FAIL')).toBe(true);
  });

  it('baseUrl 末尾の複数の / を取り除き、// を含むURLを送らない', async () => {
    const fetchMock = fakeFetch(routes());
    await runLiveChecks({
      baseUrl: `${BASE}///`,
      fetch: fetchMock as unknown as typeof fetch,
      today: TODAY,
    });
    for (const [u] of fetchMock.mock.calls) {
      const url = String(u);
      expect(url.replace(/^https?:\/\//, '')).not.toContain('//');
    }
  });

  it('地図スタイルが置かれていない（画面の HTML が返る）ときや、TileJSON に道路がないときは WARN にする', async () => {
    const { results } = await run({
      [`${BASE}${MAP_STYLE_PATH}`]: () =>
        new Response('<html>', { headers: { 'content-type': 'text/html' } }),
      [TILE_JSON_URL]: () =>
        json({ tilejson: '3.0.0', vector_layers: [{ id: 'water' }] }),
    });
    expect(find(results, '地図スタイル')?.level).toBe('WARN');
    expect(find(results, '地図スタイル')?.detail).not.toContain('<html>');
    expect(find(results, 'TileJSON')?.level).toBe('WARN');
    expect(levels(results, 'FAIL')).toEqual([]);
  });

  it('地図スタイルと TileJSON が正しければ OK にする', async () => {
    const { results } = await run();
    expect(find(results, '地図スタイル')?.level).toBe('OK');
    expect(find(results, 'TileJSON')?.level).toBe('OK');
  });

  it('スタイルの sprite に .json を付けた URL を GET し、200 の JSON なら OK にする', async () => {
    const { results, fetchMock } = await run();
    expect(find(results, '記号画像（sprite）')?.level).toBe('OK');
    expect(fetchMock.mock.calls.map(([u]) => String(u))).toContain(
      `${SPRITE}.json`,
    );
  });

  it('sprite が 404・HTML・JSON でない・通信失敗・URL なしなら WARN にとどめ、作り直しを案内する', async () => {
    const cases: Record<string, Route>[] = [
      { [`${SPRITE}.json`]: () => json({ error: 'not found' }, 404) },
      {
        [`${SPRITE}.json`]: () =>
          new Response('<html>', { headers: { 'content-type': 'text/html' } }),
      },
      {
        [`${SPRITE}.json`]: () =>
          new Response('not json', {
            headers: { 'content-type': 'application/json' },
          }),
      },
      { [`${SPRITE}.json`]: () => json([1, 2]) },
      {
        [`${SPRITE}.json`]: () => {
          throw new TypeError('fetch failed');
        },
      },
      { [`${BASE}${MAP_STYLE_PATH}`]: () => json({ version: 8, layers: [] }) },
    ];
    for (const overrides of cases) {
      const { results } = await run(overrides);
      const r = results.filter((x) => x.name === '記号画像（sprite）');
      expect(r).toHaveLength(1);
      expect(r[0]?.level).toBe('WARN');
      expect(r[0]?.detail).not.toContain('<html>');
      expect(levels(results, 'FAIL')).toEqual([]);
      expect(find(results, '地図スタイル')?.level).toBe('OK');
    }
    const { results } = await run(cases[0]);
    expect(find(results, '記号画像（sprite）')?.detail).toContain(
      'npm run map:style',
    );
  });

  it('地図スタイルが不正なら sprite は取りに行かない', async () => {
    const { results, fetchMock } = await run({
      [`${BASE}${MAP_STYLE_PATH}`]: () => json({}, 503),
    });
    expect(find(results, '記号画像（sprite）')).toBeUndefined();
    expect(fetchMock.mock.calls.map(([u]) => String(u))).not.toContain(
      `${SPRITE}.json`,
    );
  });

  it('/admin.html でトップページの HTML が返ったら（SPA のフォールバック）FAIL にし、本文を出さない', async () => {
    const { results } = await run({
      [`${BASE}/admin.html`]: () =>
        new Response(
          html().replace('<head>', '<head><title>secret-title</title>'),
          { headers: { 'content-type': 'text/html' } },
        ),
    });
    const r = find(results, '管理画面（/admin.html）');
    expect(r?.level).toBe('FAIL');
    expect(r?.detail).not.toContain('secret-title');
    expect(r?.detail).not.toContain(SCRIPT);
  });

  it('isAdminHtml は管理画面の <title> か admin の入口 JS のどちらかがあれば管理画面とみなす', () => {
    expect(isAdminHtml(ADMIN_PAGE)).toBe(true);
    expect(isAdminHtml('<title>LeSpot 管理画面</title>')).toBe(true);
    expect(
      isAdminHtml('<script type="module" src="/assets/admin-ZZZ.js"></script>'),
    ).toBe(true);
    expect(isAdminHtml(html())).toBe(false);
  });

  it('/admin.html の転送先が別のサイトなら FAIL にする', async () => {
    const { results } = await run({
      [`${BASE}/admin.html`]: () => {
        const res = new Response(ADMIN_PAGE, {
          headers: { 'content-type': 'text/html' },
        });
        Object.defineProperty(res, 'url', {
          value: 'https://other.example/admin',
        });
        return res;
      },
    });
    const r = find(results, '管理画面（/admin.html）');
    expect(r?.level).toBe('FAIL');
    expect(r?.detail).toContain('https://other.example');
  });

  it('API は転送をたどらず（redirect: manual）、3xx は FAIL にする。画面は転送をたどる', async () => {
    const redirect = () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://other.example/login' },
      });
    const { results, fetchMock } = await run({
      [`${BASE}/api/spots`]: redirect,
      [`${BASE}/api/admin/spots`]: redirect,
    });
    expect(find(results, '/api/spots')?.detail).toContain('転送 302');
    const admin = find(results, '認証なしの /api/admin/spots');
    expect(admin?.level).toBe('FAIL');
    expect(admin?.detail).toContain('401を期待、転送 302');
    expect(admin?.detail).not.toContain('重大');

    for (const [u, init] of fetchMock.mock.calls as unknown as [
      string,
      RequestInit,
    ][]) {
      const url = String(u);
      if (url.startsWith(`${BASE}/api/`))
        expect(init.redirect, url).toBe('manual');
      else expect(init.redirect, url).toBe('follow');
    }
  });

  it('認証なしの管理APIが 200 の HTML なら「API が応答していません」の FAIL（重大ではない）、JSON なら重大', async () => {
    const { results } = await run({
      [`${BASE}/api/favorites`]: () =>
        new Response(html(), { headers: { 'content-type': 'text/html' } }),
      [`${BASE}/api/admin/reviews`]: () => json({ reviews: [] }),
    });
    const htmlRes = find(results, '認証なしの /api/favorites');
    expect(htmlRes?.level).toBe('FAIL');
    expect(htmlRes?.detail).toContain('API が応答していません');
    expect(htmlRes?.detail).not.toContain('重大');
    expect(find(results, '認証なしの /api/admin/reviews')?.detail).toContain(
      '重大',
    );
  });

  it('トップページに接続できなければ、残りの自サイトの項目は通信せずに「省略」の FAIL にする', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith(BASE)) throw new TypeError('fetch failed');
      return json({ version: 8 });
    });
    const results = await runLiveChecks({
      baseUrl: BASE,
      fetch: fetchMock as unknown as typeof fetch,
      today: TODAY,
    });
    const siteUrls = fetchMock.mock.calls
      .map(([u]) => String(u))
      .filter((u) => u.startsWith(BASE));
    expect(siteUrls).toEqual([`${BASE}/`]);
    expect(find(results, 'トップページ（/）')?.level).toBe('FAIL');
    for (const name of [
      '管理画面（/admin.html）',
      '/api/spots',
      '/api/submissions',
      '/api/auth-providers',
      ...PROTECTED_PATHS.map((p) => `認証なしの ${p}`),
    ]) {
      const r = find(results, name);
      expect(r?.level, name).toBe('FAIL');
      expect(r?.detail, name).toContain('省略');
    }
    // 地図スタイルは自サイトから配信するので、通信せずに省略（地図だけの問題なので WARN）
    expect(find(results, '地図スタイル')?.level).toBe('WARN');
    expect(find(results, '地図スタイル')?.detail).toContain('省略');
  });

  it('トップページの本文を読めなければ、トップページの行は FAIL の1行だけ', async () => {
    const { results } = await run({
      [`${BASE}/`]: () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new TypeError('body broke'));
            },
          }),
          { status: 200, headers: SECURITY_HEADERS },
        ),
    });
    const top = results.filter((r) => r.name === 'トップページ（/）');
    expect(top).toHaveLength(1);
    expect(top[0]?.level).toBe('FAIL');
    // 応答はあったので、残りの項目は省略しない
    expect(find(results, '/api/spots')?.level).toBe('OK');
  });

  it('mainScriptPath は type="module" の script だけを拾う', () => {
    expect(mainScriptPath(html())).toBe(SCRIPT);
    expect(mainScriptPath('<script src="/assets/x.js"></script>')).toBeNull();
  });
});
