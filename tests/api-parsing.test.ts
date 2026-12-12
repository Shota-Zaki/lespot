import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ReviewModeration } from '../src/admin/ReviewModeration';
import { SubmissionModeration } from '../src/admin/SubmissionModeration';
import {
  hasSignInHint,
  loadAuthState,
  startSignIn,
} from '../src/lib/authClient';
import {
  fetchPendingSubmissions,
  fetchPublishedSubmissions,
  postSubmission,
  voteSubmission,
} from '../src/lib/submissionApi';
import {
  ApiError,
  fetchOwnReviews,
  fetchReviews,
  postReview,
} from '../src/lib/userApi';

// API の応答の受け入れ方（どれを通し、どれを捨て、何を既定の値にするか）。
// 手書きの確認を zod にそろえる前後で、同じ内容のまま通ることを確かめる。

/** URL（? より前）ごとに応答の本文を決めて fetch を差し替える。本文が文字列ならそのまま返す */
function stubJson(routes: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const path = url.split('?')[0]!;
      if (!(path in routes)) return new Response('not found', { status: 404 });
      const body = routes[path];
      return typeof body === 'string'
        ? new Response(body, { headers: { 'Content-Type': 'text/plain' } })
        : Response.json(body);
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

describe('公開済みの投稿（GET /api/submissions）', () => {
  it('形の合う投稿をそのまま通し、知らないキーは落とす', async () => {
    stubJson({ '/api/submissions': { submissions: [{ ...PUBLIC, x: 1 }] } });

    expect(await fetchPublishedSubmissions()).toEqual([PUBLIC]);
  });

  it.each([
    ['null', null],
    ['文字列', 'sub'],
    ['配列', [PUBLIC]],
    ['id が数値', { ...PUBLIC, id: 1 }],
    ['id が無い', { ...PUBLIC, id: undefined }],
    ['name が文字列でない', { ...PUBLIC, name: null }],
    ['category が知らない値', { ...PUBLIC, category: 'park' }],
    ['category が文字列でない', { ...PUBLIC, category: 3 }],
    ['lat が文字列', { ...PUBLIC, lat: '35.17' }],
    ['lon が無い', { ...PUBLIC, lon: undefined }],
    ['lat が範囲の外', { ...PUBLIC, lat: 36 }],
    ['lon が範囲の外', { ...PUBLIC, lon: 136.4 }],
  ])('%s の1件だけを捨て、ほかは残す', async (_label, bad) => {
    stubJson({ '/api/submissions': { submissions: [bad, PUBLIC] } });

    expect(await fetchPublishedSubmissions()).toEqual([PUBLIC]);
  });

  it('範囲の端（ちょうど境界）は通す', async () => {
    const edge = { ...PUBLIC, lat: 34.8, lon: 137.3 };
    stubJson({ '/api/submissions': { submissions: [edge] } });

    expect(await fetchPublishedSubmissions()).toEqual([edge]);
  });

  it('読めない項目は既定の値にして、その1件は残す', async () => {
    stubJson({
      '/api/submissions': {
        submissions: [
          { id: 'a', name: 'A', category: 'cafe', lat: 35, lon: 137 },
          {
            ...PUBLIC,
            cost: 'cheap',
            note: 5,
            authorName: null,
            publishedBy: 'someone',
          },
          { ...PUBLIC, publishedBy: null },
        ],
      },
    });

    const fallback = {
      cost: 'unknown',
      note: '',
      authorName: '利用者',
      publishedBy: null,
    };
    expect(await fetchPublishedSubmissions()).toEqual([
      { id: 'a', name: 'A', category: 'cafe', lat: 35, lon: 137, ...fallback },
      { ...PUBLIC, ...fallback },
      { ...PUBLIC, publishedBy: null },
    ]);
  });

  it.each([
    ['submissions が配列でない', { submissions: 'none' }],
    ['submissions が無い', {}],
    ['本文が null', null],
    ['本文が JSON でない', '<html>'],
  ])('%s ときは空の一覧', async (_label, body) => {
    stubJson({ '/api/submissions': body });

    expect(await fetchPublishedSubmissions()).toEqual([]);
  });
});

describe('確認待ちの投稿（GET /api/submissions/pending）', () => {
  it('形の合う投稿をそのまま通す', async () => {
    stubJson({ '/api/submissions/pending': { submissions: [LISTED] } });

    expect(await fetchPendingSubmissions()).toEqual([LISTED]);
  });

  it.each([
    ['status が知らない値', { ...LISTED, status: 'draft' }],
    ['status が無い', { ...LISTED, status: undefined }],
    ['公開の項目が合わない', { ...LISTED, category: 'park' }],
    ['null', null],
  ])('%s の1件だけを捨てる', async (_label, bad) => {
    stubJson({ '/api/submissions/pending': { submissions: [bad, LISTED] } });

    expect(await fetchPendingSubmissions()).toEqual([LISTED]);
  });

  it('読めない項目は既定の値にする', async () => {
    stubJson({
      '/api/submissions/pending': {
        submissions: [
          { ...PUBLIC, status: 'hidden' },
          {
            ...LISTED,
            status: 'published',
            createdAt: 7,
            mine: 'true',
            myVote: 'report',
            confirms: '2',
          },
          { ...LISTED, mine: false, myVote: 'wrong', confirms: 0 },
          { ...LISTED, myVote: null },
        ],
      },
    });

    const fallback = { createdAt: '', mine: false, myVote: null, confirms: 0 };
    expect(await fetchPendingSubmissions()).toEqual([
      { ...PUBLIC, status: 'hidden', ...fallback },
      { ...LISTED, status: 'published', ...fallback },
      { ...LISTED, mine: false, myVote: 'wrong', confirms: 0 },
      { ...LISTED, myVote: null },
    ]);
  });

  it.each([
    ['submissions が配列でない', { submissions: {} }],
    ['submissions が無い', {}],
    ['本文が null', null],
  ])('%s ときは「まだ使えません」の Error', async (_label, body) => {
    stubJson({ '/api/submissions/pending': body });

    await expect(fetchPendingSubmissions()).rejects.toThrow(
      '投稿の機能はまだこの環境で使えません',
    );
  });
});

describe('投稿の送信（POST /api/submissions）', () => {
  const draft = {
    name: '公園のベンチ',
    category: 'rest',
    lat: 35.17,
    lon: 136.9,
    cost: 'free',
    note: '',
  } as const;

  it('応答の submission を通す', async () => {
    stubJson({ '/api/submissions': { submission: LISTED } });

    expect(await postSubmission(draft)).toEqual(LISTED);
  });

  it.each([
    ['submission が合わない', { submission: { ...LISTED, status: 'draft' } }],
    ['submission が無い', {}],
    ['本文が null', null],
  ])('%s ときは「まだ使えません」の Error', async (_label, body) => {
    stubJson({ '/api/submissions': body });

    await expect(postSubmission(draft)).rejects.toThrow(
      '投稿の機能はまだこの環境で使えません',
    );
  });
});

describe('票（POST /api/submissions/<id>/confirm）', () => {
  it.each([
    [{ status: 'published', confirms: 3, extra: 1 }, 'published', 3],
    [{ status: 'pending' }, 'pending', 0],
    [{ status: 'hidden', confirms: '3' }, 'hidden', 0],
  ])('%j を通す', async (body, status, confirms) => {
    stubJson({ '/api/submissions/sub-1/confirm': body });

    expect(await voteSubmission('sub-1', 'confirm')).toEqual({
      status,
      confirms,
    });
  });

  it.each([
    ['status が知らない値', { status: 'done', confirms: 1 }],
    ['status が無い', { confirms: 1 }],
    ['本文が null', null],
  ])('%s ときは「まだ使えません」の Error', async (_label, body) => {
    stubJson({ '/api/submissions/sub-1/confirm': body });

    await expect(voteSubmission('sub-1', 'confirm')).rejects.toThrow(
      '投稿の機能はまだこの環境で使えません',
    );
  });
});

const REVIEW = {
  id: 'r-1',
  authorName: 'ざき',
  body: '静かでした',
  createdAt: '2026-12-01T00:00:00.000Z',
};

/** ApiError(0, '形式が不正です') で失敗すること */
async function expectBadFormat(promise: Promise<unknown>) {
  const error: unknown = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).status).toBe(0);
  expect((error as ApiError).message).toBe('形式が不正です');
}

