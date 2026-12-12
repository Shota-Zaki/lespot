import { ZodError, z } from 'zod';
import type { Env } from './d1';
import { authorized, json, logFailure, readJson, sameOrigin } from './http';
import { spend } from './limiter';
import {
  expiredSessionCookies,
  type GetUser,
  type SessionUser,
} from './session';
import { clearSubmissionsCache } from './submissions';
import {
  MAX_FAVORITE_CHANGES_PER_HOUR,
  MAX_REPORTS_PER_HOUR,
  MAX_REVIEW_POSTS_PER_HOUR,
  SPOT_ID,
  changeFavorites,
  createReview,
  deleteAccount,
  deleteOwnReview,
  deleteReviewAsAdmin,
  favoritesChangeSchema,
  listFavorites,
  listOwnReviews,
  listReviews,
  listReviewsForAdmin,
  reportReview,
  reviewInputSchema,
  setReviewStatus,
} from './userContent';

// お気に入り・口コミ・アカウント削除の API（I-29〜I-31）。
// 閲覧（口コミの一覧）はログイン不要。書き込みはログインと同一オリジンからの送信が必要。

export const MAX_BODY = 20_000;
const REVIEW_ID = /^[0-9a-f-]{36}$/;

/**
 * 口コミの公開応答をスポットごとに60秒だけ使い回し、D1 の読み込み行数を抑える。
 * 同じインスタンスで書き込みがあったスポットは消す（別インスタンスでは最大60秒古い内容が出る）。
 */
const REVIEWS_CACHE_MS = 60_000;
const REVIEWS_CACHE_MAX = 200;
const reviewsCache = new Map<string, { body: string; expires: number }>();

export function clearReviewsCache(spotId?: string): void {
  if (spotId === undefined) reviewsCache.clear();
  else reviewsCache.delete(spotId);
}

// 共通の応答とログイン確認は、スポット投稿の API（submissionApi.ts）でも使う
export const loginRequired = () => json({ error: 'ログインが必要です' }, 401);
export const badOrigin = () => json({ error: '不正な送信元です' }, 403);
export const badInput = () => json({ error: '入力内容が不正です' }, 400);
export const notFound = () => json({ error: '見つかりません' }, 404);
export const notAllowed = () =>
  json({ error: '許可されていない操作です' }, 405);
export const tooMany = (error: string) => json({ error }, 429);
export const HOUR_MS = 60 * 60 * 1000;

/** 書き込みの共通確認。送信元とログイン（D1 で確かめる）を見て、利用者か拒否の応答を返す */
export async function writer(
  request: Request,
  env: Env,
  getUser: GetUser,
): Promise<SessionUser | Response> {
  if (!sameOrigin(request)) return badOrigin();
  return (await getUser(request, env, { fresh: true })) ?? loginRequired();
}

