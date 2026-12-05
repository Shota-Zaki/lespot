import type { Env } from './d1';

// API 共通の応答と確認（管理キー、送信元、本文の大きさ）。

export const apiHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: apiHeaders });
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)),
  );
}

/** 長さや内容で時間差が出ないよう、ハッシュ同士を全バイト比較する */
export async function authorized(request: Request, env: Env): Promise<boolean> {
  const key = env.LESPOT_ADMIN_TOKEN;
  const submitted = request.headers.get('authorization');
  if (!key || !submitted?.startsWith('Bearer ')) return false;
  const [a, b] = await Promise.all([sha256(key), sha256(submitted.slice(7))]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

/** 書き込みは同一オリジンからの送信だけを受け付ける */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  return Boolean(origin) && origin === new URL(request.url).origin;
}

/** 本文を上限つきで読み、JSON として返す。大きすぎれば 'too_large'、壊れていれば SyntaxError */
export async function readJson(
  request: Request,
  maxBytes: number,
): Promise<unknown | 'too_large'> {
  if ((Number(request.headers.get('content-length')) || 0) > maxBytes)
    return 'too_large';
  const body = await request.text();
  if (body.length > maxBytes) return 'too_large';
  return JSON.parse(body) as unknown;
}