describe('口コミの一覧（GET /api/reviews）', () => {
  it('形の合う口コミを通し、知らないキーは落とす', async () => {
    stubJson({ '/api/reviews': { reviews: [{ ...REVIEW, spotId: 's' }] } });

    expect(await fetchReviews('spot-a')).toEqual([REVIEW]);
  });

  it.each([
    ['null', null],
    ['文字列', 'r-1'],
    ['id が数値', { ...REVIEW, id: 1 }],
    ['authorName が無い', { ...REVIEW, authorName: undefined }],
    ['body が null', { ...REVIEW, body: null }],
    ['createdAt が数値', { ...REVIEW, createdAt: 1 }],
  ])('%s の1件だけを捨てる', async (_label, bad) => {
    stubJson({ '/api/reviews': { reviews: [bad, REVIEW] } });

    expect(await fetchReviews('spot-a')).toEqual([REVIEW]);
  });

  it.each([
    ['reviews が配列でない', { reviews: 'none' }],
    ['reviews が無い', {}],
    ['本文が null', null],
  ])('%s ときは「形式が不正です」', async (_label, body) => {
    stubJson({ '/api/reviews': body });

    await expectBadFormat(fetchReviews('spot-a'));
  });
});

describe('口コミの送信（POST /api/reviews）', () => {
  it('応答の review を通す', async () => {
    stubJson({ '/api/reviews': { review: { ...REVIEW, extra: true } } });

    expect(await postReview('spot-a', '静かでした')).toEqual(REVIEW);
  });

  it.each([
    ['review が合わない', { review: { ...REVIEW, body: 1 } }],
    ['review が無い', {}],
    ['本文が null', null],
  ])('%s ときは「形式が不正です」', async (_label, body) => {
    stubJson({ '/api/reviews': body });

    await expectBadFormat(postReview('spot-a', '静かでした'));
  });
});

