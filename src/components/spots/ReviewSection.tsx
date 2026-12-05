import { useState, type FormEvent } from 'react';
import {
  ApiError,
  MAX_REVIEW_LENGTH,
  deleteReview,
  fetchOwnReviewIds,
  fetchReviews,
  postReview,
  reportReview,
  type Review,
} from '../../lib/userApi';
import styles from './ReviewSection.module.css';

// スポット詳細の口コミ。読むのはログイン不要、書く・通報するにはログインが必要。
// D1 の読み込みを増やさないよう、「口コミを見る」を押したときにだけ取得する。

type Loaded =
  | { status: 'closed' }
  | { status: 'loading' }
  | { status: 'unavailable' }
  | { status: 'ready'; reviews: Review[]; ownIds: string[] };

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

export function ReviewSection({
  spotId,
  signedIn,
  onRequestLogin,
}: {
  spotId: string;
  signedIn: boolean;
  onRequestLogin: () => void;
}) {
  const [state, setState] = useState<Loaded>({ status: 'closed' });
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [reported, setReported] = useState<string[]>([]);

  async function open(): Promise<void> {
    setState({ status: 'loading' });
    setMessage(null);
    try {
      const [reviews, ownIds] = await Promise.all([
        fetchReviews(spotId),
        signedIn ? fetchOwnReviewIds().catch(() => []) : Promise.resolve([]),
      ]);
      setState({ status: 'ready', reviews, ownIds });
    } catch {
      setState({ status: 'unavailable' });
    }
  }

  async function act(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (error) {
      setMessage(
        error instanceof ApiError && error.status === 401
          ? 'ログインの期限が切れました。もう一度ログインしてください'
          : error instanceof Error
            ? error.message
            : '処理できませんでした',
      );
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent): void {
    event.preventDefault();
    const body = draft.trim();
    if (!body || state.status !== 'ready') return;
    void act(async () => {
      const review = await postReview(spotId, body);
      setState({
        status: 'ready',
        reviews: [review, ...state.reviews],
        ownIds: [...state.ownIds, review.id],
      });
      setDraft('');
    });
  }

  function remove(id: string): void {
    if (state.status !== 'ready') return;
    void act(async () => {
      await deleteReview(id);
      setState({
        status: 'ready',
        reviews: state.reviews.filter((review) => review.id !== id),
        ownIds: state.ownIds.filter((own) => own !== id),
      });
    });
  }

  function report(id: string): void {
    void act(async () => {
      await reportReview(id);
      setReported((ids) => [...ids, id]);
    });
  }

  const hasOwn =
    state.status === 'ready' &&
    state.reviews.some((review) => state.ownIds.includes(review.id));

  return (
    <section className={styles.section} aria-label="口コミ">
      <div className={styles.header}>
        <div>
          <span className={styles.title}>口コミ</span>
          <p className={styles.sub}>座り心地や目印のひとことメモ</p>
        </div>
        {state.status === 'closed' && (
          <button
            type="button"
            className={styles.primary}
            onClick={() => void open()}
          >
            口コミを見る
          </button>
        )}
      </div>

      {state.status === 'loading' && (
        <p className={styles.note} role="status">
          読み込み中…
        </p>
      )}

      {state.status === 'unavailable' && (
        <p className={styles.note}>口コミは準備中です。</p>
      )}

      {state.status === 'ready' && (
        <>
          {state.reviews.length === 0 ? (
            <p className={styles.note}>まだ口コミはありません。</p>
          ) : (
            <ul className={styles.list}>
              {state.reviews.map((review) => {
                const own = state.ownIds.includes(review.id);
                return (
                  <li key={review.id} className={styles.item}>
                    <p className={styles.body}>{review.body}</p>
                    <div className={styles.meta}>
                      <span>
                        {review.authorName}・{formatDate(review.createdAt)}
                      </span>
                      {own ? (
                        <button
                          type="button"
                          className={styles.link}
                          disabled={busy}
                          onClick={() => remove(review.id)}
                        >
                          自分の口コミを消す
                        </button>
                      ) : reported.includes(review.id) ? (
                        <span>通報しました</span>
                      ) : (
                        signedIn && (
                          <button
                            type="button"
                            className={styles.link}
                            disabled={busy}
                            aria-label={`${review.authorName}さんの口コミを通報`}
                            onClick={() => report(review.id)}
                          >
                            通報
                          </button>
                        )
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {!signedIn && (
            <div className={styles.loginRow}>
              <p className={styles.note}>
                口コミを書くにはログインが必要です。
              </p>
              <button
                type="button"
                className={styles.primary}
                onClick={onRequestLogin}
              >
                ログインして書く
              </button>
            </div>
          )}

          {signedIn && hasOwn && (
            <p className={styles.note}>
              このスポットには口コミを書いています（1スポットにつき1件）。
            </p>
          )}

          {signedIn && !hasOwn && (
            <form className={styles.form} onSubmit={submit}>
              <label className={styles.label} htmlFor={`review-${spotId}`}>
                口コミを書く
              </label>
              <textarea
                id={`review-${spotId}`}
                className={styles.textarea}
                value={draft}
                maxLength={MAX_REVIEW_LENGTH}
                rows={3}
                placeholder="実際に利用して分かったことを書いてください"
                onChange={(event) => setDraft(event.target.value)}
              />
              <div className={styles.formFooter}>
                <span className={styles.counter}>
                  {draft.length}/{MAX_REVIEW_LENGTH}
                </span>
                <button
                  type="submit"
                  className={styles.primary}
                  disabled={busy || draft.trim().length === 0}
                >
                  投稿する
                </button>
              </div>
            </form>
          )}
        </>
      )}

      {message && (
        <p role="alert" className={styles.error}>
          {message}
        </p>
      )}
    </section>
  );
}
