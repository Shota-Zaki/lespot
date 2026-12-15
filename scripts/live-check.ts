/**
 * 公開中のLeSpot（Cloudflare Workers ＋ D1）と地図タイルの稼働点検。
 * 入口は scripts/check-live.ts（`npm run check:live`）。手順は docs/OPERATIONS.md。
 *
 * 決まり：
 * - 読むだけ。リクエストはすべて GET で、ヘッダー（管理キー・Cookie など）を付けない。
 * - 応答の本文は結果に出さない（件数と状態コードだけ）。利用者の投稿や口コミを残さないため。
 * - 現在地（GPS）は扱わない。
 */
import { ZodError } from 'zod';
import { isFresh, parseDataset } from '../src/lib/validation';

export type LiveLevel = 'OK' | 'WARN' | 'FAIL';

export interface LiveResult {
  group: '画面' | '公開API' | '認証' | '外部（タイル）';
  name: string;
  level: LiveLevel;
  detail: string;
}

export interface LiveCheckOptions {
  /** 例：https://lespot.zakkolab.com（末尾の / はあってもなくてもよい） */
  baseUrl: string;
  fetch: typeof fetch;
  /** 手元の dist/index.html。あれば配信中の画面の版と比べる */
  distIndexHtml?: string;
  /** 手元の data/spots/ の件数。あれば公開中の件数と比べる */
  localSpotCount?: number;
  /** 確認期限の判定に使う日付（テスト用）。既定は今日（UTC） */
  today?: string;
  /**
   * FAIL の点検のやり直し。既定はやり直さない（入口の scripts/check-live.ts が有効にする）。
   * delaysMs の数だけ、FAIL を含む点検のまとまりを待ってからやり直す（例：[5000, 10000] は5秒後と、その10秒後）。
   * 【重大】の FAIL と、WARN だけのまとまり（地図タイル）はやり直さない。sleep はテストで待たないためのもの
   */
  retry?: {
    delaysMs: readonly number[];
    sleep?: (ms: number) => Promise<void>;
  };
}

/** やり直しで FAIL が無くなった項目の detail の先頭（その項目は WARN にする） */
export const RECOVERED = '再試行で回復';
const CRITICAL = '【重大】';

/**
 * 地図のスタイル（自サイトの public/map-style.json。src/lib/roadMapStyle.ts の MAP_STYLE_PATH）と、
 * スタイルが参照するベクタータイルの TileJSON
 */
export const MAP_STYLE_PATH = '/map-style.json';
export const TILE_JSON_URL = 'https://tiles.openfreemap.org/planet';

/** 認証なしで開くと401になるべきAPI */
export const PROTECTED_PATHS = [
  '/api/admin/spots',
  '/api/admin/reviews',
  '/api/admin/submissions',
  '/api/submissions/pending',
  '/api/favorites',
] as const;

const TIMEOUT_MS = 10_000;