describe('自分の口コミ（GET /api/reviews/mine）', () => {
  it('id と spotId が文字列の要素だけ残し、hidden は true のときだけ true', async () => {
    stubJson({
      '/api/reviews/mine': {
        reviews: [
          { id: 'r-1', spotId: 'spot-a', hidden: true, body: 'x' },
          { id: 'r-2', spotId: 'spot-b' },
          { id: 'r-3', spotId: 'spot-c', hidden: 'true' },
          { id: 'r-4', spotId: 'spot-d', hidden: false },
          { id: 5, spotId: 'spot-e' },
          { id: 'r-6' },
          null,
          'r-7',
        ],
      },
    });

    expect(await fetchOwnReviews()).toEqual([
      { id: 'r-1', spotId: 'spot-a', hidden: true },
      { id: 'r-2', spotId: 'spot-b', hidden: false },
      { id: 'r-3', spotId: 'spot-c', hidden: false },
      { id: 'r-4', spotId: 'spot-d', hidden: false },
    ]);
  });

  it.each([
    ['reviews が配列でない', { reviews: {} }],
    ['reviews が無い', {}],
    ['本文が null', null],
  ])('%s ときは空の一覧', async (_label, body) => {
    stubJson({ '/api/reviews/mine': body });

    expect(await fetchOwnReviews()).toEqual([]);
  });
});

describe('ログインの状態（/api/auth-providers と /api/auth/get-session）', () => {
  const both = { google: true, line: true };

  it.each([
    ['オブジェクトでない', 'yes'],
    ['null', null],
    ['配列', [true, true]],
    ['true でない値だけ', { google: 'true', line: 1 }],
  ])('ログイン方法が %s ときは unavailable', async (_label, providers) => {
    stubJson({
      '/api/auth-providers': providers,
      '/api/auth/get-session': { user: { name: 'ざき' } },
    });

    expect(await loadAuthState()).toEqual({ status: 'unavailable' });
  });

  it('true の方法だけを使える方法として通す', async () => {
    stubJson({
      '/api/auth-providers': { google: true, line: 'true', extra: true },
      '/api/auth/get-session': null,
    });

    expect(await loadAuthState()).toEqual({
      status: 'signedOut',
      providers: { google: true, line: false },
    });
  });

  it.each([
    [{ user: { name: 'ざき', image: 'https://example.com/a.png', id: 'u' } }],
    [{ user: { name: '', image: 'x' }, session: {} }],
  ])('user.name が文字列の %j はログイン中', async (session) => {
    stubJson({
      '/api/auth-providers': both,
      '/api/auth/get-session': session,
    });

    expect(await loadAuthState()).toEqual({
      status: 'signedIn',
      providers: both,
      user: { name: session.user.name, image: session.user.image },
    });
  });

  it.each([
    ['無い', { name: 'ざき' }],
    ['null', { name: 'ざき', image: null }],
    ['数値', { name: 'ざき', image: 3 }],
  ])('image が %s ときは null にしてログイン中', async (_label, user) => {
    stubJson({
      '/api/auth-providers': both,
      '/api/auth/get-session': { user },
    });

    expect(await loadAuthState()).toEqual({
      status: 'signedIn',
      providers: both,
      user: { name: 'ざき', image: null },
    });
  });

  it.each([
    ['本文が null', null],
    ['user が無い', {}],
    ['user が null', { user: null }],
    ['user が文字列', { user: 'ざき' }],
    ['name が無い', { user: { image: 'x' } }],
    ['name が数値', { user: { name: 1 } }],
    ['本文が文字列', '"ざき"'],
  ])('セッションの %s ときはログインしていない', async (_label, session) => {
    stubJson({
      '/api/auth-providers': both,
      '/api/auth/get-session': session,
    });

    expect(await loadAuthState()).toEqual({
      status: 'signedOut',
      providers: both,
    });
  });
});

