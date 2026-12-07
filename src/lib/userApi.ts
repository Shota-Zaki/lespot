// お気に入り・口コミ・アカウント削除の API 呼び出し（Cloudflare Worker の /api/*）。
// Vercel 版や開発サーバーなど API が無い環境では ApiError になる。呼び出し側で「準備中」として扱う。

export interface Review {
  id: string;
  authorName: string;
  body: string;
  createdAt: string;
}

/** 自分が書いた口コミ。hidden は通報で非公開にされている状態 */
export interface OwnReview {
  id: string;
  spotId: string;
  hidden: boolean;
}

export const MAX_REVIEW_LENGTH = 400;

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

function parseReview(value: unknown): Review | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (
    typeof v.id !== 'string' ||
    typeof v.authorName !== 'string' ||
    typeof v.body !== 'string' ||
    typeof v.createdAt !== 'string'
  )
    return null;
  return {
    id: v.id,
    authorName: v.authorName,
    body: v.body,
    createdAt: v.createdAt,
  };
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
  const data = (await request(
    `/api/reviews?spotId=${encodeURIComponent(spotId)}`,
    'GET',
    undefined,
    fresh ? 'no-store' : undefined,
  )) as { reviews?: unknown };
  if (!Array.isArray(data?.reviews)) throw new ApiError(0, '形式が不正です');
  return data.reviews
    .map(parseReview)
    .filter((review): review is Review => review !== null);
}

/** 自分が書いた口コミ（非公開にされたものを含む） */
export async function fetchOwnReviews(): Promise<OwnReview[]> {
  const data = (await request('/api/reviews/mine')) as { reviews?: unknown };
  if (!Array.isArray(data?.reviews)) return [];
  return data.reviews.flatMap((item) => {
    const v = (item ?? {}) as Record<string, unknown>;
    return typeof v.id === 'string' && typeof v.spotId === 'string'
      ? [{ id: v.id, spotId: v.spotId, hidden: v.hidden === true }]
      : [];
  });
}

export async function postReview(
  spotId: string,
  body: string,
): Promise<Review> {
  const data = (await request('/api/reviews', 'POST', { spotId, body })) as {
    review?: unknown;
  };
  const review = parseReview(data?.review);
  if (!review) throw new ApiError(0, '形式が不正です');
  return review;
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
