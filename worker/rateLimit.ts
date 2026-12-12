import type { Env, RateLimiter } from './d1';
import { AUTH_BASE_PATH } from './auth';
import { logFailure, tooMany, under } from './http';

// 送信元 IP ごとの短い時間の回数制限（Workers Rate Limiting バインディング。wrangler.jsonc の ratelimits）。
// 拠点（データセンター）ごとに数える、おおよその上限で、厳密ではない。ログイン確認（D1 を読む）や
// 管理キーの比較より前に、連打を止めて D1 の無料枠を守るためのもの。
// 利用者ごとの1時間の上限（worker/limiter.ts）は別にあり、こちらはその前の層。
// 上限の値（60秒に書き込み60回・管理30回）は仮置き。wrangler.jsonc の simple.limit で変える。
// バインディングが無い環境（テスト・wrangler の古い設定）では数えずに通す。

export const RATE_LIMITED_MESSAGE =
  '短い時間に送信が多すぎます。しばらく待ってからもう一度お試しください';

/** バインディングに渡すキーの先頭。キーの形を変えるときは版を上げる */
const KEY_PREFIX = 'lespot-rl-v1:';

/** どのバインディングで数えるか。null は数えない */
export function rateLimiterFor(request: Request, env: Env): RateLimiter | null {
  const { pathname } = new URL(request.url);
  if (!pathname.startsWith('/api/')) return null;
  if (under(pathname, '/api/admin') !== null)
    return env.ADMIN_RATE_LIMITER ?? null;
  // ログインは Better Auth に任せる（今回は数えない）
  if (under(pathname, AUTH_BASE_PATH) !== null) return null;
  const method = request.method;
  if (method === 'GET' || method === 'HEAD') return null;
  return env.WRITE_RATE_LIMITER ?? null;
}

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const HEX_GROUP = /^[0-9a-f]{1,4}$/;
const IPV6_GROUPS = 8;
/** IPv6 は先頭64ビット（4グループ）で数える。1つの /64 を持つ相手が、アドレスを変えて上限を逃れないため */
const IPV6_PREFIX_GROUPS = 4;

/** IPv6 の文字列を8つの16ビットの数にする。読めなければ null */
function ipv6Groups(text: string): number[] | null {
  let address = text.toLowerCase().replace(/%.*$/, '');
  // 末尾の IPv4 の表記（::ffff:1.2.3.4 など）を2つの16進のグループにする
  const tail = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address);
  if (tail) {
    const octets = IPV4.exec(tail[2]!)!.slice(1).map(Number);
    if (octets.some((o) => o > 255)) return null;
    address = `${tail[1]}${((octets[0]! << 8) | octets[1]!).toString(16)}:${((octets[2]! << 8) | octets[3]!).toString(16)}`;
  }
  const halves = address.split('::');
  if (halves.length > 2) return null;
  const parse = (part: string) => (part === '' ? [] : part.split(':'));
  const head = parse(halves[0]!);
  const rest = halves.length === 2 ? parse(halves[1]!) : [];
  const missing = IPV6_GROUPS - head.length - rest.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array<string>(missing).fill('0'), ...rest];
  if (!groups.every((g) => HEX_GROUP.test(g))) return null;
  return groups.map((g) => parseInt(g, 16));
}

/**
 * 数える単位。IPv4 はそのまま、IPv6 は /64 に丸める。IPv4 射影アドレス（::ffff:1.2.3.4）は IPv4 として数える。
 * 読めない値は、そのままの文字列（小文字）を単位にする。
 */
export function clientBucket(ip: string): string {
  if (!ip.includes(':')) return ip;
  const groups = ipv6Groups(ip);
  if (!groups) return ip.toLowerCase();
  const mapped =
    groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
  if (mapped)
    return [
      groups[6]! >> 8,
      groups[6]! & 255,
      groups[7]! >> 8,
      groups[7]! & 255,
    ].join('.');
  return `${groups
    .slice(0, IPV6_PREFIX_GROUPS)
    .map((g) => g.toString(16))
    .join(':')}::/64`;
}

/**
 * 送信元 IP から作るキー。IPv6 は /64 に丸め（clientBucket）、固定の文字を足して SHA-256 の16進にする。
 * これは仮名化で、匿名化ではない（IPv4 は全アドレスを試せば元に戻せる）。キーを渡すのは Cloudflare の
 * Rate Limiting バインディングだけで、ログ・D1 には書かない。
 * cf-connecting-ip が無い（手元のテストなど）ときは、全部を1つのキーで数える。
 */
export async function rateLimitKey(request: Request): Promise<string> {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const digest = new Uint8Array(
    await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(`${KEY_PREFIX}${clientBucket(ip)}`),
    ),
  );
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * 上限を超えていれば 429 の応答、超えていなければ null。
 * バインディングの呼び出しが失敗したときは、記録して通す（回数制限の失敗で API を止めない）。
 */
export async function rateLimited(
  request: Request,
  env: Env,
): Promise<Response | null> {
  const limiter = rateLimiterFor(request, env);
  if (!limiter) return null;
  try {
    const { success } = await limiter.limit({
      key: await rateLimitKey(request),
    });
    return success ? null : tooMany(RATE_LIMITED_MESSAGE);
  } catch (error) {
    logFailure(request, error);
    return null;
  }
}
