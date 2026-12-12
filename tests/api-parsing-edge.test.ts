import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ReviewModeration } from '../src/admin/ReviewModeration';
import { SubmissionModeration } from '../src/admin/SubmissionModeration';
import { loadAuthState, startSignIn } from '../src/lib/authClient';
import {
  fetchPendingSubmissions,
  fetchPublishedSubmissions,
} from '../src/lib/submissionApi';
import { fetchOwnReviews, fetchReviews } from '../src/lib/userApi';

// api-parsing.test.ts の続き。JSON では作れない値（NaN・-Infinity・プロトタイプの無いオブジェクト）や、
// Object の持つ名前を入れたときの受け入れ方を、手書きの確認と zod の確認の両方で同じに保つ。
// res.json() がそのまま返す値を差し替えるので、JSON を通さない値も渡せる。

function stubValue(routes: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const path = url.split('?')[0]!;
      if (!(path in routes))
        return { ok: false, status: 404, json: async () => null };
      return { ok: true, status: 200, json: async () => routes[path] };
    }),
  );
}

const PUBLIC = {
  id: 'sub-1',
  name: '公園のベンチ',
  category: 'rest',
  lat: 35.17,
  lon: 136.9,
  cost: 'free',
  note: '入口の右',
  authorName: 'ざき',
  publishedBy: 'users',
};

const LISTED = {
  ...PUBLIC,
  status: 'pending',
  createdAt: '2026-12-01T00:00:00.000Z',
  mine: true,
  myVote: 'confirm',
  confirms: 2,
};

const REVIEW = {
  id: 'r-1',
  authorName: 'ざき',
  body: '静かでした',
  createdAt: '2026-12-01T00:00:00.000Z',
};

describe('有限でない数値', () => {
  it.each([
    ['lat が NaN', { lat: NaN }],
    ['lat が Infinity', { lat: Infinity }],
    ['lon が -Infinity', { lon: -Infinity }],
  ])('公開済みの投稿は %s の1件を捨てる', async (_label, patch) => {
    stubValue({
      '/api/submissions': { submissions: [{ ...PUBLIC, ...patch }, PUBLIC] },
    });

    expect(await fetchPublishedSubmissions()).toEqual([PUBLIC]);
  });

  it('確認待ちの投稿の confirms は NaN でも数値としてそのまま通す', async () => {
    stubValue({
      '/api/submissions/pending': {
        submissions: [{ ...LISTED, confirms: NaN }],
      },
    });

    const [item] = await fetchPendingSubmissions();
    expect(item?.confirms).toBeNaN();
  });

  it('管理画面の口コミは reports が NaN でも捨てずに表示する', async () => {
    stubValue({
      '/api/admin/reviews': {
        reviews: [
          {
            ...REVIEW,
            spotId: 'spot-a',
            status: 'visible',
            reports: NaN,
          },
        ],
      },
    });
    render(
      createElement(ReviewModeration, {
        token: 'key',
        spotNames: new Map([['spot-a', '栄のベンチ']]),
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: '読み込む' }));

    expect(
      (await screen.findByText('静かでした')).previousElementSibling,
    ).toHaveTextContent('栄のベンチ・公開中・通報NaN件');
  });

  it('管理画面の投稿は lat が NaN・wrongs が -Infinity でも捨てずに表示する', async () => {
    stubValue({
      '/api/admin/submissions': {
        submissions: [
          {
            ...PUBLIC,
            lat: NaN,
            status: 'hidden',
            createdAt: '2026-12-01T00:00:00.000Z',
            confirms: 0,
            wrongs: -Infinity,
          },
        ],
      },
    });
    render(createElement(SubmissionModeration, { token: 'key' }));
    await userEvent.click(screen.getByRole('button', { name: '読み込む' }));

    const name = await screen.findByText('公園のベンチ');
    expect(name.closest('p')?.previousElementSibling).toHaveTextContent(
      '非公開・確認0件・報告-Infinity件',
    );
    expect(
      screen.getByRole('link', { name: /場所を地図で開く/ }),
    ).toHaveTextContent('場所を地図で開く（NaN, 136.90000）');
  });
});

describe('プロトタイプの無いオブジェクト', () => {
  it('要素も包みも Object.create(null) で作られていても通す', async () => {
    const bare = <T extends object>(value: T): T =>
      Object.assign(Object.create(null) as T, value);
    stubValue({
      '/api/submissions': bare({ submissions: [bare(PUBLIC)] }),
      '/api/reviews': bare({ reviews: [bare(REVIEW)] }),
      '/api/reviews/mine': bare({
        reviews: [bare({ id: 'r-1', spotId: 'spot-a', hidden: true })],
      }),
    });

    expect(await fetchPublishedSubmissions()).toEqual([PUBLIC]);
    expect(await fetchReviews('spot-a')).toEqual([REVIEW]);
    expect(await fetchOwnReviews()).toEqual([
      { id: 'r-1', spotId: 'spot-a', hidden: true },
    ]);
  });
});

describe('Object の持つ名前', () => {
  it.each(['constructor', 'hasOwnProperty', 'valueOf'])(
    '公開済みの投稿の category が %s でも通す（手書きの in と同じ）',
    async (category) => {
      stubValue({
        '/api/submissions': { submissions: [{ ...PUBLIC, category }] },
      });

      expect(await fetchPublishedSubmissions()).toEqual([
        { ...PUBLIC, category },
      ]);
    },
  );

  it.each(['toString', 'constructor'])(
    '確認待ちの投稿の status が %s なら、その1件を捨てる',
    async (status) => {
      stubValue({
        '/api/submissions/pending': {
          submissions: [{ ...LISTED, status }, LISTED],
        },
      });

      expect(await fetchPendingSubmissions()).toEqual([LISTED]);
    },
  );
});

describe('ログインの細かい値', () => {
  const both = { google: true, line: true };

  it.each([
    ['空の文字列', '', ''],
    ['NaN', NaN, null],
    ['オブジェクト', { src: 'x' }, null],
  ])('image が %s のとき', async (_label, image, expected) => {
    stubValue({
      '/api/auth-providers': both,
      '/api/auth/get-session': { user: { name: 'ざき', image } },
    });

    expect(await loadAuthState()).toEqual({
      status: 'signedIn',
      providers: both,
      user: { name: 'ざき', image: expected },
    });
  });

  it.each([
    ['NaN', NaN],
    ['1', 1],
    ['配列', [true]],
  ])('google が %s なら使えない方法として扱う', async (_label, google) => {
    stubValue({
      '/api/auth-providers': { google, line: true },
      '/api/auth/get-session': null,
    });

    expect(await loadAuthState()).toEqual({
      status: 'signedOut',
      providers: { google: false, line: true },
    });
  });

  it('応答が ok でなければ、url が https でも始めない', async () => {
    window.localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 500,
        json: async () => ({ url: 'https://accounts.example.com/login' }),
      })),
    );

    await expect(startSignIn('google')).rejects.toThrow(
      'ログインを開始できませんでした',
    );
    expect(window.localStorage.length).toBe(0);
  });
});
