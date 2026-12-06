/**
 * 地図の初回表示の計測（I-19）。手順と読み方は docs/VERIFICATION.md の「地図の初回表示の計測」。
 *   E2E_CHROMIUM_PATH=... npm run perf:map -- --label before
 *   npm run perf:map -- --url http://127.0.0.1:8787/ --runs 3 --profiles mobile
 *
 * 同じ条件（mobile：iPhone 13 相当 390px・遅延150ms・下り1.6Mbps・上り750kbps・CPU 4倍、
 * desktop：1280×800・遅延40ms・下り10Mbps）で、cold（新しいコンテキスト）と warm
 * （同じコンテキストで2回目の訪問）を測り、中央値・最小・最大を JSON と Markdown に書く。
 * 出力先は既定で OS の一時フォルダ（リポジトリには入れない）。GPS の許可は与えない。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  chromium,
  devices,
  type BrowserContext,
  type BrowserContextOptions,
  type CDPSession,
  type Page,
  type Request,
} from '@playwright/test';

interface Profile {
  name: 'mobile' | 'desktop';
  context: BrowserContextOptions;
  /** 遅延（ms）、下り・上り（bit/s）、CPU の遅さ（倍） */
  latency: number;
  down: number;
  up: number;
  cpu: number;
}

/** iPhone 13 の画面・UA・タッチ（Chromium で動かすので defaultBrowserType は渡さない） */
const iPhone13: BrowserContextOptions = (() => {
  const { defaultBrowserType, ...rest } = devices['iPhone 13'];
  void defaultBrowserType;
  return rest;
})();

const PROFILES: Profile[] = [
  {
    name: 'mobile',
    context: iPhone13,
    latency: 150,
    down: 1.6e6,
    up: 750e3,
    cpu: 4,
  },
  {
    name: 'desktop',
    context: {
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
    },
    latency: 40,
    down: 10e6,
    up: 5e6,
    cpu: 1,
  },
];

type Category =
  | 'document'
  | 'app'
  | 'mapChunk'
  | 'worker'
  | 'mapStyle'
  | 'tileJson'
  | 'pbf'
  | 'sprite'
  | 'glyphs'
  | 'shaded'
  | 'api'
  | 'other';

const CATEGORIES: Category[] = [
  'document',
  'app',
  'mapChunk',
  'worker',
  'mapStyle',
  'tileJson',
  'pbf',
  'sprite',
  'glyphs',
  'shaded',
  'api',
  'other',
];

const TILE_HOST = 'tiles.openfreemap.org';

/** MapLibre の worker 本体のスクリプトか（/assets/ の下で、最後の部分が maplibre-gl-worker で始まる）。CDP と Resource Timing で同じ規則を使う */
function isWorkerScript(url: URL): boolean {
  if (!url.pathname.startsWith('/assets/')) return false;
  const file = url.pathname.slice(url.pathname.lastIndexOf('/') + 1);
  return file.startsWith('maplibre-gl-worker');
}

/** URL から種類を決める */
function categorize(rawUrl: string, isNavigation: boolean): Category {
  if (isNavigation) return 'document';
  const url = new URL(rawUrl);
  if (url.hostname === TILE_HOST) {
    if (url.pathname === '/planet') return 'tileJson';
    if (url.pathname.startsWith('/planet/')) return 'pbf';
    if (url.pathname.startsWith('/sprites/')) return 'sprite';
    if (url.pathname.startsWith('/fonts/')) return 'glyphs';
    if (url.pathname.startsWith('/natural_earth/')) return 'shaded';
    return 'other';
  }
  if (url.pathname === '/map-style.json') return 'mapStyle';
  if (url.pathname.startsWith('/api/')) return 'api';
  if (isWorkerScript(url)) return 'worker';
  if (url.pathname.startsWith('/assets/')) {
    const file = url.pathname.slice('/assets/'.length);
    if (file.startsWith('MapView-') || file.startsWith('maplibre'))
      return 'mapChunk';
    return 'app';
  }
  return 'other';
}

