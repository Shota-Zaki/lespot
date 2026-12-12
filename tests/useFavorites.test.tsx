import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFavorites } from '../src/hooks/useFavorites';

// お気に入りのフック（src/hooks/useFavorites.ts）の今の挙動を固定する。
// 端末（ログインしていない間）で200件の上限と、ログイン時の引き継ぎの上限は
// tests/user-content-rules-ui-extra.test.tsx にあるので、ここでは重ねない。

const STORAGE_KEY = 'lespot.favorites.v1';

interface Call {
  method: string;
  body: unknown;
}

/** 手で解決できる Promise */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function storedIds(): unknown {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  return raw === null ? null : JSON.parse(raw);
}

/** 差し替えた fetch に来た、想定していない呼び出し。各テストの後で空であることを確かめる */
let unexpected: string[] = [];

/**
 * /api/favorites の fetch を差し替える。
 * get・put は呼ばれた順に1つずつ使う。
 * 想定外の URL・メソッドや、用意した数より多い呼び出しは unexpected に記録する。
 * fetch の中で expect や throw をしても request() が通信失敗として受け止めるだけで
 * テストは落ちないため、afterEach で unexpected が空であることを確かめる。
 */
function stubFavoritesApi(handlers: {
  get?: Array<() => Promise<Response>>;
  put?: Array<(body: unknown) => Promise<Response>>;
}) {
  const calls: Call[] = [];
  const gets = [...(handlers.get ?? [])];
  const puts = [...(handlers.put ?? [])];
  const fetchMock = vi.fn(async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body =
      init?.body === undefined ? undefined : JSON.parse(String(init.body));
    calls.push({ method, body });
    const handler =
      method === 'PUT' ? puts.shift() : method === 'GET' ? gets.shift() : null;
    if (input !== '/api/favorites' || !handler) {
      unexpected.push(`${method} ${input}`);
      throw new TypeError('unexpected request');
    }
    return handler(body);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

beforeEach(() => {
  window.localStorage.clear();
  unexpected = [];
});

afterEach(() => {
  expect(unexpected).toEqual([]);
});

describe('useFavorites while signed out', () => {
  it('(a) writes each save and unsave to the device list without calling the API', async () => {
    const { fetchMock } = stubFavoritesApi({});
    const { result } = renderHook(() => useFavorites(false));
    expect(result.current.ids).toEqual([]);

    let message: string | null = 'not called';
    await act(async () => {
      message = await result.current.toggle('spot-a');
    });
    expect(message).toBeNull();
    expect(result.current.ids).toEqual(['spot-a']);
    expect(result.current.has('spot-a')).toBe(true);
    expect(storedIds()).toEqual(['spot-a']);

    await act(async () => {
      message = await result.current.toggle('spot-b');
    });
    expect(message).toBeNull();
    expect(storedIds()).toEqual(['spot-a', 'spot-b']);

    await act(async () => {
      message = await result.current.toggle('spot-a');
    });
    expect(message).toBeNull();
    expect(result.current.ids).toEqual(['spot-b']);
    expect(result.current.has('spot-a')).toBe(false);
    expect(storedIds()).toEqual(['spot-b']);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('(b) removes the key when the device list becomes empty', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(['spot-a']));
    stubFavoritesApi({});
    const { result } = renderHook(() => useFavorites(false));
    expect(result.current.ids).toEqual(['spot-a']);

    await act(async () => {
      await result.current.toggle('spot-a');
    });
    expect(result.current.ids).toEqual([]);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});

describe('useFavorites while signed in', () => {
  it('(c) sends a save pressed before the account list loads to the account after it loads', async () => {
    const pendingGet = deferred<Response>();
    const { calls } = stubFavoritesApi({
      get: [() => pendingGet.promise],
      // 押した直後の一覧（['server-1', 'spot-x']）と違う応答を返し、応答の一覧を使うことを確かめる
      put: [
        async () =>
          Response.json({ spotIds: ['server-1', 'server-2', 'spot-x'] }),
      ],
    });
    const { result } = renderHook(() => useFavorites(true));

    let toggled!: Promise<string | null>;
    act(() => {
      toggled = result.current.toggle('spot-x');
    });
    // 読み込みが終わるまでは送らない
    expect(calls).toEqual([{ method: 'GET', body: undefined }]);

    let message: string | null = 'not called';
    await act(async () => {
      pendingGet.resolve(Response.json({ spotIds: ['server-1'] }));
      message = await toggled;
    });
    expect(message).toBeNull();
    expect(calls).toEqual([
      { method: 'GET', body: undefined },
      { method: 'PUT', body: { add: ['spot-x'] } },
    ]);
    expect(result.current.ids).toEqual(['server-1', 'server-2', 'spot-x']);
    expect(result.current.has('spot-x')).toBe(true);
    // アカウントへ送った分は端末には書かない
    expect(storedIds()).toBeNull();
  });

  it('(d) puts ids back and returns the reason when the PUT fails', async () => {
    const pendingPut = deferred<Response>();
    const { calls } = stubFavoritesApi({
      get: [async () => Response.json({ spotIds: ['server-1'] })],
      put: [() => pendingPut.promise],
    });
    const { result } = renderHook(() => useFavorites(true));
    await waitFor(() => expect(result.current.ids).toEqual(['server-1']));

    let toggled!: Promise<string | null>;
    act(() => {
      toggled = result.current.toggle('spot-x');
    });
    // 応答を待つ間は、押した結果を先に見せる
    await waitFor(() =>
      expect(result.current.ids).toEqual(['server-1', 'spot-x']),
    );

    let message: string | null = 'not called';
    await act(async () => {
      pendingPut.resolve(
        Response.json({ error: '保存に失敗しました' }, { status: 500 }),
      );
      message = await toggled;
    });
    expect(message).toBe('保存に失敗しました');
    expect(result.current.ids).toEqual(['server-1']);
    expect(result.current.has('spot-x')).toBe(false);
    expect(calls[1]).toEqual({ method: 'PUT', body: { add: ['spot-x'] } });
    expect(storedIds()).toBeNull();
  });

  it('(d) puts ids back when unsaving fails because the network is down', async () => {
    const { calls } = stubFavoritesApi({
      get: [async () => Response.json({ spotIds: ['server-1', 'server-2'] })],
      put: [
        async () => {
          throw new TypeError('Failed to fetch');
        },
      ],
    });
    const { result } = renderHook(() => useFavorites(true));
    await waitFor(() =>
      expect(result.current.ids).toEqual(['server-1', 'server-2']),
    );

    let message: string | null = 'not called';
    await act(async () => {
      message = await result.current.toggle('server-1');
    });
    expect(message).toBe('通信できませんでした。電波の状態を確認してください');
    expect(result.current.ids).toEqual(['server-1', 'server-2']);
    expect(calls[1]).toEqual({ method: 'PUT', body: { remove: ['server-1'] } });
  });

  it('unsaves through the account and shows the list the server answers', async () => {
    const { calls } = stubFavoritesApi({
      get: [async () => Response.json({ spotIds: ['server-1', 'server-2'] })],
      // 外した直後の一覧（['server-2']）と違う応答を返す
      put: [async () => Response.json({ spotIds: ['server-2', 'server-3'] })],
    });
    const { result } = renderHook(() => useFavorites(true));
    await waitFor(() =>
      expect(result.current.ids).toEqual(['server-1', 'server-2']),
    );

    let message: string | null = 'not called';
    await act(async () => {
      message = await result.current.toggle('server-1');
    });
    expect(message).toBeNull();
    expect(calls).toEqual([
      { method: 'GET', body: undefined },
      { method: 'PUT', body: { remove: ['server-1'] } },
    ]);
    expect(result.current.ids).toEqual(['server-2', 'server-3']);
    expect(storedIds()).toBeNull();
  });

  it('refuses the 201st save while signed in without calling the API', async () => {
    const server = Array.from({ length: 200 }, (_, n) => `s-${n}`);
    const { calls } = stubFavoritesApi({
      get: [async () => Response.json({ spotIds: server })],
    });
    const { result } = renderHook(() => useFavorites(true));
    await waitFor(() => expect(result.current.ids).toEqual(server));

    let message: string | null = 'not called';
    await act(async () => {
      message = await result.current.toggle('one-more');
    });
    expect(message).toBe('保存できる件数の上限に達しています');
    expect(result.current.ids).toEqual(server);
    expect(result.current.has('one-more')).toBe(false);
    expect(calls).toEqual([{ method: 'GET', body: undefined }]);
    expect(storedIds()).toBeNull();
  });

  it('ignores the account list that arrives after signing out', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(['local-1']));
    const pendingGet = deferred<Response>();
    const { calls } = stubFavoritesApi({ get: [() => pendingGet.promise] });
    const { result, rerender } = renderHook(
      ({ signedIn }) => useFavorites(signedIn),
      { initialProps: { signedIn: true } },
    );

    rerender({ signedIn: false });
    // 端末の ID はアカウントにあるので、反映されると端末のキーが消え、一覧も変わる
    await act(async () => {
      pendingGet.resolve(Response.json({ spotIds: ['local-1', 'server-1'] }));
      await new Promise((done) => setTimeout(done, 0));
    });
    expect(result.current.ids).toEqual(['local-1']);
    expect(storedIds()).toEqual(['local-1']);
    expect(calls).toEqual([{ method: 'GET', body: undefined }]);
  });

  it('waits for the new account list when signing out and in again while a save waits', async () => {
    const firstGet = deferred<Response>();
    const secondGet = deferred<Response>();
    const { calls } = stubFavoritesApi({
      get: [() => firstGet.promise, () => secondGet.promise],
      put: [async () => Response.json({ spotIds: ['server-1', 'spot-x'] })],
    });
    const { result, rerender } = renderHook(
      ({ signedIn }) => useFavorites(signedIn),
      { initialProps: { signedIn: true } },
    );

    let toggled!: Promise<string | null>;
    act(() => {
      toggled = result.current.toggle('spot-x');
    });
    rerender({ signedIn: false });
    rerender({ signedIn: true });

    // 最初の読み込みが終わっても、端末へ書かずに新しい読み込みを待ち直す
    await act(async () => {
      firstGet.resolve(Response.json({ spotIds: ['old-1'] }));
      await new Promise((done) => setTimeout(done, 0));
    });
    expect(calls).toEqual([
      { method: 'GET', body: undefined },
      { method: 'GET', body: undefined },
    ]);
    expect(storedIds()).toBeNull();

    let message: string | null = 'not called';
    await act(async () => {
      secondGet.resolve(Response.json({ spotIds: ['server-1'] }));
      message = await toggled;
    });
    expect(message).toBeNull();
    expect(calls).toEqual([
      { method: 'GET', body: undefined },
      { method: 'GET', body: undefined },
      { method: 'PUT', body: { add: ['spot-x'] } },
    ]);
    expect(result.current.ids).toEqual(['server-1', 'spot-x']);
    expect(storedIds()).toBeNull();
  });

  it('(e) goes back to the device list when signedIn turns false', async () => {
    // アカウントが上限の200件なので、端末の1件は引き継がずに端末に残る
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(['local-1']));
    const server = Array.from({ length: 200 }, (_, n) => `s-${n}`);
    const { calls } = stubFavoritesApi({
      get: [async () => Response.json({ spotIds: server })],
    });
    const { result, rerender } = renderHook(
      ({ signedIn }) => useFavorites(signedIn),
      { initialProps: { signedIn: true } },
    );
    await waitFor(() => expect(result.current.ids).toEqual(server));
    expect(result.current.has('local-1')).toBe(false);

    rerender({ signedIn: false });
    expect(result.current.ids).toEqual(['local-1']);
    expect(result.current.has('s-0')).toBe(false);

    // ログアウトの後の保存は端末に書き、API は呼ばない
    await act(async () => {
      await result.current.toggle('spot-y');
    });
    expect(storedIds()).toEqual(['local-1', 'spot-y']);
    expect(calls).toEqual([{ method: 'GET', body: undefined }]);
  });

  it.each([
    [
      'the server answers with an error',
      async () => Response.json({ error: 'x' }, { status: 500 }),
    ],
    [
      'the network is down',
      async (): Promise<Response> => {
        throw new TypeError('Failed to fetch');
      },
    ],
  ])(
    '(f) keeps the device list and saves to the device when %s on GET',
    async (_label, failingGet) => {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(['local-1']));
      const { calls } = stubFavoritesApi({ get: [failingGet] });
      const { result } = renderHook(() => useFavorites(true));

      let message: string | null = 'not called';
      await act(async () => {
        message = await result.current.toggle('spot-x');
      });
      expect(message).toBeNull();
      expect(result.current.ids).toEqual(['local-1', 'spot-x']);
      expect(storedIds()).toEqual(['local-1', 'spot-x']);
      expect(calls).toEqual([{ method: 'GET', body: undefined }]);
    },
  );

  it('(g) sends only the device ids the account does not have', async () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(['shared-1', 'local-1', 'local-2']),
    );
    const { calls } = stubFavoritesApi({
      get: [async () => Response.json({ spotIds: ['shared-1', 'server-1'] })],
      put: [
        async () =>
          Response.json({
            spotIds: ['shared-1', 'server-1', 'local-1', 'local-2'],
          }),
      ],
    });
    const { result } = renderHook(() => useFavorites(true));
    await waitFor(() =>
      expect(result.current.ids).toEqual([
        'shared-1',
        'server-1',
        'local-1',
        'local-2',
      ]),
    );
    expect(calls).toEqual([
      { method: 'GET', body: undefined },
      { method: 'PUT', body: { add: ['local-1', 'local-2'] } },
    ]);
    // 引き継いだ分は端末から消す
    expect(storedIds()).toBeNull();
  });

  it('(g) sends nothing when the account already has every device id', async () => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(['shared-1']));
    const { calls } = stubFavoritesApi({
      get: [async () => Response.json({ spotIds: ['shared-1', 'server-1'] })],
    });
    const { result } = renderHook(() => useFavorites(true));
    await waitFor(() =>
      expect(result.current.ids).toEqual(['shared-1', 'server-1']),
    );
    expect(calls).toEqual([{ method: 'GET', body: undefined }]);
    expect(storedIds()).toBeNull();
  });
});
