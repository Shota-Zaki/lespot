import type { Env } from './d1';

// API 共通の応答と確認（管理キー、送信元、本文の大きさ）。

export const apiHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: apiHeaders });
}

const LOG_MESSAGE_MAX = 200;
const LOG_NAME_MAX = 60;
const LOG_PATH_PLACEHOLDER = ':id';

/**
 * ログにそのまま出してよいパスの語（worker/ のルートと、画面が呼ぶ Better Auth のパスに出てくる固定の語）。
 * これ以外のセグメント（口コミ・投稿の ID、Better Auth のトークンなど）は :id に置き換える。
 */
const LOG_PATH_WORDS: ReadonlySet<string> = new Set([
  'api',
  'admin',
  'spots',
  'favorites',
  'account',
  'reviews',
  'mine',
  'submissions',
  'pending',
  'report',
  'confirm',
  'auth-providers',
  'auth',
  'get-session',
  'sign-in',
  'sign-out',
  'social',
  'callback',
  'google',
  'line',
]);

function logPath(pathname: string): string {
  return pathname
    .split('/')
    .map((segment) =>
      segment === '' || LOG_PATH_WORDS.has(segment)
        ? segment
        : LOG_PATH_PLACEHOLDER,
    )
    .join('/');
}

/** 空白類（改行を含む）を1つの空白にしてから切る。1件の記録が複数行にならないようにする */
function logText(value: unknown, max: number): string {
  return String(value).replace(/\s+/g, ' ').slice(0, max);
}

/**
 * 想定外の失敗を Workers のログに残す。出すのはメソッド・パス・エラーの名前とメッセージ（どちらも先頭だけ）。
 * パスは固定の語（LOG_PATH_WORDS）だけをそのまま出し、ID などの可変の部分は :id に置き換える。
 * 本文・ヘッダー・Cookie・利用者ID・トークン・URL のクエリ・error そのもの（スタックや付随の値）は出さない。
 * この関数は例外を投げない（記録の失敗で応答を壊さない）。
 */
export function logFailure(request: Request, error: unknown): void {
  try {
    const path = logPath(new URL(request.url).pathname);
    const name = logText(
      error instanceof Error ? error.name : typeof error,
      LOG_NAME_MAX,
    );
    const message = logText(
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : '',
      LOG_MESSAGE_MAX,
    );
    console.error(
      `[api] ${request.method} ${path} failed: ${name}: ${message}`,
    );
  } catch {
    // 記録できなくても、呼び出し元の応答はそのまま返す
  }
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
