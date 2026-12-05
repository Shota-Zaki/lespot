import { useState } from 'react';
import styles from './Admin.module.css';

// 運営者向け：通報された口コミ・非公開の口コミの確認。
// D1 の読み込みを増やさないよう、「読み込む」を押したときにだけ取得する。

interface AdminReview {
  id: string;
  spotId: string;
  authorName: string;
  body: string;
  status: 'visible' | 'hidden';
  createdAt: string;
  reports: number;
}

function parseReviews(payload: unknown): AdminReview[] {
  const list = (payload as { reviews?: unknown } | null)?.reviews;
  if (!Array.isArray(list)) return [];
  return list.filter(
    (item): item is AdminReview =>
      Boolean(item) &&
      typeof (item as AdminReview).id === 'string' &&
      typeof (item as AdminReview).spotId === 'string' &&
      typeof (item as AdminReview).authorName === 'string' &&
      typeof (item as AdminReview).body === 'string' &&
      typeof (item as AdminReview).createdAt === 'string' &&
      typeof (item as AdminReview).reports === 'number',
  );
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
    const response = await fetch(`/api/admin/reviews${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: 'no-store',
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok)
      throw new Error(
        response.status === 404 && path === ''
          ? '口コミの機能はまだこの環境で使えません'
          : payload && typeof payload === 'object' && 'error' in payload
            ? String(payload.error)
            : '操作に失敗しました',
      );
    return payload;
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
            通報された口コミと、非公開にした口コミを表示します。3人から通報された口コミは自動で非公開になります。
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