interface CategoryStat {
  count: number;
  bytes: number;
  notModified: number;
  cached: number;
}

interface RunResult {
  profile: string;
  mode: 'cold' | 'warm';
  run: number;
  /** ナビゲーション開始からの ms。測れなかったものは null */
  interactiveMs: number | null;
  firstPbfMs: number | null;
  /** 地図の load。MapView の mark（lespot:map-load）が無い版では canvas の出現と最初の pbf の遅い方 */
  mapLoadMs: number | null;
  mapLoadSource: 'mark' | 'proxy' | null;
  mapIdleMs: number | null;
  /** タイル（OpenFreeMap）の最後の応答。初回表示に要るタイルが揃った時刻の目安 */
  tilesSettledMs: number | null;
  fcpMs: number | null;
  lcpMs: number | null;
  longTaskMs: number;
  totalBytes: number;
  categories: Record<Category, CategoryStat>;
  mapStyleRequests: number;
  tileJsonRequests: number;
  /** CDP では worker 本体の通信があったのに、Resource Timing に見つからなかった（worker の転送量は 0 のままで、信用できない） */
  workerBytesMissing?: boolean;
  /** 古い版の結果だけにある：worker 本体の大きさを、同じ URL を取り直した大きさで補った（推定） */
  workerBytesEstimated?: boolean;
  consoleWarnings: string[];
  screenshot: string;
}

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

/** ページ側で時刻を記録する。GPS の API には触れない */
const INIT_SCRIPT = `(() => {
  const w = window;
  w.__perf = { interactive: null, canvas: null, fcp: null, lcp: null, longTask: 0 };
  const check = () => {
    const p = w.__perf;
    if (p.interactive === null) {
      const b = document.querySelector('button[aria-label^="検索条件を開く"]');
      if (b && !b.disabled) p.interactive = performance.now();
    }
    if (p.canvas === null && document.querySelector('.maplibregl-canvas')) p.canvas = performance.now();
  };
  new MutationObserver(check).observe(document, { childList: true, subtree: true, attributes: true });
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (e.name === 'first-contentful-paint') w.__perf.fcp = e.startTime;
    }).observe({ type: 'paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__perf.lcp = e.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__perf.longTask += e.duration;
    }).observe({ type: 'longtask', buffered: true });
  } catch {}
})();`;

interface Throttle {
  latency: number;
  down: number;
  up: number;
}

/** CDP で見た1つの通信（requestId ごと）。時刻は CDP の単調時計（秒）と、開始の実時刻（秒） */
interface NetEntry {
  url: string;
  isNavigation: boolean;
  wallStart: number;
  monoStart: number;
  monoEnd: number | null;
  status: number | null;
  fromCache: boolean;
  /** ネットワークで受け取った大きさ（圧縮後、ヘッダー込み）。キャッシュから返ったものは 0 に近い */
  bytes: number;
  /** dataReceived の合計（loadingFinished の値が小さすぎる通信の補い。worker の本体など） */
  received: number;
}

/**
 * ページと worker の通信を CDP の Network イベントで記録する。
 * Playwright の Request は worker のタイル取得を重複して報告し、ヘッダーの大きさやキャッシュかどうかを
 * 正しく取れないことがあった（I-19 で確認）ため、Chromium の値（encodedDataLength 等）をそのまま使う。
 */
class NetworkLog {
  private readonly entries = new Map<string, NetEntry>();

