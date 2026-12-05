import { ZodError } from 'zod';
import {
  AUTH_BASE_PATH,
  authConfigured,
  createAuth,
  enabledProviders,
} from './auth';
import type { Env } from './d1';
import { loadStored, replaceStored } from './spotStore';

// Cloudflare Workers の入口。/api/* だけを処理し、それ以外は静的ファイル（dist/）を返す。
// 現行の Vercel Functions（api/spots.ts, api/admin/spots.ts）と同じ入出力にしている。

const MAX_BODY = 300_000;

const apiHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: apiHeaders });
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)),
  );
}

/** 長さや内容で時間差が出ないよう、ハッシュ同士を全バイト比較する */
async function authorized(request: Request, env: Env): Promise<boolean> {
  const key = env.LESPOT_ADMIN_TOKEN;
  const submitted = request.headers.get('authorization');
  if (!key || !submitted?.startsWith('Bearer ')) return false;
  const [a, b] = await Promise.all([sha256(key), sha256(submitted.slice(7))]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

/**
 * 公開スポットの応答を同じWorkerインスタンス内で60秒だけ使い回し、D1の読み込み行数を抑える。
 * 管理画面から保存したときは消す（別インスタンスでは最大60秒古い内容が出る）。
 */
const PUBLIC_CACHE_MS = 60_000;
let publicSpotsCache: { body: string; expires: number } | null = null;

export function clearPublicSpotsCache(): void {
  publicSpotsCache = null;
}

async function getSpots(env: Env): Promise<Response> {
  try {
    const now = Date.now();
    if (!publicSpotsCache || publicSpotsCache.expires <= now) {
      const body = JSON.stringify((await loadStored(env.DB)).data);
      publicSpotsCache = { body, expires: now + PUBLIC_CACHE_MS };
    }
    return new Response(publicSpotsCache.body, {
      headers: {
        'Content-Type': 'application/json',
        // ブラウザ側でも60秒は再取得しない
        'Cache-Control': 'public, max-age=60',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return json({ error: 'スポットを取得できませんでした' }, 503);
  }
}

async function adminGet(request: Request, env: Env): Promise<Response> {
  if (!(await authorized(request, env)))
    return json({ error: '認証が必要です' }, 401);
  try {
    return json(await loadStored(env.DB));
  } catch {
    return json({ error: 'DB読み込みに失敗しました' }, 503);
  }
}

async function adminPut(request: Request, env: Env): Promise<Response> {
  if (!(await authorized(request, env)))
    return json({ error: '認証が必要です' }, 401);
  // 書き込みは Bearer トークンに加えて同一オリジンからの送信だけを受け付ける
  const origin = request.headers.get('origin');
  if (!origin || origin !== new URL(request.url).origin)
    return json({ error: '不正な送信元です' }, 403);
  if ((Number(request.headers.get('content-length')) || 0) > MAX_BODY)
    return json({ error: 'データが大きすぎます' }, 413);
  try {
    const body = await request.text();
    if (body.length > MAX_BODY)
      return json({ error: 'データが大きすぎます' }, 413);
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
    if (error instanceof ZodError || error instanceof SyntaxError)
      return json(
        { error: '入力内容が不正です。必須項目や日付を確認してください' },
        400,
      );
    return json({ error: '保存できませんでした' }, 503);
  }
}

export async function handleRequest(
  request: Request,
  env: Env,
): Promise<Response> {
  const { pathname } = new URL(request.url);
  const method = request.method;
  if (pathname === '/api/spots') {
    if (method === 'GET') return getSpots(env);
    return json({ error: '許可されていない操作です' }, 405);
  }
  if (pathname === '/api/admin/spots') {
    if (method === 'GET') return adminGet(request, env);
    if (method === 'PUT') return adminPut(request, env);
    return json({ error: '許可されていない操作です' }, 405);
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
  if (pathname.startsWith('/api/'))
    return json({ error: '見つかりません' }, 404);
  return env.ASSETS.fetch(request);
}

export default {
  fetch: handleRequest,
};
