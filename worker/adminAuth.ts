import type { Env } from './d1';
import { HOUR_MS, authorized, keyRequired, tooMany } from './http';
import { releaseFailure, reserveFailure } from './adminAuthFailures';
import { rateLimitKey } from './rateLimit';

// 管理 API（/api/admin/*）の認証。比較そのものは http.ts の authorized()（ハッシュ同士の全バイト比較）。
// ここでは、管理キーの総当たりを遅らせるため、値が違う Bearer の失敗を送信元 IP ごとに数え、
// 1時間に ADMIN_AUTH_FAILURE_LIMIT 回失敗した IP からの Bearer の要求は、比較せずに 429 を返す。
// - 数えるのはインスタンスのメモリ（worker/adminAuthFailures.ts。利用者の limiter.ts とは別）。
//   別のインスタンスでは数え直しになる。E1 の Workers Rate Limiting バインディング（管理：60秒に30回）と
//   合わせた二重の層。1時間は、その IP の最初の失敗から数える。
// - 比較の前に1回分を先に数え、成功したらその1回分だけを戻す（並列の要求でも上限を超えて比較させない）。
//   ほかの失敗の数は、成功しても戻さない。上限の値（1時間に10回）は仮置き。
// - Authorization が無い・Bearer で始まらない要求は数えず、止めもしない（常に 401）。
//   npm run check:live はヘッダー無しで 401 を確かめるため、繰り返しても 429 にしない。
// - 管理キーが未設定のときは数えない（どの値でも 401）。
// - キーは E1 と同じ rateLimitKey()（IPv6 は /64 に丸めて SHA-256）。IP そのものはメモリにも置かない。

export const ADMIN_AUTH_FAILURE_LIMIT = 10;
const ADMIN_AUTH_FAILURE_KEY = 'admin-auth-failures:';

export const ADMIN_AUTH_LOCKED_MESSAGE =
  '認証の失敗が多すぎます。しばらく待ってからもう一度お試しください';

/** この長さ未満の管理キーは、総当たりに弱いので警告する（拒否はしない） */
export const ADMIN_TOKEN_MIN_LENGTH = 32;

/** 短い管理キーの警告。値・長さ・先頭などは出さない固定の文 */
export const SHORT_ADMIN_TOKEN_WARNING =
  '[admin] LESPOT_ADMIN_TOKEN が32文字未満です。32文字以上のランダムな値に作り直してください（docs/CLOUDFLARE.md）';

let warnedShortToken = false;

/** テスト用：短い管理キーの警告を、もう一度出せるようにする */
export function resetAdminTokenWarning(): void {
  warnedShortToken = false;
}

function warnIfShortToken(token: string | undefined): void {
  if (warnedShortToken || !token || token.length >= ADMIN_TOKEN_MIN_LENGTH)
    return;
  warnedShortToken = true;
  console.warn(SHORT_ADMIN_TOKEN_WARNING);
}

/**
 * 管理 API の認証。通してよければ null、だめなら 401 か 429 の応答を返す。
 */
export async function adminAccess(
  request: Request,
  env: Env,
): Promise<Response | null> {
  const bearer =
    request.headers.get('authorization')?.startsWith('Bearer ') ?? false;
  if (!bearer) return keyRequired();
  const token = env.LESPOT_ADMIN_TOKEN;
  // 管理キーが未設定なら、どの値でも通らず、試される値も無いので数えない
  if (!token) return keyRequired();
  warnIfShortToken(token);
  const failureKey = `${ADMIN_AUTH_FAILURE_KEY}${await rateLimitKey(request)}`;
  // 比較（非同期）の前に、同期で1回分を先に数える。並列に届いた要求も上限を超えて比較に進まない
  const resetAt = reserveFailure(failureKey, ADMIN_AUTH_FAILURE_LIMIT, HOUR_MS);
  if (resetAt === null) return tooMany(ADMIN_AUTH_LOCKED_MESSAGE);
  if (await authorized(request, env)) {
    // 成功：自分が先に数えた1回分だけを戻す（ほかの失敗の数は戻さない）
    releaseFailure(failureKey, resetAt);
    return null;
  }
  return keyRequired();
}