  handle(fromPage: boolean, method: string, params: Record<string, unknown>) {
    const id = String(params.requestId ?? '');
    if (!id) return;
    if (method === 'Network.requestWillBeSent') {
      const request = params.request as { url: string };
      if (this.entries.has(id)) return; // リダイレクトは最初の URL のまま扱う
      this.entries.set(id, {
        url: request.url,
        isNavigation: fromPage && params.type === 'Document',
        wallStart: Number(params.wallTime),
        monoStart: Number(params.timestamp),
        monoEnd: null,
        status: null,
        fromCache: false,
        bytes: 0,
        received: 0,
      });
      return;
    }
    const entry = this.entries.get(id);
    if (!entry) return;
    if (method === 'Network.responseReceived') {
      const response = params.response as {
        status: number;
        fromDiskCache?: boolean;
        fromPrefetchCache?: boolean;
      };
      entry.status = response.status;
      if (response.fromDiskCache || response.fromPrefetchCache)
        entry.fromCache = true;
    } else if (method === 'Network.responseReceivedExtraInfo') {
      // ネットワークで受けた応答だけに来る。worker 本体は responseReceived が来ない回があるので、ここでも状態を取る
      // （逆に responseReceived は、キャッシュから読んだ回にも status 200・大きさ 0 で来ることがある）
      entry.status ??= Number(params.statusCode);
    } else if (method === 'Network.dataReceived') {
      entry.received += Number(params.encodedDataLength ?? 0);
    } else if (method === 'Network.requestServedFromCache') {
      entry.fromCache = true;
    } else if (
      method === 'Network.loadingFinished' ||
      method === 'Network.loadingFailed'
    ) {
      entry.monoEnd = Number(params.timestamp);
      if (method === 'Network.loadingFinished')
        entry.bytes = Math.max(
          Number(params.encodedDataLength ?? 0),
          entry.received,
        );
    }
  }

  list(): NetEntry[] {
    return [...this.entries.values()];
  }
}

const NETWORK_EVENTS = [
  'Network.requestWillBeSent',
  'Network.responseReceived',
  'Network.requestServedFromCache',
  'Network.responseReceivedExtraInfo',
  'Network.dataReceived',
  'Network.loadingFinished',
  'Network.loadingFailed',
] as const;

/**
 * 通信の記録を始め、指定があれば通信制限・CPU の制限をかける。
 * worker（MapLibre はタイルを worker で取る）にも自動で繋いで、記録と制限を同じようにする。
 * 2026-12-06 の確認では、ページへの制限だけでも worker のタイル取得に効いていた（--verify-throttle）。
 */
async function attachNetwork(
  page: Page,
  context: BrowserContext,
  options: { throttle: Throttle | null; cpu: number; throttleWorkers: boolean },
): Promise<{ cdp: CDPSession; log: NetworkLog }> {
  const cdp = await context.newCDPSession(page);
  const log = new NetworkLog();
  for (const event of NETWORK_EVENTS)
    cdp.on(event, (params) =>
      log.handle(true, event, params as unknown as Record<string, unknown>),
    );
  await cdp.send('Network.enable');
  const conditions = options.throttle && {
    offline: false,
    latency: options.throttle.latency,
    downloadThroughput: options.throttle.down / 8,
    uploadThroughput: options.throttle.up / 8,
  };
  if (conditions)
    await cdp.send('Network.emulateNetworkConditions', conditions);
  if (options.cpu > 1)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: options.cpu });

  let id = 1;
  const send = (sessionId: string, method: string, params: object) =>
    cdp
      .send('Target.sendMessageToTarget', {
        sessionId,
        message: JSON.stringify({ id: id++, method, params }),
      })
      .catch(() => undefined);
  // worker は起動直後に止めておき、記録（と制限）を始めてから動かす。
  // 止めないと、worker 本体のスクリプトの取得を記録し損ねる
  cdp.on('Target.attachedToTarget', (event) => {
    void (async () => {
      if (event.targetInfo.type === 'worker') {
        await send(event.sessionId, 'Network.enable', {});
        if (conditions && options.throttleWorkers)
          await send(
            event.sessionId,
            'Network.emulateNetworkConditions',
            conditions,
          );
      }
      await send(event.sessionId, 'Runtime.runIfWaitingForDebugger', {});
    })();
  });
  cdp.on('Target.receivedMessageFromTarget', (event) => {
    const message = JSON.parse(event.message) as {
      method?: string;
      params?: Record<string, unknown>;
    };
    if (message.method && message.params)
      log.handle(false, message.method, message.params);
  });
  await cdp.send('Target.setAutoAttach', {
    autoAttach: true,
    waitForDebuggerOnStart: true,
    flatten: false,
  });
  return { cdp, log };
}

