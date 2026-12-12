import {
  AUTH_BASE_PATH,
  authConfigured,
  createAuth,
  enabledProviders,
} from './auth';
import type { Env } from './d1';
import {
  PUBLIC_CACHE_MS,
  apiHeaders,
  authorized,
  badOrigin,
  failureResponse,
  json,
  keyRequired,
  logFailure,
  notAllowed,
  notFound,
  publicJson,
  sameOrigin,
  tooLarge,
} from './http';
import { getSessionUser, type GetUser } from './session';
import { loadStored, replaceStored } from './spotStore';
import { handleSubmissionApi } from './submissionApi';
import { handleUserApi } from './userApi';

// Cloudflare Workers の入口。/api/* だけを処理し、それ以外は静的ファイル（dist/）を返す。
// 現行の Vercel Functions（api/spots.ts, api/admin/spots.ts）と同じ入出力にしている。

// 管理画面の保存はスポット全件を送る。スキーマの上限500件で約1MB（2026-12-12、158件で約309KB）なので、
// 余裕を見て2MBまで受け付ける。Content-Length（バイト）と本文の文字数の両方で確かめる。
const MAX_ADMIN_SPOTS_BODY = 2_000_000;

/**
 * 公開スポットの応答を同じWorkerインスタンス内で60秒だけ使い回し、D1の読み込み行数を抑える。
 * 管理画面から保存したときは消す（別インスタンスでは最大60秒古い内容が出る）。
 */
let publicSpotsCache: { body: string; expires: number } | null = null;

export function clearPublicSpotsCache(): void {
  publicSpotsCache = null;
}

async function getSpots(request: Request, env: Env): Promise<Response> {
  try {
    const now = Date.now();
    if (!publicSpotsCache || publicSpotsCache.expires <= now) {
      const body = JSON.stringify((await loadStored(env.DB)).data);
      publicSpotsCache = { body, expires: now + PUBLIC_CACHE_MS };
    }
    return publicJson(publicSpotsCache.body);
  } catch (error) {
    logFailure(request, error);
    return json({ error: 'スポットを取得できませんでした' }, 503);
  }
}

async function adminGet(request: Request, env: Env): Promise<Response> {
  if (!(await authorized(request, env))) return keyRequired();
  try {
    return json(await loadStored(env.DB));
  } catch (error) {
    logFailure(request, error);
    return json({ error: 'DB読み込みに失敗しました' }, 503);
  }
}

async function adminPut(request: Request, env: Env): Promise<Response> {
  if (!(await authorized(request, env))) return keyRequired();
  // 書き込みは Bearer トークンに加えて同一オリジンからの送信だけを受け付ける
  if (!sameOrigin(request)) return badOrigin();
  // 本文は readJson() を使わずにここで読む。readJson() は大きすぎるときに文字列 'too_large' を返すため、
  // 本文が JSON の文字列 "too_large" のとき 400 ではなく 413 になってしまう（応答を変えないため残している）。
  if (
    (Number(request.headers.get('content-length')) || 0) > MAX_ADMIN_SPOTS_BODY
  )
    return tooLarge();
  try {
    const body = await request.text();
    if (body.length > MAX_ADMIN_SPOTS_BODY) return tooLarge();
    const payload: unknown = JSON.parse(body);
    if (!payload || typeof payload !== 'object')
      throw new SyntaxError('Invalid JSON');
    const record = payload as Record<string, unknown>;
    if (
      typeof record.revision !== 'number' ||
      !Number.isSafeInteger(record.revision)
    )
      throw new SyntaxError('Invalid revision');
    const saved = await replaceStored(env.DB, record.revision, record.data);
    if (saved) clearPublicSpotsCache();
    if (!saved) return json({ error: '更新競合です。再読込してください' }, 409);
    return json(saved);
  } catch (error) {
    return failureResponse(
      request,
      error,
      '入力内容が不正です。必須項目や日付を確認してください',
      '保存できませんでした',
    );
  }
}

export async function handleRequest(
  request: Request,
  env: Env,
  getUser: GetUser = getSessionUser,
): Promise<Response> {
  const { pathname } = new URL(request.url);
  const method = request.method;
  if (pathname === '/api/spots') {
    if (method === 'GET') return getSpots(request, env);
    return notAllowed();
  }
  if (pathname === '/api/admin/spots') {
    if (method === 'GET') return adminGet(request, env);
    if (method === 'PUT') return adminPut(request, env);
    return notAllowed();
  }
  if (pathname === '/api/auth-providers') {
    // 画面に出すログインボタンを決めるため、設定済みのログイン方法だけを返す（秘密の値は返さない）
    return json(
      authConfigured(env)
        ? enabledProviders(env)
        : { google: false, line: false },
    );
  }
  if (
    pathname === AUTH_BASE_PATH ||
    pathname.startsWith(`${AUTH_BASE_PATH}/`)
  ) {
    if (!authConfigured(env))
      return json({ error: 'ログインは準備中です' }, 503);
    const response = await createAuth(env).handler(request);
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
  if (pathname.startsWith('/api/')) {
    const response =
      (await handleSubmissionApi(request, env, getUser)) ??
      (await handleUserApi(request, env, getUser));
    return response ?? notFound();
  }
  return serveAsset(request, env, pathname);
}

/**
 * 静的ファイル。Worker に来るのは、dist/ に無いファイルへの要求と、GET・HEAD 以外の要求（ある静的ファイルは
 * Cloudflare が Worker を通さずに返す。wrangler.jsonc の not_found_handling: "none"）。
 * - 無い /assets/*（デプロイ前から開いていたタブが古いハッシュのファイルを取りに行くときなど）は、
 *   保存しない 404。index.html を返すと public/_headers の /assets/* の1年キャッシュ（immutable）が付き、
 *   そのURLに HTML が残って、同じハッシュに戻したとき（rollback）にも読めなくなる。
 * - それ以外（画面の URL）は今までの SPA の設定と同じく index.html（/ の no-cache が付く）。
 */
async function serveAsset(
  request: Request,
  env: Env,
  pathname: string,
): Promise<Response> {
  const asset = await env.ASSETS.fetch(request);
  if (pathname.startsWith('/assets/'))
    return asset.status === 404 ||
      asset.headers.get('content-type')?.includes('text/html')
      ? missingAsset()
      : asset;
  if (asset.status !== 404) return asset;
  // index.html を返すのは GET・HEAD だけ。それ以外は 1回目の応答（404 など）をそのまま返す。
  // 1回目で本文を読み終えているため、取り直しには本文を渡さない（渡すと disturbed で 500 になる）。
  if (request.method !== 'GET' && request.method !== 'HEAD') return asset;
  return env.ASSETS.fetch(
    new Request(new URL('/', request.url), {
      method: request.method,
      headers: request.headers,
    }),
  );
}

function missingAsset(): Response {
  return new Response('Not Found', {
    status: 404,
    headers: { ...apiHeaders, 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

export default {
  // Workers は第3引数に実行コンテキストを渡すため、getUser と取り違えないよう包む
  fetch: (request: Request, env: Env): Promise<Response> =>
    handleRequest(request, env),
};
