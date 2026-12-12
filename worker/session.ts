import { accountCreatedAtMs } from '../src/lib/userContentRules';
import { authConfigured, createAuth } from './auth';
import type { Env } from './d1';
import { logFailure } from './http';

// ログイン中の利用者をリクエストから取り出す。
// 読み取りは Cookie 内の5分キャッシュを使い、D1 を読まない。
// 書き込み（fresh）は D1 のセッションを確かめ、ログアウト済み・削除済みのアカウントを通さない。

export interface SessionUser {
  id: string;
  name: string;
  /**
   * アカウントの作成日時（ミリ秒）。Better Auth のセッションの user.createdAt から入れる
   * （要求の本文・ヘッダーからは取らない）。無い・読めないときは null で、確認・報告・通報を受け付けない
   */
  createdAt?: number | null;
}

export type GetUser = (
  request: Request,
  env: Env,
  options?: { fresh?: boolean },
) => Promise<SessionUser | null>;

export const getSessionUser: GetUser = async (request, env, options) => {
  if (!authConfigured(env)) return null;
  try {
    const session = await createAuth(env).api.getSession({
      headers: request.headers,
      ...(options?.fresh ? { query: { disableCookieCache: true } } : {}),
    });
    if (!session?.user?.id) return null;
    return {
      id: session.user.id,
      name: session.user.name ?? '',
      createdAt: accountCreatedAtMs(session.user.createdAt),
    };
  } catch (error) {
    logFailure(request, error);
    return null;
  }
};

/** Better Auth のセッション Cookie を消す（アカウント削除の応答に付ける） */
export function expiredSessionCookies(secure: boolean): string[] {
  const names = ['better-auth.session_token', 'better-auth.session_data'];
  // Better Auth が「__Secure-」を付けるかは baseURL の設定で決まる。
  // こちらの判定と食い違っても残らないよう、https では両方の名前を消す。
  return names.flatMap((name) => {
    const plain = `${name}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax`;
    return secure
      ? [
          `__Secure-${name}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax`,
          plain,
        ]
      : [plain];
  });
}