/** 画面の入口の JS（Vite が出力する <script type="module" src="/assets/…js">） */
export function mainScriptPath(html: string): string | null {
  for (const match of html.matchAll(/<script\b[^>]*>/gi)) {
    const tag = match[0];
    if (!/type\s*=\s*["']module["']/i.test(tag)) continue;
    const src = /\ssrc\s*=\s*["'](\/assets\/[^"']+\.js)["']/i.exec(tag);
    if (src) return src[1]!;
  }
  return null;
}

function isHtml(res: Response): boolean {
  return (res.headers.get('content-type') ?? '').includes('text/html');
}

function isRedirect(res: Response): boolean {
  return res.status >= 300 && res.status < 400;
}

/** 状態コードの説明。転送（3xx）はそれと分かるように書く */
function statusLabel(res: Response): string {
  return isRedirect(res) ? `転送 ${res.status}` : `状態 ${res.status}`;
}

/** admin.html の目印（admin.html の <title> と、Vite が出力する管理画面の入口 JS） */
export const ADMIN_TITLE = '<title>LeSpot 管理画面</title>';

/**
 * 管理画面の HTML か。SPA のフォールバック（wrangler.jsonc の not_found_handling）で
 * admin.html が無くても index.html が 200 で返るため、状態コードだけでは判定しない。
 */
export function isAdminHtml(html: string): boolean {
  return (
    html.includes(ADMIN_TITLE) ||
    (mainScriptPath(html)?.startsWith('/assets/admin-') ?? false)
  );
}
/** 例外の説明。応答の本文が混ざらないよう、JSON・形式の誤りは中身を出さずに要約する */
function message(error: unknown): string {
  if (error instanceof ZodError)
    return `形式が違います（${error.issues.length}件。最初は ${error.issues[0]?.path.join('.') || '全体'}）`;
  if (error instanceof SyntaxError) return 'JSONとして読めません';
  if (error instanceof Error)
    return error.name === 'TimeoutError'
      ? `${TIMEOUT_MS / 1000}秒以内に応答がありません`
      : error.message.slice(0, 200);
  return String(error).slice(0, 200);
}

export async function runLiveChecks(
  options: LiveCheckOptions,
): Promise<LiveResult[]> {
  const base = options.baseUrl.replace(/\/+$/, '');
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const results: LiveResult[] = [];
  /** いま点検しているまとまりの結果の置き場（やり直しのため、まとまりごとに分ける） */
  let sink: LiveResult[] = results;
  const add = (
    group: LiveResult['group'],
    name: string,
    level: LiveLevel,
    detail: string,
  ) => sink.push({ group, name, level, detail });

  /** いまの項目（step）で受け取った応答の状態コード。応答の後の失敗の説明に入れる */
  let seen: { status?: number } = {};

  /**
   * GET だけ。ヘッダーは付けない。
   * 転送は、画面（/・JS・/admin.html）ではたどり、API では たどらずに 3xx のまま受け取る。
   */
  const get = async (url: string, redirect: RequestRedirect = 'follow') => {
    const target = seen;
    const res = await options.fetch(url, {
      method: 'GET',
      redirect,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    target.status = res.status;
    return res;
  };

  /**
   * 1項目を調べる。例外（通信失敗・タイムアウト・JSONの解析失敗）は失敗時の段階にする。
   * 応答を受け取った後の失敗（JSON として読めない・形式が違う）は、状態コードを添える（本文は出さない）
   */
  async function step(
    group: LiveResult['group'],
    name: string,
    onError: LiveLevel,
    body: () => Promise<void>,
  ) {
    const outer = seen;
    const own: { status?: number } = {};
    seen = own;
    try {
      await body();
    } catch (error) {
      const status = own.status === undefined ? '' : `（状態 ${own.status}）`;
      add(group, name, onError, `確認できません：${message(error)}${status}`);
    } finally {
      seen = outer;
    }
  }

  const delays = options.retry?.delaysMs ?? [];
  const sleep =
    options.retry?.sleep ??
    ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));

  /** まとまりを1回点検し、その結果を返す */
  async function attempt(body: () => Promise<void>): Promise<LiveResult[]> {
    const outer = sink;
    const out: LiveResult[] = [];
    sink = out;
    try {
      await body();
    } finally {
      sink = outer;
    }
    return out;
  }

  /** やり直すのは、FAIL があり、【重大】の FAIL も「省略」（通信していない）も無いまとまりだけ */
  const retryable = (list: readonly LiveResult[]) =>
    list.some((r) => r.level === 'FAIL') &&
    !list.some(
      (r) =>
        (r.level === 'FAIL' && r.detail.includes(CRITICAL)) ||
        r.detail.startsWith('省略'),
    );

  /**
   * 点検のまとまり（1回の通信のまとまり）。FAIL があれば、retry の待ち時間の数だけやり直す。
   * やり直しで FAIL が無くなれば、最初に FAIL だった項目を WARN（再試行で回復）にし、最初の detail を残す。
   * 最後まで FAIL なら、最後の結果の FAIL にやり直しの回数を添える
   */
  async function unit(body: () => Promise<void>) {
    const first = await attempt(body);
    let last = first;
    let tries = 0;
    while (tries < delays.length && retryable(last)) {
      await sleep(delays[tries]!);
      tries += 1;
      last = await attempt(body);
    }
    if (tries === 0) {
      results.push(...last);
      return;
    }
    const failed = last.some((r) => r.level === 'FAIL');
    for (const r of last) {
      const before = first.find(
        (f) => f.level === 'FAIL' && f.group === r.group && f.name === r.name,
      );
      if (failed)
        results.push(
          r.level === 'FAIL'
            ? { ...r, detail: `${r.detail}（再試行${tries}回でも失敗）` }
            : r,
        );
      else if (before)
        results.push({
          ...r,
          level: 'WARN',
          detail: `${RECOVERED}（${tries}回目）。最初：${before.detail}`,
        });
      else results.push(r);
    }
  }

  /**
   * トップページに接続できない・時間切れなら、残りの自サイトの項目は待たずに FAIL として出す
   * （応答のないホストで1項目ごとに10秒待たないため）。自サイトの項目は1つずつ、FAIL ならやり直せるまとまりにする
   */
  let topReached = true;
  async function siteStep(
    group: LiveResult['group'],
    name: string,
    body: () => Promise<void>,
  ) {
    await unit(async () => {
      if (!topReached) {
        add(group, name, 'FAIL', '省略（トップページに届かないため）');
        return;
      }
      await step(group, name, 'FAIL', body);
    });
  }

  // ---- 画面 ----
  // トップページ・セキュリティヘッダー・画面のJS・手元のビルドとの一致は1つのまとまり（やり直すときは / から取り直す。
  // 反映の途中で古い版の HTML が指す JS が 404 になることがあるため）
  await unit(() =>
    step('画面', 'トップページ（/）', 'FAIL', async () => {
      topReached = true;
      let res: Response;
      try {
        res = await get(`${base}/`);
      } catch (error) {
        topReached = false;
        throw error;
      }
      if (res.status !== 200 || !isHtml(res)) {
        add(
          '画面',
          'トップページ（/）',
          'FAIL',
          `状態 ${res.status}、種類 ${res.headers.get('content-type') ?? 'なし'}（200のHTMLを期待）`,
        );
        return;
      }
      // 本文を読み終えてから OK を記録する（読み込みの失敗で OK と FAIL が両方出ないように）
      const html = await res.text();
      add('画面', 'トップページ（/）', 'OK', '200 HTML');

      const missing = [
        res.headers.get('content-security-policy') ? null : 'CSP',
        res.headers.get('x-content-type-options')?.toLowerCase() === 'nosniff'
          ? null
          : 'X-Content-Type-Options: nosniff',
        res.headers.get('referrer-policy') ? null : 'Referrer-Policy',
        res.headers.get('permissions-policy') ? null : 'Permissions-Policy',
      ].filter((x) => x !== null);
      add(
        '画面',
        'セキュリティヘッダー',
        missing.length === 0 ? 'OK' : 'FAIL',
        missing.length === 0
          ? 'CSP・nosniff・Referrer-Policy・Permissions-Policy あり'
          : `ありません：${missing.join('、')}（public/_headers を確認）`,
      );
      // HSTS は 2026-12-12 に追加。デプロイ前の点検で FAIL にしないよう、無ければ WARN にとどめる。
      // max-age は引用符付き（max-age="31536000"。RFC 6797 で許される）も受け入れる
      const hsts = res.headers.get('strict-transport-security');
      const hstsOk =
        !!hsts && /(?:^|;)\s*max-age=("?)[1-9]\d*\1(?:\s*(?:;|$))/i.test(hsts);
      add(
        '画面',
        'HSTS',
        hstsOk ? 'OK' : 'WARN',
        hstsOk
          ? 'Strict-Transport-Security あり'
          : 'Strict-Transport-Security がありません（public/_headers を確認。未デプロイの可能性）',
      );

      const script = mainScriptPath(html);
      if (!script) {
        add('画面', '画面のJS', 'FAIL', 'HTMLに /assets/*.js がありません');
        return;
      }
      await step('画面', '画面のJS', 'FAIL', async () => {
        const js = await get(`${base}${script}`);
        add(
          '画面',
          '画面のJS',
          js.status === 200 ? 'OK' : 'FAIL',
          `${script} が ${js.status}`,
        );
      });

      if (options.distIndexHtml !== undefined) {
        const local = mainScriptPath(options.distIndexHtml);
        add(
          '画面',
          '手元のビルドとの一致',
          local === script ? 'OK' : 'WARN',
          local === script
            ? `同じ版（${script}）`
            : `配信中 ${script}、手元の dist は ${local ?? '不明'}（未デプロイか、手元のビルドが古い）`,
        );
      }
    }),
  );

  await siteStep('画面', '管理画面（/admin.html）', async () => {
    const url = `${base}/admin.html`;
    const res = await get(url);
    // 転送をたどった先が別のサイトなら FAIL（本物の fetch は res.url に最終URLが入る）
    const finalOrigin = new URL(res.url || url).origin;
    if (finalOrigin !== new URL(base).origin) {
      add(
        '画面',
        '管理画面（/admin.html）',
        'FAIL',
        `別のサイトへ転送されました（${finalOrigin}）`,
      );
      return;
    }
    if (res.status !== 200 || !isHtml(res)) {
      add(
        '画面',
        '管理画面（/admin.html）',
        'FAIL',
        `転送後 ${res.status}${isHtml(res) ? ' HTML' : ''}（200のHTMLを期待）`,
      );
      return;
    }
    // 本文は出さない。管理画面の目印があるかだけを見る
    const ok = isAdminHtml(await res.text());
    add(
      '画面',
      '管理画面（/admin.html）',
      ok ? 'OK' : 'FAIL',
      ok
        ? '転送後 200 HTML（管理画面）'
        : '200 HTML ですが管理画面ではありません（admin.html が無く、トップページが返った可能性）',
    );
  });

  // ---- 公開API ----
  await siteStep('公開API', '/api/spots', async () => {
    const res = await get(`${base}/api/spots`, 'manual');
    if (res.status !== 200) {
      add('公開API', '/api/spots', 'FAIL', statusLabel(res));
      return;
    }
    const data = parseDataset(await res.json(), today);
    const count = data.spots.length;
    if (count === 0) {
      add('公開API', '/api/spots', 'FAIL', '200 ですが0件です');
      return;
    }
    add('公開API', '/api/spots', 'OK', `200、${count}件、形式OK`);

    if (options.localSpotCount !== undefined)
      add(
        '公開API',
        '件数（手元の data/spots/ と比較）',
        count === options.localSpotCount ? 'OK' : 'WARN',
        count === options.localSpotCount
          ? `${count}件で一致`
          : `公開中 ${count}件、手元 ${options.localSpotCount}件`,
      );

    const expired = data.spots.filter((s) => !isFresh(s, today)).length;
    add(
      '公開API',
      '確認期限切れ',
      expired === 0 ? 'OK' : 'WARN',
      expired === 0
        ? '0件'
        : `${expired}件（画面では「要確認」と表示される。再確認が必要）`,
    );
  });

  await siteStep('公開API', '/api/submissions', async () => {
    const res = await get(`${base}/api/submissions`, 'manual');
    if (res.status !== 200) {
      add('公開API', '/api/submissions', 'FAIL', statusLabel(res));
      return;
    }
    const body: unknown = await res.json();
    const list =
      body && typeof body === 'object' && 'submissions' in body
        ? body.submissions
        : undefined;
    add(
      '公開API',
      '/api/submissions',
      Array.isArray(list) ? 'OK' : 'FAIL',
      Array.isArray(list)
        ? `200、公開済みの投稿 ${list.length}件`
        : '200 ですが形式が違います（submissions の配列がない）',
    );
  });

  await siteStep('公開API', '/api/auth-providers', async () => {
    const res = await get(`${base}/api/auth-providers`, 'manual');
    if (res.status !== 200) {
      add('公開API', '/api/auth-providers', 'FAIL', statusLabel(res));
      return;
    }
    const body: unknown = await res.json();
    const ok =
      !!body &&
      typeof body === 'object' &&
      'google' in body &&
      'line' in body &&
      typeof body.google === 'boolean' &&
      typeof body.line === 'boolean';
    add(
      '公開API',
      '/api/auth-providers',
      ok ? 'OK' : 'FAIL',
      ok
        ? `200、google=${String((body as { google: boolean }).google)}、line=${String((body as { line: boolean }).line)}`
        : '200 ですが形式が違います（{google, line} の真偽値を期待）',
    );
  });

  // ---- 認証（ログイン・管理キーなしでは開けないこと） ----
  for (const path of PROTECTED_PATHS) {
    await siteStep('認証', `認証なしの ${path}`, async () => {
      const res = await get(`${base}${path}`, 'manual');
      const ok2xx = res.status >= 200 && res.status < 300;
      if (res.status === 401)
        add('認証', `認証なしの ${path}`, 'OK', '401（拒否）');
      else if (ok2xx && isHtml(res))
        // SPA のフォールバックなどで画面の HTML が返った。API が動いていない
        add(
          '認証',
          `認証なしの ${path}`,
          'FAIL',
          `API が応答していません（HTML が返りました。状態 ${res.status}）`,
        );
      else if (ok2xx)
        add(
          '認証',
          `認証なしの ${path}`,
          'FAIL',
          `【重大】認証なしで ${res.status} が返りました。すぐ公開を止める判断へ（docs/OPERATIONS.md）`,
        );
      else
        add(
          '認証',
          `認証なしの ${path}`,
          'FAIL',
          `401を期待、${statusLabel(res)}`,
        );
    });
  }

  // ---- 外部（地図タイル）。止まっても一覧と外部地図リンクは使えるので WARN ----
  // 地図スタイルは自サイトから配信する。トップページに届かなければ通信しない
  if (!topReached)
    add(
      '外部（タイル）',
      '地図スタイル',
      'WARN',
      '省略（トップページに届かないため）',
    );
  else
    await step('外部（タイル）', '地図スタイル', 'WARN', async () => {
      const res = await get(`${base}${MAP_STYLE_PATH}`);
      if (res.status !== 200) {
        add(
          '外部（タイル）',
          '地図スタイル',
          'WARN',
          `${MAP_STYLE_PATH} が ${res.status}`,
        );
        return;
      }
      if (isHtml(res)) {
        // 置いていないと SPA のフォールバックで画面の HTML が返る
        add(
          '外部（タイル）',
          '地図スタイル',
          'WARN',
          `${MAP_STYLE_PATH} がなく、画面の HTML が返りました`,
        );
        return;
      }
      const style = (await res.json()) as {
        version?: unknown;
        layers?: unknown;
        sprite?: unknown;
      };
      const ok = style.version === 8 && Array.isArray(style.layers);
      add(
        '外部（タイル）',
        '地図スタイル',
        ok ? 'OK' : 'WARN',
        ok
          ? `200、レイヤー ${(style.layers as unknown[]).length} 件`
          : '200 ですが形式が違います（version 8 と layers を期待）',
      );
      if (!ok) return;

      // 記号画像（sprite）は版を固定した URL（例：…/sprites/ofm_f384/ofm）なので、
      // OpenFreeMap 側で消えていないかを確かめる。消えていたら npm run map:style で作り直す
      if (
        typeof style.sprite !== 'string' ||
        !style.sprite.startsWith('https://')
      ) {
        add(
          '外部（タイル）',
          '記号画像（sprite）',
          'WARN',
          'スタイルに https の sprite の URL がありません',
        );
        return;
      }
      const spriteUrl = `${style.sprite}.json`;
      await step('外部（タイル）', '記号画像（sprite）', 'WARN', async () => {
        const sprite = await get(spriteUrl);
        if (sprite.status !== 200 || isHtml(sprite)) {
          add(
            '外部（タイル）',
            '記号画像（sprite）',
            'WARN',
            `${spriteUrl} が ${sprite.status}${isHtml(sprite) ? ' HTML' : ''}。npm run map:style で作り直す（docs/OPERATIONS.md）`,
          );
          return;
        }
        const body: unknown = await sprite.json();
        const isObject =
          !!body && typeof body === 'object' && !Array.isArray(body);
        add(
          '外部（タイル）',
          '記号画像（sprite）',
          isObject ? 'OK' : 'WARN',
          isObject
            ? `200、記号 ${Object.keys(body).length} 件`
            : `${spriteUrl} は 200 ですが形式が違います。npm run map:style で作り直す（docs/OPERATIONS.md）`,
        );
      });
    });
  await step('外部（タイル）', 'TileJSON', 'WARN', async () => {
    const res = await get(TILE_JSON_URL);
    if (res.status !== 200) {
      add(
        '外部（タイル）',
        'TileJSON',
        'WARN',
        `${TILE_JSON_URL} が ${res.status}`,
      );
      return;
    }
    const tileJson = (await res.json()) as { vector_layers?: unknown };
    const roads =
      Array.isArray(tileJson.vector_layers) &&
      tileJson.vector_layers.some(
        (layer: unknown) =>
          typeof layer === 'object' &&
          layer !== null &&
          (layer as { id?: unknown }).id === 'transportation',
      );
    add(
      '外部（タイル）',
      'TileJSON',
      roads ? 'OK' : 'WARN',
      roads
        ? '200、道路（transportation）あり'
        : '200 ですが道路のレイヤー（transportation）がありません',
    );
  });

  return results;
}

const MARK = { OK: 'OK  ', WARN: 'WARN', FAIL: 'FAIL' } as const;

/**
 * 結果を表示する行にする（scripts/check-live.ts が1行ずつ出す）。
 * 区分ごとの表 → FAIL の一覧 → 再試行で回復した項目の一覧 → 「結果：」の行。
 * 一覧は、FAIL・回復が1件以上あるときだけ出す（最後の行の近くで、何が落ちたかが分かるように）
 */
export function formatLiveResults(results: readonly LiveResult[]): string[] {
  const lines: string[] = [];
  let group = '';
  for (const r of results) {
    if (r.group !== group) {
      group = r.group;
      lines.push('', `■ ${group}`);
    }
    lines.push(`  ${MARK[r.level]}  ${r.name}：${r.detail}`);
  }
  const fails = results.filter((r) => r.level === 'FAIL');
  const warns = results.filter((r) => r.level === 'WARN');
  const recovered = warns.filter((r) => r.detail.startsWith(RECOVERED));
  const list = (title: string, items: readonly LiveResult[]) => {
    if (items.length === 0) return;
    lines.push('', title);
    for (const r of items) lines.push(`  - ${r.group}／${r.name}：${r.detail}`);
  };
  list(`FAIL の項目（${fails.length}件）`, fails);
  list(`再試行で回復した項目（${recovered.length}件。WARN）`, recovered);
  lines.push(
    '',
    `結果：OK ${results.length - fails.length - warns.length}件、WARN ${warns.length}件、FAIL ${fails.length}件`,
  );
  return lines;
}
