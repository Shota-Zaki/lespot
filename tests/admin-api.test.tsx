import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import Admin from '../src/admin/Admin';

// 管理画面の通信（src/admin/adminApi.ts）：失敗したときの文言と、送る内容。

const KEY = 'operator-key';
const SPOTS = '/api/admin/spots';
const REVIEWS = '/api/admin/reviews';
const SUBMISSIONS = '/api/admin/submissions';

type Responder = () => Response;

const stored: Responder = () =>
  Response.json({ revision: 1, data: { schemaVersion: 1, spots: [] } });
const html =
  (status: number): Responder =>
  () =>
    new Response('<html>Bad Gateway</html>', {
      status,
      headers: { 'Content-Type': 'text/html' },
    });
const error =
  (status: number, message: string): Responder =>
  () =>
    Response.json({ error: message }, { status });

/** URL ごとの応答を決めて fetch を差し替える。渡らなかった URL は 404 */
function stubFetch(routes: Record<string, Responder>) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    void init;
    return (
      routes[url] ?? (() => new Response('not found', { status: 404 }))
    )();
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function login() {
  render(<Admin />);
  await userEvent.type(screen.getByLabelText('管理キー'), KEY);
  await userEvent.click(screen.getByRole('button', { name: 'ログイン' }));
}

async function openPanel(heading: string) {
  await login();
  const panel = (await screen.findByRole('heading', { name: heading })).closest(
    'section',
  )!;
  await userEvent.click(
    within(panel).getByRole('button', { name: '読み込む' }),
  );
  return panel;
}

function sent(fetchMock: ReturnType<typeof stubFetch>, url: string) {
  const call = fetchMock.mock.calls.find(([called]) => called === url);
  expect(call).toBeDefined();
  return call![1]!;
}

describe('login (/api/admin/spots)', () => {
  it('shows a plain message, not a JSON parse error, for an HTML 502', async () => {
    stubFetch({ [SPOTS]: html(502) });

    await login();

    expect(await screen.findByText('操作に失敗しました')).toBeInTheDocument();
    const text = document.body.textContent ?? '';
    expect(text).not.toContain('JSON');
    expect(text).not.toContain('Unexpected');
    expect(text).not.toContain('<html');
  });

  it('treats an HTML 200 as a failure and stays on the login screen', async () => {
    stubFetch({ [SPOTS]: html(200) });

    await login();

    expect(await screen.findByText('操作に失敗しました')).toBeInTheDocument();
    expect(screen.getByLabelText('管理キー')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('Unexpected');
  });

  it('shows the error from the API as before', async () => {
    stubFetch({ [SPOTS]: error(401, '認証が必要です') });

    await login();

    expect(await screen.findByText('認証が必要です')).toBeInTheDocument();
  });

  it('sends the key as a Bearer token without caching', async () => {
    const fetchMock = stubFetch({ [SPOTS]: stored });

    await login();
    await screen.findByRole('heading', { name: '口コミの確認' });

    const init = sent(fetchMock, SPOTS);
    expect(init.method).toBe('GET');
    expect(init.headers).toEqual({ Authorization: `Bearer ${KEY}` });
    expect(init.cache).toBe('no-store');
    expect(init.body).toBeUndefined();
  });
});

describe.each([
  {
    heading: '口コミの確認',
    url: REVIEWS,
    missing: '口コミの機能はまだこの環境で使えません',
  },
  {
    heading: '利用者の投稿',
    url: SUBMISSIONS,
    missing: '投稿の機能はまだこの環境で使えません',
  },
])('$heading ($url)', ({ heading, url, missing }) => {
  it('says the feature is not available when the list is 404', async () => {
    stubFetch({ [SPOTS]: stored, [url]: error(404, '見つかりません') });

    const panel = await openPanel(heading);

    expect(await within(panel).findByRole('alert')).toHaveTextContent(missing);
  });

  it('shows a plain message for an HTML 502', async () => {
    stubFetch({ [SPOTS]: stored, [url]: html(502) });

    const panel = await openPanel(heading);

    const alert = await within(panel).findByRole('alert');
    expect(alert).toHaveTextContent('操作に失敗しました');
    expect(alert).not.toHaveTextContent('Unexpected');
  });

  it('shows the error from the API', async () => {
    stubFetch({ [SPOTS]: stored, [url]: error(409, 'X') });

    const panel = await openPanel(heading);

    expect(await within(panel).findByRole('alert')).toHaveTextContent(/^X$/);
  });

  it('sends the key as a Bearer token without caching', async () => {
    const fetchMock = stubFetch({
      [SPOTS]: stored,
      [url]: () => Response.json({}),
    });

    const panel = await openPanel(heading);
    await within(panel).findByRole('button', { name: '読み込み直す' });

    const init = sent(fetchMock, url);
    expect(init.method).toBe('GET');
    expect(init.headers).toEqual({ Authorization: `Bearer ${KEY}` });
    expect(init.cache).toBe('no-store');
  });
});
