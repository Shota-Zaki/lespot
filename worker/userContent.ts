import { z } from 'zod';
import {
  MAX_FAVORITES,
  MAX_REVIEW_LENGTH,
  storedAuthorName,
} from '../src/lib/userContentRules';
import { SPOT_ID_PATTERN } from '../src/lib/validation';
import type { D1Database, D1PreparedStatement } from './d1';
import type { SessionUser } from './session';
import { accountSubmissionDeletes } from './submissions';

// お気に入り・口コミ・アカウント削除の D1 読み書き（I-29〜I-31）。
// 1リクエストあたりの読み書き行数を小さく保つ（docs/CLOUDFLARE.md の無料枠の決まり）。
// お気に入りの上限・口コミの文字数・投稿者名の整え方は、画面と共通の src/lib/userContentRules.ts にある。

/** スポットの ID。スポットを保存するときと同じ形（src/lib/validation.ts）だけを通す */
export const SPOT_ID = z.string().regex(SPOT_ID_PATTERN);

/** 1時間に投稿できる口コミの件数 */
export const MAX_REVIEWS_PER_HOUR = 5;
/** 1スポットで返す口コミの件数 */
export const REVIEWS_PER_SPOT = 50;
/** 1時間に口コミの投稿を試せる回数（消して書き直す繰り返しを止める。インスタンス内で数える） */
export const MAX_REVIEW_POSTS_PER_HOUR = 10;
/** 1時間にお気に入りを追加・削除できる件数（端末からの引き継ぎ200件が収まる大きさ） */
export const MAX_FAVORITE_CHANGES_PER_HOUR = 600;
/** 1時間に通報できる回数（同じ口コミへの繰り返しでも D1 を読み書きするため） */
export const MAX_REPORTS_PER_HOUR = 30;
/** この人数から通報されたら、運営者が判断するまで非公開にする */
export const REPORTS_TO_HIDE = 3;

export const favoritesChangeSchema = z
  .object({
    add: z.array(SPOT_ID).max(MAX_FAVORITES).default([]),
    remove: z.array(SPOT_ID).max(MAX_FAVORITES).default([]),
  })
  .strict();

export const reviewInputSchema = z
  .object({
    spotId: SPOT_ID,
    body: z
      .string()
      .transform((value) => value.trim())
      .pipe(z.string().min(1).max(MAX_REVIEW_LENGTH)),
  })
  .strict();