describe('ログインの開始（POST /api/auth/sign-in/social）', () => {
  it.each([
    ['url が無い', {}],
    ['url が数値', { url: 1 }],
    ['本文が null', null],
    ['本文が JSON でない', '<html>'],
    ['url が https でない', { url: 'http://example.com/login' }],
  ])('%s ときは始めず、目印も付けない', async (_label, body) => {
    window.localStorage.clear();
    stubJson({ '/api/auth/sign-in/social': body });

    await expect(startSignIn('google')).rejects.toThrow(
      'ログインを開始できませんでした',
    );
    expect(hasSignInHint()).toBe(false);
  });

  it('url が https の文字列なら通す（知らないキーは無視する）', async () => {
    window.localStorage.clear();
    // jsdom は画面の移動をしない（「Not implemented」の記録だけ出す）
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubJson({
      '/api/auth/sign-in/social': {
        url: 'https://accounts.example.com/login',
        redirect: true,
      },
    });

    await expect(startSignIn('google')).resolves.toBeUndefined();
    expect(hasSignInHint()).toBe(true);
    window.localStorage.clear();
  });
});

async function loadPanel() {
  await userEvent.click(screen.getByRole('button', { name: '読み込む' }));
  await screen.findByRole('button', { name: '読み込み直す' });
}

describe('管理画面の口コミ（GET /api/admin/reviews）', () => {
  const ADMIN_REVIEW = {
    ...REVIEW,
    spotId: 'spot-a',
    status: 'visible',
    reports: 2,
  };

  async function show(body: unknown) {
    stubJson({ '/api/admin/reviews': body });
    render(
      createElement(ReviewModeration, {
        token: 'key',
        spotNames: new Map([['spot-a', '栄のベンチ']]),
      }),
    );
    await loadPanel();
  }

  it('形の合う口コミを表示し、status は確かめない（hidden 以外は公開中）', async () => {
    await show({
      reviews: [
        { ...ADMIN_REVIEW, body: '公開の口コミ' },
        {
          ...ADMIN_REVIEW,
          id: 'r-2',
          body: '非公開の口コミ',
          status: 'hidden',
        },
        { ...ADMIN_REVIEW, id: 'r-3', body: '知らない状態', status: 'gone' },
        { ...ADMIN_REVIEW, id: 'r-4', body: '状態なし', status: undefined },
        { ...ADMIN_REVIEW, id: 'r-5', body: '状態が数値', status: 1 },
      ],
    });

    const labels = ['公開の口コミ', '非公開の口コミ', '知らない状態'].map(
      (body) => screen.getByText(body).previousElementSibling?.textContent,
    );
    expect(labels).toEqual([
      '栄のベンチ・公開中・通報2件',
      '栄のベンチ・非公開・通報2件',
      '栄のベンチ・公開中・通報2件',
    ]);
    expect(
      screen.getByText('状態なし').previousElementSibling,
    ).toHaveTextContent('公開中');
    expect(
      screen.getByText('状態が数値').previousElementSibling,
    ).toHaveTextContent('公開中');
    expect(screen.getAllByRole('button', { name: '公開に戻す' })).toHaveLength(
      1,
    );
  });

  it.each([
    ['null', null],
    ['id が数値', { ...ADMIN_REVIEW, id: 1 }],
    ['spotId が無い', { ...ADMIN_REVIEW, spotId: undefined }],
    ['authorName が null', { ...ADMIN_REVIEW, authorName: null }],
    ['body が数値', { ...ADMIN_REVIEW, body: 1 }],
    ['createdAt が無い', { ...ADMIN_REVIEW, createdAt: undefined }],
    ['reports が文字列', { ...ADMIN_REVIEW, reports: '2' }],
  ])('%s の1件だけを捨てる', async (_label, bad) => {
    await show({ reviews: [bad, { ...ADMIN_REVIEW, body: '残る口コミ' }] });

    expect(screen.getByText('残る口コミ')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '削除する' })).toHaveLength(1);
  });

  it.each([
    ['reviews が配列でない', { reviews: 'none' }],
    ['reviews が無い', {}],
    ['本文が JSON でない', '<html>'],
  ])('%s ときは「ありません」', async (_label, body) => {
    await show(body);

    expect(
      screen.getByText('確認が必要な口コミはありません。'),
    ).toBeInTheDocument();
  });
});

