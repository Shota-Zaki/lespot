import { authConfigured, createAuth } from './auth';
import type { Env } from './d1';

// ログイン中の利用者をリクエストから取り出す。
// 読み取りは Cookie 内の5分キャッシュを使い、D1 を読まない。
// 書き込み（fresh）は D1 のセッションを確かめ、ログアウト済み・削除済みのアカウントを通さない。

export interface SessionUser {
  id: string;
  name: string;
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
    return { id: session.user.id, name: session.user.name ?? '' };
  } catch {
    return null;
  }
};

/** Better Auth のセッション Cookie を消す（アカウント削除の応答に付ける） */
export function expiredSessionCookies(secure: boolean): string[] {
  const names = ['better-auth.session_token', 'better-auth.session_data'];
  return names.map((name) =>
    secure
      ? `__Secure-${name}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax`
      : `${name}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax`,
  );
}
