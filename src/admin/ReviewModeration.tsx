import { useState } from 'react';
import { z } from 'zod';
import type { AdminReview as WorkerAdminReview } from '../../worker/userContent';
import { anyNumber, validItemsIn, type Accepts } from '../lib/responseSchemas';
import { MIN_ACCOUNT_AGE_HOURS } from '../lib/userContentRules';
import { adminRequest } from './adminApi';
import styles from './Admin.module.css';

// 運営者向け：通報された口コミ・非公開の口コミの確認。
// D1 の読み込みを増やさないよう、「読み込む」を押したときにだけ取得する。

/** status は確かめない（'hidden' 以外は公開中として表示する） */
const adminReviewSchema = z.object({
  id: z.string(),
  spotId: z.string(),
  authorName: z.string(),
  body: z.string(),
  status: z.unknown().optional(),
  createdAt: z.string(),
  reports: anyNumber,
});

/** Worker が返す口コミ（worker/userContent.ts）が代入できなくなると、ここで型エラーになる */
type AdminReview = Accepts<
  z.infer<typeof adminReviewSchema>,
  WorkerAdminReview
>;

function parseReviews(payload: unknown): AdminReview[] {
  return validItemsIn(payload, 'reviews', adminReviewSchema) ?? [];
}

export function ReviewModeration({
  token,
  spotNames,
}: {
  token: string;
  spotNames: ReadonlyMap<string, string>;
}) {
  const [reviews, setReviews] = useState<AdminReview[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function call(
    path: string,
    method: 'GET' | 'PUT' | 'DELETE',
    body?: unknown,
  ): Promise<unknown> {
    return adminRequest(token, `/api/admin/reviews${path}`, {
      method,
      body,
      ...(path === ''
        ? { notFoundMessage: '口コミの機能はまだこの環境で使えません' }
        : {}),
    });
  }

  async function run(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '操作に失敗しました');
    } finally {
      setBusy(false);
    }
  }

  const load = () =>
    run(async () => setReviews(parseReviews(await call('', 'GET'))));

  const setStatus = (id: string, status: 'visible' | 'hidden') =>
    run(async () => {
      await call(`/${id}`, 'PUT', { status });
      setReviews(parseReviews(await call('', 'GET')));
    });

  const remove = (id: string) =>
    run(async () => {
      await call(`/${id}`, 'DELETE');
      setReviews((current) => current?.filter((r) => r.id !== id) ?? null);
    });

  return (
    <section
      className={styles.telemetrySection}
      aria-labelledby="admin-reviews-title"
    >
      <div className={styles.sectionTitle}>
        <div>
          <h2 id="admin-reviews-title">口コミの確認</h2>
          <p className={styles.help}>
            通報された口コミと、非公開にした口コミを表示します。3人から通報された口コミは自動で非公開になります。通報ができるのは、作成から
            {MIN_ACCOUNT_AGE_HOURS}
            時間以上たったアカウントだけです。
          </p>
        </div>
        <button type="button" disabled={busy} onClick={() => void load()}>
          {reviews ? '読み込み直す' : '読み込む'}
        </button>
      </div>

      {reviews && reviews.length === 0 && (
        <p className={styles.help}>確認が必要な口コミはありません。</p>
      )}

      {reviews && reviews.length > 0 && (
        <div className={styles.telemetryGrid}>
          {reviews.map((review) => (
            <div key={review.id} className={styles.telemetryCard}>
              <span className={styles.telemetryLabel}>
                {spotNames.get(review.spotId) ?? review.spotId}・
                {review.status === 'hidden' ? '非公開' : '公開中'}・通報
                {review.reports}件
              </span>
              <p>{review.body}</p>
              <small className={styles.telemetryMeta}>
                {review.authorName}・
                {review.createdAt.slice(0, 16).replace('T', ' ')}
              </small>
              <div className={styles.toolbar}>
                {review.status === 'hidden' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void setStatus(review.id, 'visible')}
                  >
                    公開に戻す
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void setStatus(review.id, 'hidden')}
                  >
                    非公開にする
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void remove(review.id)}
                >
                  削除する
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {message && (
        <p role="alert" className={styles.help}>
          {message}
        </p>
      )}
    </section>
  );
}