/** ページを開き、地図とタイルの通信が落ち着くまで待つ。コンソールの警告・エラーを返す */
async function visit(page: Page, url: string): Promise<string[]> {
  const warnings: string[] = [];
  const onConsole = (msg: { type(): string; text(): string }) => {
    if (msg.type() === 'warning' || msg.type() === 'error')
      warnings.push(`${msg.type()}: ${msg.text()}`);
  };
  let sawPbf = false;
  let lastTileActivity = Date.now();
  const onTile = (request: Request) => {
    const category = categorize(request.url(), false);
    if (category === 'pbf') sawPbf = true;
    if (new URL(request.url()).hostname === TILE_HOST)
      lastTileActivity = Date.now();
  };
  page.on('console', onConsole);
  page.on('request', onTile);
  page.on('requestfinished', onTile);
  await page.goto(url, { waitUntil: 'load', timeout: 120_000 });
  // 地図が idle になる（mark がある版）か、タイルの通信が 3 秒止まるまで待つ（最大 90 秒）
  const started = Date.now();
  while (Date.now() - started < 90_000) {
    await page.waitForTimeout(500);
    const idle = await page.evaluate<boolean>(
      `performance.getEntriesByName('lespot:map-idle').length > 0`,
    );
    if (idle && Date.now() - lastTileActivity > 1_000) break;
    if (sawPbf && Date.now() - lastTileActivity > 3_000) break;
  }
  page.off('console', onConsole);
  page.off('request', onTile);
  page.off('requestfinished', onTile);
  return warnings;
}

function emptyStats(): Record<Category, CategoryStat> {
  return Object.fromEntries(
    CATEGORIES.map((c) => [
      c,
      { count: 0, bytes: 0, notModified: 0, cached: 0 },
    ]),
  ) as Record<Category, CategoryStat>;
}

async function summarizeRun(
  page: Page,
  log: NetworkLog,
): Promise<
  Omit<RunResult, 'profile' | 'mode' | 'run' | 'consoleWarnings' | 'screenshot'>