export interface PublicReview {
  id: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface AdminReview extends PublicReview {
  spotId: string;
  status: 'visible' | 'hidden';
  reports: number;
}

export type ReviewResult =
  | { ok: true; review: PublicReview }
  | { ok: false; reason: 'duplicate' | 'rate_limited' };

// ---- お気に入り ----

export async function listFavorites(
  db: D1Database,
  userId: string,
): Promise<string[]> {
  const { results } = await db
    .prepare(
      'SELECT spot_id FROM favorites WHERE user_id = ? ORDER BY created_at, spot_id',
    )
    .bind(userId)
    .all<{ spot_id: string }>();
  return results.map((row) => row.spot_id);
}

/** 追加・削除をまとめて反映し、反映後の一覧を返す。上限を超える追加は null */
export async function changeFavorites(
  db: D1Database,
  userId: string,
  change: { add: string[]; remove: string[] },
  now = new Date().toISOString(),
): Promise<string[] | null> {
  const before = await listFavorites(db, userId);
  const current = new Set(before);
  const remove = [...new Set(change.remove)].filter((id) => current.has(id));
  const add = [...new Set(change.add)]
    .filter((id) => !current.has(id) && !change.remove.includes(id))
    .sort();
  if (current.size - remove.length + add.length > MAX_FAVORITES) return null;
  const statements: D1PreparedStatement[] = [
    ...remove.map((id) =>
      db
        .prepare('DELETE FROM favorites WHERE user_id = ? AND spot_id = ?')
        .bind(userId, id),
    ),
    ...add.map((id) =>
      db
        .prepare(
          'INSERT OR IGNORE INTO favorites (user_id, spot_id, created_at) VALUES (?, ?, ?)',
        )
        .bind(userId, id, now),
    ),
  ];
  if (statements.length === 0) return before;
  await db.batch(statements);
  // 反映後の一覧は手元で作る（もう一度読むと、最大200行の読み込みが増える）。
  // 並びは通常 listFavorites と同じ（保存した順。同時に足した分はIDの順）。
  // 保存の時刻が既存の行と同じになった場合は、次に読み込んだときに並びが変わることがある。
  return [...before.filter((id) => !remove.includes(id)), ...add];
}

// ---- 口コミ ----

export async function listReviews(
  db: D1Database,
  spotId: string,
): Promise<PublicReview[]> {
  const { results } = await db
    .prepare(
      "SELECT id, author_name, body, created_at FROM reviews WHERE spot_id = ? AND status = 'visible' ORDER BY created_at DESC LIMIT ?",
    )
    .bind(spotId, REVIEWS_PER_SPOT)
    .all<{
      id: string;
      author_name: string;
      body: string;
      created_at: string;
    }>();
  return results.map((row) => ({
    id: row.id,
    authorName: row.author_name,
    body: row.body,
    createdAt: row.created_at,
  }));
}

/**
 * 本人の口コミ（どのスポットに書いたか、非公開にされているか）。
 * 画面で「自分の口コミを消す」を出すために使う。非公開の口コミも本人は消せる。
 */
export async function listOwnReviews(
  db: D1Database,
  userId: string,
): Promise<{ id: string; spotId: string; hidden: boolean }[]> {
  const { results } = await db
    .prepare('SELECT id, spot_id, status FROM reviews WHERE user_id = ?')
    .bind(userId)
    .all<{ id: string; spot_id: string; status: string }>();
  return results.map((row) => ({
    id: row.id,
    spotId: row.spot_id,
    hidden: row.status === 'hidden',
  }));
}

export async function createReview(
  db: D1Database,
  user: SessionUser,
  input: { spotId: string; body: string },
  now = new Date(),
  id: string = crypto.randomUUID(),
): Promise<ReviewResult> {
  const since = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const { results } = await db
    .prepare('SELECT spot_id, created_at FROM reviews WHERE user_id = ?')
    .bind(user.id)
    .all<{ spot_id: string; created_at: string }>();
  if (results.some((row) => row.spot_id === input.spotId))
    return { ok: false, reason: 'duplicate' };
  if (
    results.filter((row) => row.created_at > since).length >=
    MAX_REVIEWS_PER_HOUR
  )
    return { ok: false, reason: 'rate_limited' };
  const createdAt = now.toISOString();
  const authorName = storedAuthorName(user.name);
  const saved = await db
    .prepare(
      'INSERT OR IGNORE INTO reviews (id, spot_id, user_id, author_name, body, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .bind(id, input.spotId, user.id, authorName, input.body, createdAt)
    .run();
  if (saved.meta.changes !== 1) return { ok: false, reason: 'duplicate' };
  return {
    ok: true,
    review: { id, authorName, body: input.body, createdAt },
  };
}

/** 本人の口コミだけ消せる。消した口コミのスポットIDを返す（無ければ null） */
export async function deleteOwnReview(
  db: D1Database,
  userId: string,
  reviewId: string,
): Promise<string | null> {
  const row = await db
    .prepare('SELECT spot_id FROM reviews WHERE id = ? AND user_id = ?')
    .bind(reviewId, userId)
    .first<{ spot_id: string }>();
  if (!row) return null;
  await db
    .prepare('DELETE FROM reviews WHERE id = ? AND user_id = ?')
    .bind(reviewId, userId)
    .run();
  return row.spot_id;
}

/**
 * 口コミを通報する。本人の口コミは通報できない。
 * 通報が REPORTS_TO_HIDE 人に達したら非公開にする（運営者が管理画面で判断する）。
 */
export async function reportReview(
  db: D1Database,
  userId: string,
  reviewId: string,
  now = new Date().toISOString(),
): Promise<{ spotId: string; hidden: boolean } | null> {
  const review = await db
    .prepare('SELECT spot_id, user_id, status FROM reviews WHERE id = ?')
    .bind(reviewId)
    .first<{ spot_id: string; user_id: string; status: string }>();
  if (!review || review.user_id === userId) return null;
  await db
    .prepare(
      'INSERT OR IGNORE INTO review_reports (review_id, user_id, created_at) VALUES (?, ?, ?)',
    )
    .bind(reviewId, userId, now)
    .run();
  if (review.status === 'hidden')
    return { spotId: review.spot_id, hidden: false };
  const count = await db
    .prepare('SELECT COUNT(*) AS n FROM review_reports WHERE review_id = ?')
    .bind(reviewId)
    .first<{ n: number }>();
  if ((count?.n ?? 0) < REPORTS_TO_HIDE)
    return { spotId: review.spot_id, hidden: false };
  await db
    .prepare("UPDATE reviews SET status = 'hidden' WHERE id = ?")
    .bind(reviewId)
    .run();
  return { spotId: review.spot_id, hidden: true };
}

// ---- 運営者 ----

/** 通報された口コミと非公開の口コミ（運営者の確認用） */
export async function listReviewsForAdmin(
  db: D1Database,
): Promise<AdminReview[]> {
  const { results } = await db
    .prepare(
      `SELECT r.id, r.spot_id, r.author_name, r.body, r.status, r.created_at,
              (SELECT COUNT(*) FROM review_reports p WHERE p.review_id = r.id) AS reports
       FROM reviews r
       WHERE r.status = 'hidden'
          OR r.id IN (SELECT review_id FROM review_reports)
       ORDER BY r.created_at DESC LIMIT 200`,
    )
    .all<{
      id: string;
      spot_id: string;
      author_name: string;
      body: string;
      status: 'visible' | 'hidden';
      created_at: string;
      reports: number;
    }>();
  return results.map((row) => ({
    id: row.id,
    spotId: row.spot_id,
    authorName: row.author_name,
    body: row.body,
    status: row.status,
    createdAt: row.created_at,
    reports: row.reports,
  }));
}

/** 運営者が口コミを公開・非公開にする。公開に戻すときは通報の記録を消す */
export async function setReviewStatus(
  db: D1Database,
  reviewId: string,
  status: 'visible' | 'hidden',
): Promise<string | null> {
  const row = await db
    .prepare('SELECT spot_id FROM reviews WHERE id = ?')
    .bind(reviewId)
    .first<{ spot_id: string }>();
  if (!row) return null;
  const statements = [
    db
      .prepare('UPDATE reviews SET status = ? WHERE id = ?')
      .bind(status, reviewId),
  ];
  if (status === 'visible')
    statements.push(
      db
        .prepare('DELETE FROM review_reports WHERE review_id = ?')
        .bind(reviewId),
    );
  await db.batch(statements);
  return row.spot_id;
}

export async function deleteReviewAsAdmin(
  db: D1Database,
  reviewId: string,
): Promise<string | null> {
  const row = await db
    .prepare('SELECT spot_id FROM reviews WHERE id = ?')
    .bind(reviewId)
    .first<{ spot_id: string }>();
  if (!row) return null;
  await db.batch([
    db.prepare('DELETE FROM review_reports WHERE review_id = ?').bind(reviewId),
    db.prepare('DELETE FROM reviews WHERE id = ?').bind(reviewId),
  ]);
  return row.spot_id;
}

// ---- アカウント削除 ----

/**
 * 本人のアカウントと、本人が作ったデータをすべて消す。
 * 外部キーの連鎖削除に頼らず、テーブルごとに明示して消す。
 * 口コミを書いていたスポットのIDを返す（公開応答の使い回しを消すため）。
 */
export async function deleteAccount(
  db: D1Database,
  userId: string,
): Promise<string[]> {
  const own = await listOwnReviews(db, userId);
  await db.batch([
    db
      .prepare(
        'DELETE FROM review_reports WHERE user_id = ? OR review_id IN (SELECT id FROM reviews WHERE user_id = ?)',
      )
      .bind(userId, userId),
    db.prepare('DELETE FROM reviews WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM favorites WHERE user_id = ?').bind(userId),
    ...accountSubmissionDeletes(db, userId),
    db.prepare('DELETE FROM "session" WHERE "userId" = ?').bind(userId),
    db.prepare('DELETE FROM "account" WHERE "userId" = ?').bind(userId),
    db.prepare('DELETE FROM "user" WHERE "id" = ?').bind(userId),
  ]);
  return own.map((review) => review.spotId);
}
