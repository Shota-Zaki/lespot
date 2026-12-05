// ログイン状態の取得・ログイン開始・ログアウト（Cloudflare Worker の /api/auth を呼ぶ）。
// Vercel 版や開発サーバーなど /api/auth が無い環境では「準備中」として扱う。

export type AuthProvider = 'google' | 'line';
export type AuthProviders = Record<AuthProvider, boolean>;
export interface SessionUser {
  name: string;
  image?: string | null;
}

export type AuthState =
  | { status: 'loading' }
  | { status: 'unavailable' }
  | { status: 'signedOut'; providers: AuthProviders }
  | { status: 'signedIn'; providers: AuthProviders; user: SessionUser };

const NO_PROVIDERS: AuthProviders = { google: false, line: false };

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function parseProviders(value: unknown): AuthProviders {
  if (!value || typeof value !== 'object') return NO_PROVIDERS;
  const v = value as Record<string, unknown>;
  return { google: v.google === true, line: v.line === true };
}

export async function loadAuthState(): Promise<AuthState> {
  try {
    const providers = parseProviders(await getJson('/api/auth-providers'));
    if (!providers.google && !providers.line) return { status: 'unavailable' };
    const session = (await getJson('/api/auth/get-session')) as {
      user?: { name?: unknown; image?: unknown };
    } | null;
    if (session?.user && typeof session.user.name === 'string') {
      return {
        status: 'signedIn',
        providers,
        user: {
          name: session.user.name,
          image:
            typeof session.user.image === 'string' ? session.user.image : null,
        },
      };
    }
    return { status: 'signedOut', providers };
  } catch {
    return { status: 'unavailable' };
  }
}

/** ログイン画面（Google / LINE）のURLを受け取って移動する */
export async function startSignIn(provider: AuthProvider): Promise<void> {
  const res = await fetch('/api/auth/sign-in/social', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider, callbackURL: '/' }),
  });
  const body = (await res.json().catch(() => null)) as { url?: unknown } | null;
  if (!res.ok || typeof body?.url !== 'string')
    throw new Error('ログインを開始できませんでした');
  const url = new URL(body.url);
  if (url.protocol !== 'https:')
    throw new Error('ログインを開始できませんでした');
  window.location.assign(url.toString());
}

export async function signOut(): Promise<void> {
  const res = await fetch('/api/auth/sign-out', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  if (!res.ok) throw new Error('ログアウトできませんでした');
}