> {
  const timeOrigin = await page.evaluate<number>(`performance.timeOrigin`);
  const categories = emptyStats();
  let firstPbf: number | null = null;
  let tilesSettled: number | null = null;
  let mapStyleRequests = 0;
  let tileJsonRequests = 0;
  for (const entry of log.list()) {
    let category: Category;
    try {
      category = categorize(entry.url, entry.isNavigation);
    } catch {
      continue; // data: など
    }
    if (entry.url.startsWith('data:') || entry.url.startsWith('blob:'))
      continue;
    const stat = categories[category];
    stat.count += 1;
    if (category === 'mapStyle') mapStyleRequests += 1;
    if (category === 'tileJson') tileJsonRequests += 1;
    if (entry.status === 304) stat.notModified += 1;
    if (entry.fromCache) stat.cached += 1;
    // worker 本体は CDP が本文の大きさを報告せず、キャッシュから読んだ回も status 200 で来ることがある。
    // そのため大きさは CDP では数えず、下でページの Resource Timing の transferSize から数える。
    // 件数・304・キャッシュの列は、ほかの種類と同じく CDP の記録（requestId ごと）から数える
    if (category !== 'worker') stat.bytes += entry.bytes;
    if (entry.monoEnd !== null && entry.status !== null) {
      const end =
        (entry.wallStart + (entry.monoEnd - entry.monoStart)) * 1000 -
        timeOrigin;
      if (category === 'pbf' && (firstPbf === null || end < firstPbf))
        firstPbf = end;
      if (new URL(entry.url).hostname === TILE_HOST)
        tilesSettled = Math.max(tilesSettled ?? 0, end);
    }
  }
  // 文字列で渡す（tsx が関数に足す __name がページ側に無いため）。
  // worker 本体の転送量：ネットワークで取った回だけ transferSize が正になり、キャッシュから読んだ回は 0。
  // MapLibre は worker を3つ起こすが、ネットワークで取るのは1回で、残りは同じ取得を分け合う（0 になる）
  const resources = await page.evaluate<
    { name: string; transferSize: number }[]
  >(
    `performance.getEntriesByType('resource')
      .map((e) => ({ name: e.name, transferSize: e.transferSize }))`,
  );
  const workerEntries = resources.filter((e) => {
    try {
      return isWorkerScript(new URL(e.name));
    } catch {
      return false;
    }
  });
  categories.worker.bytes = workerEntries.reduce(
    (sum, e) => sum + e.transferSize,
    0,
  );
  const workerBytesMissing =
    categories.worker.count > 0 && workerEntries.length === 0;
  if (workerBytesMissing)
    console.warn(
      `警告：CDP では worker 本体の通信が ${categories.worker.count}件あったが、Resource Timing に見つからない。この回の worker の転送量は 0 のままで、信用できない`,
    );
  const page_ = await page.evaluate<{
    interactive: number | null;
    canvas: number | null;
    fcp: number | null;
    lcp: number | null;
    longTask: number;
    load: number | null;
    idle: number | null;
  }>(`({
    ...window.__perf,
    load: performance.getEntriesByName('lespot:map-load')[0]?.startTime ?? null,
    idle: performance.getEntriesByName('lespot:map-idle')[0]?.startTime ?? null,
  })`);
  let mapLoadMs: number | null = page_.load;
  let mapLoadSource: RunResult['mapLoadSource'] =
    mapLoadMs === null ? null : 'mark';
  if (mapLoadMs === null && page_.canvas !== null && firstPbf !== null) {
    mapLoadMs = Math.max(page_.canvas, firstPbf);
    mapLoadSource = 'proxy';
  }
  const round = (v: number | null) => (v === null ? null : Math.round(v));
  return {
    interactiveMs: round(page_.interactive),
    firstPbfMs: round(firstPbf),
    mapLoadMs: round(mapLoadMs),
    mapLoadSource,
    mapIdleMs: round(page_.idle),
    tilesSettledMs: round(tilesSettled),
    fcpMs: round(page_.fcp),
    lcpMs: round(page_.lcp),
    longTaskMs: Math.round(page_.longTask),
    totalBytes: CATEGORIES.reduce((sum, c) => sum + categories[c].bytes, 0),
    categories,
    mapStyleRequests,
    tileJsonRequests,
    ...(workerBytesMissing ? { workerBytesMissing } : {}),
  };
}

function stats(values: (number | null)[]) {
  const v = values.filter((x): x is number => x !== null).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const mid = Math.floor(v.length / 2);
  const median =
    v.length % 2 ? v[mid]! : Math.round((v[mid - 1]! + v[mid]!) / 2);
  return { median, min: v[0]!, max: v[v.length - 1]!, n: v.length };
}

function fmt(s: ReturnType<typeof stats>, unit: 'ms' | 'kB'): string {
  if (!s) return '-';
  const f = (x: number) => (unit === 'kB' ? (x / 1024).toFixed(1) : String(x));
  return `${f(s.median)} (${f(s.min)}–${f(s.max)})`;
}

