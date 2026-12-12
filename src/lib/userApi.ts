// お気に入り・口コミ・アカウント削除の API 呼び出し（Cloudflare Worker の /api/*）。
// Vercel 版や開発サーバーなど API が無い環境では ApiError になる。呼び出し側で「準備中」として扱う。

import { z } from 'zod';
import { validItemsIn } from './responseSchemas';

const reviewSchema = z.object({
  id: z.string(),
  authorName: z.string(),
  body: z.string(),
  createdAt: z.string(),
});

export type Review = z.infer<typeof reviewSchema>;

/** hidden は true のときだけ true */
const ownReviewSchema = z.object({
  id: z.string(),
  spotId: z.string(),
  hidden: z.boolean().catch(false),
});

/** 自分が書いた口コミ。hidden は通報で非公開にされている状態 */
export type OwnReview = z.infer<typeof ownReviewSchema>;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** スポット投稿の API（submissionApi.ts）でも使う */
export async function request(
  url: string,
  method = 'GET',
  body?: unknown,
  cache?: RequestCache,
): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      ...(cache ? { cache } : {}),
      headers: {
        accept: 'application/json',
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(0, '通信できませんでした。電波の状態を確認してください');
  }
  const data = (await res.json().catch(() => null)) as unknown;
  if (!res.ok) {
    const message =
      data &&
      typeof data === 'object' &&
      typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : '処理できませんでした';
    throw new ApiError(res.status, message);
  }
  return data;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

export async function fetchFavorites(): Promise<string[]> {
  const data = (await request('/api/favorites')) as { spotIds?: unknown };
  return stringArray(data?.spotIds);
}

export async function changeFavorites(change: {
  add?: string[];
  remove?: string[];
}): Promise<string[]> {
  const data = (await request('/api/favorites', 'PUT', change)) as {
    spotIds?: unknown;
  };
  return stringArray(data?.spotIds);
}

/**
 * スポットの口コミ（公開分）。
 * fresh はログイン中に使う。自分が書いた・消した直後に、ブラウザに残った60秒前の一覧を出さないため。
 */
export async function fetchReviews(
  spotId: string,
  fresh = false,
): Promise<Review[]> {
  const data = await request(
    `/api/reviews?spotId=${encodeURIComponent(spotId)}`,
    'GET',
    undefined,
    fresh ? 'no-store' : undefined,
  );
  const reviews = validItemsIn(data, 'reviews', reviewSchema);
  if (!reviews) throw new ApiError(0, '形式が不正です');
  return reviews;
}

/** 自分が書いた口コミ（非公開にされたものを含む） */
export async function fetchOwnReviews(): Promise<OwnReview[]> {
  const data = await request('/api/reviews/mine');
  return validItemsIn(data, 'reviews', ownReviewSchema) ?? [];
}

export async function postReview(
  spotId: string,
  body: string,
): Promise<Review> {
  const parsed = z
    .object({ review: reviewSchema })
    .safeParse(await request('/api/reviews', 'POST', { spotId, body }));
  if (!parsed.success) throw new ApiError(0, '形式が不正です');
  return parsed.data.review;
}

export async function deleteReview(id: string): Promise<void> {
  await request(`/api/reviews/${encodeURIComponent(id)}`, 'DELETE');
}

export async function reportReview(id: string): Promise<void> {
  await request(`/api/reviews/${encodeURIComponent(id)}/report`, 'POST');
}

export async function deleteAccount(): Promise<void> {
  await request('/api/account', 'DELETE');
}