async function getPublicReviews(url: URL, env: Env): Promise<Response> {
  const spotId = SPOT_ID.safeParse(url.searchParams.get('spotId'));
  if (!spotId.success) return badInput();
  const now = Date.now();
  let cached = reviewsCache.get(spotId.data);
  if (!cached || cached.expires <= now) {
    const body = JSON.stringify({
      reviews: await listReviews(env.DB, spotId.data),
    });
    if (reviewsCache.size >= REVIEWS_CACHE_MAX) reviewsCache.clear();
    cached = { body, expires: now + REVIEWS_CACHE_MS };
    reviewsCache.set(spotId.data, cached);
  }
  return new Response(cached.body, {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=60',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function favorites(
  request: Request,
  env: Env,
  getUser: GetUser,
): Promise<Response> {
  if (request.method === 'GET') {
    const user = await getUser(request, env);
    if (!user) return loginRequired();
    return json({ spotIds: await listFavorites(env.DB, user.id) });
  }
  if (request.method !== 'PUT') return notAllowed();
  const user = await writer(request, env, getUser);
  if (user instanceof Response) return user;
  const payload = await readJson(request, MAX_BODY);
  if (payload === 'too_large')
    return json({ error: 'データが大きすぎます' }, 413);
  const change = favoritesChangeSchema.parse(payload);
  if (
    !spend(
      `favorites:${user.id}`,
      Math.max(1, change.add.length + change.remove.length),
      MAX_FAVORITE_CHANGES_PER_HOUR,
      HOUR_MS,
    )
  )
    return tooMany('保存の操作が多すぎます。時間をおいてください');
  const spotIds = await changeFavorites(env.DB, user.id, change);
  if (!spotIds)
    return json({ error: '保存できる件数の上限を超えています' }, 409);
  return json({ spotIds });
}

async function reviews(
  request: Request,
  env: Env,
  getUser: GetUser,
  url: URL,
  rest: string,
): Promise<Response> {
  const method = request.method;
  if (rest === '') {
    if (method === 'GET') return getPublicReviews(url, env);
    if (method !== 'POST') return notAllowed();
    const user = await writer(request, env, getUser);
    if (user instanceof Response) return user;
    const payload = await readJson(request, MAX_BODY);
    if (payload === 'too_large')
      return json({ error: 'データが大きすぎます' }, 413);
    const input = reviewInputSchema.parse(payload);
    const busy = '短い時間に多くの口コミが投稿されました。時間をおいてください';
    // 消して書き直す繰り返しは D1 の件数では数えられないため、試した回数でも止める
    if (!spend(`reviews:${user.id}`, 1, MAX_REVIEW_POSTS_PER_HOUR, HOUR_MS))
      return tooMany(busy);
    const result = await createReview(env.DB, user, input);
    if (!result.ok)
      return result.reason === 'duplicate'
        ? json({ error: 'このスポットにはすでに口コミを書いています' }, 409)
        : tooMany(busy);
    clearReviewsCache(input.spotId);
    return json({ review: result.review }, 201);
  }
  if (rest === '/mine') {
    if (method !== 'GET') return notAllowed();
    const user = await getUser(request, env);
    if (!user) return loginRequired();
    return json({ reviews: await listOwnReviews(env.DB, user.id) });
  }
  const [, id, action, ...extra] = rest.split('/');
  if (!id || !REVIEW_ID.test(id) || extra.length > 0) return notFound();
  if (action === undefined) {
    if (method !== 'DELETE') return notAllowed();
    const user = await writer(request, env, getUser);
    if (user instanceof Response) return user;
    const spotId = await deleteOwnReview(env.DB, user.id, id);
    if (!spotId) return notFound();
    clearReviewsCache(spotId);
    return json({ ok: true });
  }
  if (action === 'report') {
    if (method !== 'POST') return notAllowed();
    const user = await writer(request, env, getUser);
    if (user instanceof Response) return user;
    if (!spend(`reports:${user.id}`, 1, MAX_REPORTS_PER_HOUR, HOUR_MS))
      return tooMany('通報の操作が多すぎます。時間をおいてください');
    const reported = await reportReview(env.DB, user.id, id);
    if (!reported) return notFound();
    if (reported.hidden) clearReviewsCache(reported.spotId);
    return json({ ok: true });
  }
  return notFound();
}

async function account(
  request: Request,
  env: Env,
  getUser: GetUser,
): Promise<Response> {
  if (request.method !== 'DELETE') return notAllowed();
  const user = await writer(request, env, getUser);
  if (user instanceof Response) return user;
  for (const spotId of await deleteAccount(env.DB, user.id))
    clearReviewsCache(spotId);
  // 本人の公開済みの投稿も消えるので、公開一覧を作り直す
  clearSubmissionsCache();
  const response = json({ ok: true });
  const secure = new URL(request.url).protocol === 'https:';
  for (const cookie of expiredSessionCookies(secure))
    response.headers.append('Set-Cookie', cookie);
  return response;
}

const adminStatusSchema = z
  .object({ status: z.enum(['visible', 'hidden']) })
  .strict();

async function adminReviews(
  request: Request,
  env: Env,
  rest: string,
): Promise<Response> {
  if (!(await authorized(request, env)))
    return json({ error: '認証が必要です' }, 401);
  const method = request.method;
  if (rest === '') {
    if (method !== 'GET') return notAllowed();
    return json({ reviews: await listReviewsForAdmin(env.DB) });
  }
  const id = rest.slice(1);
  if (!REVIEW_ID.test(id)) return notFound();
  if (method !== 'PUT' && method !== 'DELETE') return notAllowed();
  if (!sameOrigin(request)) return badOrigin();
  let spotId: string | null;
  if (method === 'PUT') {
    const payload = await readJson(request, MAX_BODY);
    if (payload === 'too_large')
      return json({ error: 'データが大きすぎます' }, 413);
    spotId = await setReviewStatus(
      env.DB,
      id,
      adminStatusSchema.parse(payload).status,
    );
  } else {
    spotId = await deleteReviewAsAdmin(env.DB, id);
  }
  if (!spotId) return notFound();
  clearReviewsCache(spotId);
  return json({ ok: true });
}

/** 該当する API なら応答を返す。どれにも当たらなければ null */
export async function handleUserApi(
  request: Request,
  env: Env,
  getUser: GetUser,
): Promise<Response | null> {
  const url = new URL(request.url);
  const { pathname } = url;
  const under = (base: string): string | null =>
    pathname === base
      ? ''
      : pathname.startsWith(`${base}/`)
        ? pathname.slice(base.length)
        : null;
  try {
    if (pathname === '/api/favorites')
      return await favorites(request, env, getUser);
    if (pathname === '/api/account')
      return await account(request, env, getUser);
    const adminRest = under('/api/admin/reviews');
    if (adminRest !== null) return await adminReviews(request, env, adminRest);
    const reviewRest = under('/api/reviews');
    if (reviewRest !== null)
      return await reviews(request, env, getUser, url, reviewRest);
    return null;
  } catch (error) {
    if (error instanceof ZodError || error instanceof SyntaxError)
      return badInput();
    logFailure(request, error);
    return json({ error: '処理できませんでした' }, 503);
  }
}