describe('管理画面の投稿（GET /api/admin/submissions）', () => {
  const ADMIN_SUBMISSION = {
    ...PUBLIC,
    status: 'pending',
    createdAt: '2026-12-01T00:00:00.000Z',
    confirms: 1,
    wrongs: 0,
  };

  async function show(body: unknown) {
    stubJson({ '/api/admin/submissions': body });
    render(createElement(SubmissionModeration, { token: 'key' }));
    await loadPanel();
  }

  /** 名前の次の行（種類・料金） */
  function detailOf(name: string): string | null | undefined {
    return screen.getByText(name).closest('p')?.nextElementSibling?.textContent;
  }

  it('知らない category の投稿を捨てずに、そのまま表示する', async () => {
    await show({
      submissions: [
        { ...ADMIN_SUBMISSION, name: '公園', category: 'park' },
        { ...ADMIN_SUBMISSION, id: 'sub-2', name: 'カフェ', category: 'cafe' },
      ],
    });

    expect(detailOf('公園')).toBe('park・料金：無料');
    expect(detailOf('カフェ')).toBe('カフェ・料金：無料');
  });

  it('cost が無い・知らない値の投稿を「料金：未確認」で表示する', async () => {
    await show({
      submissions: [
        { ...ADMIN_SUBMISSION, name: '料金なし', cost: undefined },
        { ...ADMIN_SUBMISSION, id: 'sub-2', name: '知らない料金', cost: 'x' },
        { ...ADMIN_SUBMISSION, id: 'sub-3', name: '料金が数値', cost: 5 },
        { ...ADMIN_SUBMISSION, id: 'sub-4', name: '有料の所', cost: 'paid' },
      ],
    });

    expect(detailOf('料金なし')).toBe('ベンチ・休憩スペース・料金：未確認');
    expect(detailOf('知らない料金')).toBe('ベンチ・休憩スペース・料金：未確認');
    expect(detailOf('料金が数値')).toBe('ベンチ・休憩スペース・料金：未確認');
    expect(detailOf('有料の所')).toBe('ベンチ・休憩スペース・料金：有料');
  });

  it('publishedBy は確かめない（admin 以外は「利用者の確認で公開」）', async () => {
    const published = { ...ADMIN_SUBMISSION, status: 'published' };
    await show({
      submissions: [
        { ...published, name: '運営者', publishedBy: 'admin' },
        { ...published, id: 'sub-2', name: '利用者', publishedBy: 'users' },
        { ...published, id: 'sub-3', name: '値なし', publishedBy: undefined },
        { ...published, id: 'sub-4', name: '知らない値', publishedBy: 7 },
        { ...ADMIN_SUBMISSION, id: 'sub-5', name: '確認待ちの所' },
        {
          ...ADMIN_SUBMISSION,
          id: 'sub-6',
          name: '隠した所',
          status: 'hidden',
        },
      ],
    });

    const label = (name: string) =>
      screen.getByText(name).closest('p')?.previousElementSibling?.textContent;
    expect(label('運営者')).toBe('公開中・確認1件・報告0件（運営者が公開）');
    expect(label('利用者')).toBe(
      '公開中・確認1件・報告0件（利用者の確認で公開）',
    );
    expect(label('値なし')).toBe(
      '公開中・確認1件・報告0件（利用者の確認で公開）',
    );
    expect(label('知らない値')).toBe(
      '公開中・確認1件・報告0件（利用者の確認で公開）',
    );
    expect(label('確認待ちの所')).toBe('確認待ち・確認1件・報告0件');
    expect(label('隠した所')).toBe('非公開・確認1件・報告0件');
  });

  it('範囲の外の場所でも捨てない（管理画面は場所の範囲を確かめない）', async () => {
    await show({
      submissions: [{ ...ADMIN_SUBMISSION, name: '遠い所', lat: 40, lon: 0 }],
    });

    expect(screen.getByText('遠い所')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /場所を地図で開く/ }),
    ).toHaveTextContent('場所を地図で開く（40.00000, 0.00000）');
  });

  it.each([
    ['null', null],
    ['id が数値', { ...ADMIN_SUBMISSION, id: 1 }],
    ['name が無い', { ...ADMIN_SUBMISSION, name: undefined }],
    ['category が数値', { ...ADMIN_SUBMISSION, category: 1 }],
    ['lat が文字列', { ...ADMIN_SUBMISSION, lat: '35' }],
    ['lon が無い', { ...ADMIN_SUBMISSION, lon: undefined }],
    ['note が無い', { ...ADMIN_SUBMISSION, note: undefined }],
    ['authorName が null', { ...ADMIN_SUBMISSION, authorName: null }],
    ['createdAt が数値', { ...ADMIN_SUBMISSION, createdAt: 1 }],
    ['confirms が文字列', { ...ADMIN_SUBMISSION, confirms: '1' }],
    ['wrongs が無い', { ...ADMIN_SUBMISSION, wrongs: undefined }],
    ['status が知らない値', { ...ADMIN_SUBMISSION, status: 'draft' }],
    ['status が無い', { ...ADMIN_SUBMISSION, status: undefined }],
  ])('%s の1件だけを捨てる', async (_label, bad) => {
    await show({
      submissions: [bad, { ...ADMIN_SUBMISSION, name: '残る投稿' }],
    });

    expect(screen.getByText('残る投稿')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '削除する' })).toHaveLength(1);
  });

  it.each([
    ['submissions が配列でない', { submissions: 'none' }],
    ['submissions が無い', {}],
    ['本文が JSON でない', '<html>'],
  ])('%s ときは「投稿はありません」', async (_label, body) => {
    await show(body);

    expect(screen.getByText('投稿はありません。')).toBeInTheDocument();
  });
});

