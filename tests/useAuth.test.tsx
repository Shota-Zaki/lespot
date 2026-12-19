import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '../src/hooks/useAuth';
import type { AuthState } from '../src/lib/authClient';

// ログイン状態のフック（src/hooks/useAuth.ts）。
// 最後に出した確認の応答だけを使い、それより前に出した確認の応答とアンマウント後の応答は捨てる。

const HINT_KEY = 'lespot.signedInHint';
const PROVIDERS = { google: true, line: false };

/** 手で解決できる Promise */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

const SIGNED_IN = { user: { name: '利用者', image: null } };
const SIGNED_OUT = null;

/** 想定していない呼び出し。各テストの後で空であることを確かめる */
let unexpected: string[] = [];

/**
 * /api/auth-providers はすぐ返し、/api/auth/get-session は呼ばれた順に手で返す。
 * 1回の確認につき get-session が1回呼ばれるので、sessions[i] が i 番目の確認の応答になる。
 */
function stubAuthApi() {
  const sessions: Array<ReturnType<typeof deferred<Response>>> = [];
  const fetchMock = vi.fn(async (input: string) => {
    if (input === '/api/auth-providers') return json(PROVIDERS);
    if (input === '/api/auth/get-session') {
      const pending = deferred<Response>();
      sessions.push(pending);
      return pending.promise;
    }
    unexpected.push(input);
    throw new TypeError('unexpected request');
  });
  vi.stubGlobal('fetch', fetchMock);
  /** i 番目の確認に応答し、その結果が反映されるまで待つ */
  async function respond(index: number, session: unknown): Promise<void> {
    await waitFor(() => expect(sessions.length).toBeGreaterThan(index));
    await act(async () => {
      sessions[index]!.resolve(json(session));
      // loadAuthState の中の await（res.json() など）を進める
      await new Promise((done) => setTimeout(done, 0));
    });
  }
  return { fetchMock, sessions, respond };
}

const signedInState: AuthState = {
  status: 'signedIn',
  providers: PROVIDERS,
  user: { name: '利用者', image: null },
};
const signedOutState: AuthState = { status: 'signedOut', providers: PROVIDERS };

beforeEach(() => {
  window.localStorage.clear();
  unexpected = [];
});

afterEach(() => {
  expect(unexpected).toEqual([]);
});

describe('useAuth', () => {
  it('(a) 後に出した確認 B の応答が先に来たら、前の確認 A の応答で上書きしない', async () => {
    const api = stubAuthApi();
    const { result } = renderHook(() => useAuth());
    act(() => result.current.checkAuth('loading')); // A
    act(() => result.current.checkAuth('loading')); // B
    await waitFor(() => expect(api.sessions).toHaveLength(2));

    await api.respond(1, SIGNED_OUT); // B
    expect(result.current.auth).toEqual(signedOutState);
    await api.respond(0, SIGNED_IN); // A（古い）
    expect(result.current.auth).toEqual(signedOutState);
  });

  it('(b) 起動時の確認より後にアカウント画面で確かめ直すと、起動時の応答は捨てる', async () => {
    window.localStorage.setItem(HINT_KEY, '1');
    const api = stubAuthApi();
    const { result } = renderHook(() => useAuth());
    await waitFor(() => expect(api.sessions).toHaveLength(1)); // 起動時
    expect(result.current.auth).toBeNull();

    act(() => result.current.checkAuth('keepSignedIn')); // アカウント画面を開く
    expect(result.current.auth).toEqual({ status: 'loading' });
    await waitFor(() => expect(api.sessions).toHaveLength(2));

    await api.respond(1, SIGNED_OUT);
    expect(result.current.auth).toEqual(signedOutState);
    await api.respond(0, SIGNED_IN); // 起動時の応答（古い）
    expect(result.current.auth).toEqual(signedOutState);
  });

  it('(c) ログイン中に確かめ直す間は signedIn のまま', async () => {
    window.localStorage.setItem(HINT_KEY, '1');
    const api = stubAuthApi();
    const { result } = renderHook(() => useAuth());
    await api.respond(0, SIGNED_IN);
    expect(result.current.auth).toEqual(signedInState);

    act(() => result.current.checkAuth('keepSignedIn'));
    expect(result.current.auth).toEqual(signedInState);
    await waitFor(() => expect(api.sessions).toHaveLength(2));
    expect(result.current.auth).toEqual(signedInState);
    await api.respond(1, SIGNED_IN);
    expect(result.current.auth).toEqual(signedInState);
  });

  it('(d) アンマウントした後の応答では state を更新しない', async () => {
    window.localStorage.setItem(HINT_KEY, '1');
    const errors = vi.spyOn(console, 'error');
    const api = stubAuthApi();
    const { result, unmount } = renderHook(() => useAuth());
    await waitFor(() => expect(api.sessions).toHaveLength(1));
    act(() => result.current.checkAuth('loading'));
    await waitFor(() => expect(api.sessions).toHaveLength(2));
    const before = result.current.auth;
    unmount();

    await api.respond(0, SIGNED_IN);
    await api.respond(1, SIGNED_IN);
    expect(result.current.auth).toBe(before);
    expect(errors).not.toHaveBeenCalled();
  });

  it('(e) ログインしたことが無い端末では、起動時に /api/auth を呼ばない', async () => {
    const api = stubAuthApi();
    const { result } = renderHook(() => useAuth());
    await act(async () => {
      await new Promise((done) => setTimeout(done, 0));
    });
    expect(api.fetchMock).not.toHaveBeenCalled();
    expect(result.current.auth).toBeNull();
  });

  it('ログアウト（アカウント削除も同じ）の後は loading を経て signedOut になり、前の確認の signedIn で戻らない', async () => {
    window.localStorage.setItem(HINT_KEY, '1');
    const api = stubAuthApi();
    const { result } = renderHook(() => useAuth());
    await api.respond(0, SIGNED_IN);
    // アカウント画面を開いた確認の応答を待つ間に、ログアウト（またはアカウント削除）を終える
    act(() => result.current.checkAuth('keepSignedIn'));
    await waitFor(() => expect(api.sessions).toHaveLength(2));
    act(() => result.current.checkAuth('loading'));
    expect(result.current.auth).toEqual({ status: 'loading' });
    await waitFor(() => expect(api.sessions).toHaveLength(3));

    await api.respond(2, SIGNED_OUT);
    expect(result.current.auth).toEqual(signedOutState);
    expect(window.localStorage.getItem(HINT_KEY)).toBeNull();
    await api.respond(1, SIGNED_IN); // ログアウト前に出した確認（古い）
    expect(result.current.auth).toEqual(signedOutState);
  });

  it('ログインして戻ると、起動時の確認で signedIn になる', async () => {
    window.localStorage.setItem(HINT_KEY, '1');
    const api = stubAuthApi();
    const { result } = renderHook(() => useAuth());
    await api.respond(0, SIGNED_IN);
    expect(result.current.auth).toEqual(signedInState);
    expect(window.localStorage.getItem(HINT_KEY)).toBe('1');
  });
});
