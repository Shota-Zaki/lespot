// ログイン状態の取得・ログイン開始・ログアウト（Cloudflare Worker の /api/auth を呼ぶ）。
// Vercel 版や開発サーバーなど /api/auth が無い環境では「準備中」として扱う。

import { z } from 'zod';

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

// ログインしたことがある端末だけ、起動時にログイン状態を確かめる。
// ログインしていない人の閲覧では /api/auth を呼ばず、D1 の読み込みを増やさない。
const HINT_KEY = 'lespot.signedInHint';

export function hasSignInHint(): boolean {
  try {
    return window.localStorage.getItem(HINT_KEY) === '1';
  } catch {
    return false;
  }
}

function setSignInHint(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(HINT_KEY, '1');
    else window.localStorage.removeItem(HINT_KEY);
  } catch {
    // 保存できない端末では、アカウント画面を開いたときだけ確かめる
  }
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** 使えるログイン方法。true のときだけ使える */
const providersSchema = z.object({
  google: z.boolean().catch(false),
  line: z.boolean().catch(false),
});

/** user.name が文字列のときだけログイン中。image は文字列でなければ null */
const sessionSchema = z.object({
  user: z.object({
    name: z.string(),
    image: z.string().nullable().catch(null),
  }),
});

const signInSchema = z.object({ url: z.string() });

function parseProviders(value: unknown): AuthProviders {
  const parsed = providersSchema.safeParse(value);
  return parsed.success ? parsed.data : NO_PROVIDERS;
}

export async function loadAuthState(): Promise<AuthState> {
  const state = await readAuthState();
  // 通信の失敗（unavailable）では目印を残し、次回の起動でもう一度確かめる
  if (state.status === 'signedIn') setSignInHint(true);
  else if (state.status === 'signedOut') setSignInHint(false);
  return state;
}

async function readAuthState(): Promise<AuthState> {
  try {
    const providers = parseProviders(await getJson('/api/auth-providers'));
    if (!providers.google && !providers.line) return { status: 'unavailable' };
    const session = sessionSchema.safeParse(
      await getJson('/api/auth/get-session'),
    );
    if (session.success)
      return { status: 'signedIn', providers, user: session.data.user };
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
  const body = signInSchema.safeParse(await res.json().catch(() => null));
  if (!res.ok || !body.success)
    throw new Error('ログインを開始できませんでした');
  const url = new URL(body.data.url);
  if (url.protocol !== 'https:')
    throw new Error('ログインを開始できませんでした');
  // ログインから戻ってきたときに、ログイン状態を確かめられるようにする
  setSignInHint(true);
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