// サーバーが返さない形だが、手書きの確認が通していたもの。zod にそろえても同じ結果にしてある。
// どれも直したほうがよい癖なので、直す PR ではこの describe ごと書き換えてよい。
describe('手書きの確認の細かい癖（そろえる前と同じ）', () => {
  it('有限でない数値（1e999）の confirms・reports も数値として通す', async () => {
    stubJson({
      '/api/submissions/sub-1/confirm': '{"status":"pending","confirms":1e999}',
      '/api/submissions/pending': `{"submissions":[${JSON.stringify(LISTED).replace('"confirms":2', '"confirms":1e999')}]}`,
    });

    expect(await voteSubmission('sub-1', 'confirm')).toEqual({
      status: 'pending',
      confirms: Infinity,
    });
    expect(await fetchPendingSubmissions()).toEqual([
      { ...LISTED, confirms: Infinity },
    ]);
  });

  it('category が Object の持つ名前（toString）でも、公開済みの投稿として通す', async () => {
    const odd = { ...PUBLIC, category: 'toString' };
    stubJson({ '/api/submissions': { submissions: [odd] } });

    expect(await fetchPublishedSubmissions()).toEqual([odd]);
  });

  it('管理画面の投稿は、有限でない数値と、文字列にすると合う status（配列）を通す', async () => {
    stubJson({
      '/api/admin/submissions':
        '{"submissions":[{"id":"a","name":"遠い数","category":"rest","lat":35,"lon":137,"note":"","authorName":"ざき","createdAt":"2026-12-01","confirms":1e999,"wrongs":0,"status":["hidden"]}]}',
    });
    render(createElement(SubmissionModeration, { token: 'key' }));
    await loadPanel();

    expect(
      screen.getByText('遠い数').closest('p')?.previousElementSibling
        ?.textContent,
    ).toBe('非公開・確認Infinity件・報告0件');
  });
});
