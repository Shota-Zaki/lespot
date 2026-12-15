import { ZodError } from 'zod';
import {
  NEW_ACCOUNT_MESSAGE,
  accountOldEnough,
} from '../src/lib/userContentRules';
import type { Env } from './d1';
import type { GetUser, SessionUser } from './session';

// API 共通の応答と確認（管理キー、送信元、ログイン、本文の大きさ）、共通の定数、失敗の記録。
// index.ts・userApi.ts・submissionApi.ts が使う。

export const apiHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: apiHeaders });
}

export const HOUR_MS = 60 * 60 * 1000;

/**
 * Strict-Transport-Security の値（1年）。public/_headers の /* と同じにする。
 * includeSubDomains・preload は付けない（zakkolab.com のほかのサブドメインに影響させないため）
 */
export const HSTS_VALUE = 'max-age=31536000';

/** 利用者の API（口コミ・お気に入り・投稿と、その管理用）が受け付ける本文の上限。Content-Length（バイト）と本文の文字数の両方で確かめる */
export const MAX_USER_BODY = 20_000;

/** 口コミ・投稿の ID（crypto.randomUUID() の形）。パスの ID をこれで確かめてから DB を引く */
export const UUID_PATTERN = /^[0-9a-f-]{36}$/;

/**
 * 公開の応答（スポット・口コミ・公開済みの投稿）を同じ Worker インスタンス内で使い回す時間。
 * publicJson() がブラウザに伝える時間（60秒）と同じにする。
 */
export const PUBLIC_CACHE_MS = 60_000;

/** ログイン不要の公開の応答。本文は JSON の文字列。ブラウザ側でも60秒は再取得しない */
export function publicJson(body: string): Response {
  return new Response(body, {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=60',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

const BAD_INPUT_MESSAGE = '入力内容が不正です';
const FAILED_MESSAGE = '処理できませんでした';

export const keyRequired = () => json({ error: '認証が必要です' }, 401);
export const loginRequired = () => json({ error: 'ログインが必要です' }, 401);
export const badOrigin = () => json({ error: '不正な送信元です' }, 403);
export const badInput = () => json({ error: BAD_INPUT_MESSAGE }, 400);
export const notFound = () => json({ error: '見つかりません' }, 404);
export const notAllowed = () =>
  json({ error: '許可されていない操作です' }, 405);
export const tooLarge = () => json({ error: 'データが大きすぎます' }, 413);
export const tooMany = (error: string) => json({ error }, 429);

/** pathname が base そのものなら ''、base の下なら残り（'/' から）、それ以外は null */
export function under(pathname: string, base: string): string | null {
  return pathname === base
    ? ''
    : pathname.startsWith(`${base}/`)
      ? pathname.slice(base.length)
      : null;
}

const LOG_MESSAGE_MAX = 200;
const LOG_NAME_MAX = 60;
const LOG_PATH_MAX = 200;
const LOG_METHOD_MAX = 16;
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

/**
 * 空白類（改行を含む）と、制御文字・書式文字（ESC・NUL・BS・U+0085・ゼロ幅空白 U+200B など）を
 * 1つの空白にしてから切る。1件の記録が複数行にならず、端末の表示も変えないようにする
 */
function logText(value: unknown, max: number): string {
  return String(value)
    .replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ')
    .slice(0, max);
}

/**
 * 想定外の失敗を Workers のログに残す。出すのはメソッド・パス・エラーの名前とメッセージ（どれも先頭だけ）。
 * パスは固定の語（LOG_PATH_WORDS）だけをそのまま出し、ID などの可変の部分は :id に置き換える。
 * 本文・ヘッダー・Cookie・利用者ID・トークン・URL のクエリ・error そのもの（スタックや付随の値）は出さない。
 * この関数は例外を投げない（記録の失敗で応答を壊さない）。
 */
export function logFailure(request: Request, error: unknown): void {
  try {
    const method = logText(request.method, LOG_METHOD_MAX);
    const path = logPath(new URL(request.url).pathname).slice(0, LOG_PATH_MAX);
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
    console.error(`[api] ${method} ${path} failed: ${name}: ${message}`);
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

/** 書き込みの共通確認。送信元とログイン（D1 で確かめる）を見て、利用者か拒否の応答を返す */
export async function writer(
  request: Request,
  env: Env,
  getUser: GetUser,
): Promise<SessionUser | Response> {
  if (!sameOrigin(request)) return badOrigin();
  return (await getUser(request, env, { fresh: true })) ?? loginRequired();
}

/**
 * 投稿の確認・報告と口コミの通報の共通確認（要件書6章、2026-12-12）。
 * 作成から MIN_ACCOUNT_AGE_HOURS 未満・作成日時が分からないアカウントなら 403 の応答、よければ null。
 * 回数制限と DB より前に呼ぶ（断った要求は枠を使わず、票も増えない）
 */
export function tooNewAccount(
  user: SessionUser,
  nowMs = Date.now(),
): Response | null {
  return accountOldEnough(user.createdAt, nowMs)
    ? null
    : json({ error: NEW_ACCOUNT_MESSAGE }, 403);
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

/**
 * ハンドラーの最後の catch。入力の誤り（スキーマに合わない、JSON が壊れている）は 400、
 * それ以外の想定外の失敗は記録して 503 を返す。
 */
export function failureResponse(
  request: Request,
  error: unknown,
  invalid = BAD_INPUT_MESSAGE,
  failed = FAILED_MESSAGE,
): Response {
  if (error instanceof ZodError || error instanceof SyntaxError)
    return json({ error: invalid }, 400);
  logFailure(request, error);
  return json({ error: failed }, 503);
}