function markdown(label: string, url: string, results: RunResult[]): string {
  const lines: string[] = [
    `# 地図の初回表示の計測：${label}`,
    '',
    `- 対象：${url}`,
    `- 日時：${new Date().toISOString()}`,
    '- 値は 中央値（最小–最大）。時間はナビゲーション開始からの ms、転送量は圧縮後（ヘッダー込み）の kB',
    '',
    '| 条件 | 回数 | 操作できるまで | FCP | LCP | 最初の pbf | 地図の load | 最初の idle | タイルが揃う | longtask 合計 | 転送量 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  const groups = new Map<string, RunResult[]>();
  for (const r of results) {
    const key = `${r.profile} ${r.mode}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  for (const [key, rs] of groups) {
    const source = [...new Set(rs.map((r) => r.mapLoadSource))].join('/');
    lines.push(
      `| ${key} | ${rs.length} | ${fmt(stats(rs.map((r) => r.interactiveMs)), 'ms')} | ${fmt(stats(rs.map((r) => r.fcpMs)), 'ms')} | ${fmt(stats(rs.map((r) => r.lcpMs)), 'ms')} | ${fmt(stats(rs.map((r) => r.firstPbfMs)), 'ms')} | ${fmt(stats(rs.map((r) => r.mapLoadMs)), 'ms')} [${source}] | ${fmt(stats(rs.map((r) => r.mapIdleMs)), 'ms')} | ${fmt(stats(rs.map((r) => r.tilesSettledMs)), 'ms')} | ${fmt(stats(rs.map((r) => r.longTaskMs)), 'ms')} | ${fmt(stats(rs.map((r) => r.totalBytes)), 'kB')} |`,
    );
  }
  lines.push(
    '',
    '## 種類別の転送量（中央値 kB、件数、304、キャッシュ）',
    '',
    `| 条件 | ${CATEGORIES.join(' | ')} |`,
    `| --- | ${CATEGORIES.map(() => '---').join(' | ')} |`,
  );
  for (const [key, rs] of groups) {
    const cells = CATEGORIES.map((c) => {
      const b = stats(rs.map((r) => r.categories[c].bytes));
      const n = stats(rs.map((r) => r.categories[c].count));
      const nm = stats(rs.map((r) => r.categories[c].notModified));
      const ca = stats(rs.map((r) => r.categories[c].cached));
      if (!n || n.median === 0) return '-';
      return `${((b?.median ?? 0) / 1024).toFixed(1)} / ${n.median}件 / 304:${nm?.median ?? 0} / c:${ca?.median ?? 0}`;
    });
    lines.push(`| ${key} | ${cells.join(' | ')} |`);
  }
  const styleCounts = [...new Set(results.map((r) => r.mapStyleRequests))];
  const tileJsonCounts = [...new Set(results.map((r) => r.tileJsonRequests))];
  lines.push(
    '',
    `- 1回の訪問での /map-style.json の取得回数：${styleCounts.join(', ')}、TileJSON：${tileJsonCounts.join(', ')}`,
  );
  lines.push(
    '- worker 本体の転送量は、CDP が本文の大きさを報告しないため、ページの Resource Timing の transferSize（キャッシュから読んだものは 0）の合計から数えた。worker の「c:」（キャッシュ）の列は CDP の記録から数えており、キャッシュから読んだ回を数えないことがあるので信用できない',
  );
  const missing = results.filter((r) => r.workerBytesMissing).length;
  if (missing > 0)
    lines.push(
      `- ${missing}回で、CDP では worker 本体の通信があったのに Resource Timing に見つからなかった。その回の worker の転送量は 0 のままで、信用できない`,
    );
  if (results.some((r) => r.workerBytesEstimated))
    lines.push(
      '- 古い版で測った結果を含む。その結果の worker 本体の転送量は、同じ URL を取り直した大きさで補った推定で、warm でも取り直したように多く出ていた（誤り。2026-12-06 に確認）',
    );
  return lines.join('\n') + '\n';
}

/**
 * CDP の通信制限が worker のタイル取得に効くかを確かめる。
 * 下りをとても遅く（200kbps）して、pbf の受信にかかった時間から実効の速さを出す。
 * throttleWorkers=false はページだけに制限をかけ、true は worker にも個別に送る。
 */
async function verifyThrottle(url: string, throttleWorkers: boolean) {
  const browser = await chromium.launch(launchOptions());
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  const { log } = await attachNetwork(page, context, {
    throttle: { latency: 0, down: 200e3, up: 200e3 },
    cpu: 1,
    throttleWorkers,
  });
  await visit(page, url);
  const rows: { url: string; kB: number; kbps: number }[] = [];
  for (const entry of log.list()) {
    if (!entry.url.includes(TILE_HOST) || !entry.url.endsWith('.pbf')) continue;
    if (entry.monoEnd === null || entry.fromCache) continue;
    const ms = (entry.monoEnd - entry.monoStart) * 1000;
    rows.push({
      url: entry.url,
      kB: Math.round(entry.bytes / 102.4) / 10,
      kbps: Math.round((entry.bytes * 8) / ms),
    });
  }
  await browser.close();
  return rows;
}

function launchOptions() {
  const executablePath = process.env.E2E_CHROMIUM_PATH;
  return executablePath ? { executablePath } : {};
}

async function main() {
  const url = argValue('url') ?? 'https://lespot.zakkolab.com/';
  const runs = Number(argValue('runs') ?? 5);
  if (!Number.isSafeInteger(runs) || runs < 1)
    throw new Error(
      `--runs は1以上の整数で指定してください: ${argValue('runs')}`,
    );
  const label = argValue('label') ?? 'run';
  const outDir = argValue('out') ?? join(tmpdir(), 'lespot-perf');
  const profiles = (argValue('profiles') ?? 'mobile,desktop').split(',');
  const modes = (argValue('modes') ?? 'cold,warm').split(',') as (
    'cold' | 'warm'
  )[];
  mkdirSync(outDir, { recursive: true });

  const json = join(outDir, `${label}.json`);
  const md = join(outDir, `${label}.md`);
  const write = (results: RunResult[]) => {
    writeFileSync(json, JSON.stringify({ url, label, results }, null, 2));
    writeFileSync(md, markdown(label, url, results));
  };

  // 条件ごとに分けて測った JSON を1つの表にまとめる：--merge a.json,b.json
  const merge = argValue('merge');
  if (merge) {
    const results = merge
      .split(',')
      .flatMap(
        (file) =>
          (JSON.parse(readFileSync(file, 'utf8')) as { results: RunResult[] })
            .results,
      );
    write(results);
    console.log(markdown(label, url, results));
    console.log(`書き出し：${json}\n          ${md}`);
    return;
  }

  if (process.argv.includes('--verify-throttle')) {
    for (const throttleWorkers of [false, true]) {
      const rows = await verifyThrottle(url, throttleWorkers);
      console.log(
        `worker にも個別に制限を送る=${throttleWorkers}：ネットワークで取った pbf ${rows.length}件（下り200kbps に制限、並列で分け合う）`,
      );
      for (const r of rows) console.log(`  ${r.kB}kB ${r.kbps}kbps ${r.url}`);
    }
    return;
  }

  const results: RunResult[] = [];
  for (const profile of PROFILES.filter((p) => profiles.includes(p.name))) {
    for (const mode of modes) {
      for (let run = 1; run <= runs; run++) {
        const browser = await chromium.launch(launchOptions());
        const context = await browser.newContext({
          ...profile.context,
          serviceWorkers: 'block',
        });
        await context.addInitScript(INIT_SCRIPT);
        const page = await context.newPage();
        if (mode === 'warm') {
          // 1回目（キャッシュを作る）は制限なしで読み、記録しない
          await visit(page, url);
        }
        const { cdp, log } = await attachNetwork(page, context, {
          throttle: profile,
          cpu: profile.cpu,
          throttleWorkers: true,
        });
        const warnings = await visit(page, url);
        const summary = await summarizeRun(page, log);
        const screenshot = join(
          outDir,
          `${label}-${profile.name}-${mode}-${run}.png`,
        );
        await page.screenshot({ path: screenshot });
        await cdp.detach().catch(() => undefined);
        await browser.close();
        const result: RunResult = {
          profile: profile.name,
          mode,
          run,
          ...summary,
          consoleWarnings: warnings,
          screenshot,
        };
        results.push(result);
        // 途中で止まっても、それまでの結果が残るよう毎回書き出す
        write(results);
        console.log(
          `${profile.name} ${mode} #${run}: 操作 ${result.interactiveMs}ms, pbf ${result.firstPbfMs}ms, load ${result.mapLoadMs}ms(${result.mapLoadSource}), タイル ${result.tilesSettledMs}ms, ${(result.totalBytes / 1024).toFixed(1)}kB, style ${result.mapStyleRequests}回, TileJSON ${result.tileJsonRequests}回, 警告 ${warnings.length}`,
        );
      }
    }
  }
  console.log(`\n${markdown(label, url, results)}`);
  console.log(`書き出し：${json}\n          ${md}`);
}

await main();
