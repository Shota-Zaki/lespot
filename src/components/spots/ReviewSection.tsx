import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ApiError,
  deleteReview,
  fetchOwnReviews,
  fetchReviews,
  postReview,
  reportReview,
  type OwnReview,
  type Review,
} from '../../lib/userApi';
import { MAX_REVIEW_LENGTH, trimAuthorName } from '../../lib/userContentRules';
import styles from './ReviewSection.module.css';

// スポット詳細の口コミ。読むのはログイン不要、書く・通報するにはログインが必要。
// D1 の読み込みを増やさないよう、「口コミを見る」を押したときにだけ取得する。

type Loaded =
  | { status: 'closed' }
  | { status: 'loading' }
  | { status: 'unavailable' }
  | { status: 'ready'; reviews: Review[]; own: OwnReview | null };

/** このスポットに自分が書いた口コミ（無ければ null）。未ログイン・取得失敗も null */
async function loadOwn(
  spotId: string,
  signedIn: boolean,
): Promise<OwnReview | null> {
  if (!signedIn) return null;
  const all = await fetchOwnReviews().catch(() => []);
  return all.find((review) => review.spotId === spotId) ?? null;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
}

export function ReviewSection({
  spotId,
  signedIn,
  userName,
  onRequestLogin,
}: {
  spotId: string;
  signedIn: boolean;
  /** ログイン中のアカウントの表示名。口コミに公開される名前として投稿欄に出す */
  userName?: string;
  onRequestLogin: () => void;
}) {
  const [state, setState] = useState<Loaded>({ status: 'closed' });
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [reported, setReported] = useState<string[]>([]);
  const shownName = trimAuthorName(userName ?? '');
  /** 自分の口コミを、どのログイン状態で調べたか */
  const ownCheckedFor = useRef<boolean | null>(null);
  const ready = state.status === 'ready';

  // 口コミを開いたあとにログイン・ログアウトしたら、自分の口コミを調べ直す
  useEffect(() => {
    if (!ready || ownCheckedFor.current === signedIn) return;
    ownCheckedFor.current = signedIn;
    let cancelled = false;
    void loadOwn(spotId, signedIn).then((own) => {
      if (!cancelled)
        setState((current) =>
          current.status === 'ready' ? { ...current, own } : current,
        );
    });
    return () => {
      cancelled = true;
    };
  }, [ready, signedIn, spotId]);

  async function open(): Promise<void> {
    setState({ status: 'loading' });
    setMessage(null);
    try {
      ownCheckedFor.current = signedIn;
      const [reviews, own] = await Promise.all([
        fetchReviews(spotId, signedIn),
        loadOwn(spotId, signedIn),
      ]);
      setState({ status: 'ready', reviews, own });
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
        own: { id: review.id, spotId, hidden: false },
      });
      setDraft('');
    });
  }

  function remove(id: string): void {
    if (state.status !== 'ready') return;
    void act(async () => {
      try {
        await deleteReview(id);
      } catch (error) {
        // すでに消えている（運営者が先に消したなど）なら、消せたものとして扱う
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
      setState({
        status: 'ready',
        reviews: state.reviews.filter((review) => review.id !== id),
        own: null,
      });
    });
  }

  function report(id: string): void {
    void act(async () => {
      await reportReview(id);
      setReported((ids) => [...ids, id]);
    });
  }

  const own = state.status === 'ready' ? state.own : null;
  /** 自分の口コミが一覧に出ていない（通報で非公開、または反映待ち） */
  const ownNotListed =
    state.status === 'ready' &&
    own !== null &&
    !state.reviews.some((review) => review.id === own.id);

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
                const mine = own?.id === review.id;
                return (
                  <li key={review.id} className={styles.item}>
                    <p className={styles.body}>{review.body}</p>
                    <div className={styles.meta}>
                      <span>
                        {review.authorName}・{formatDate(review.createdAt)}
                      </span>
                      {mine ? (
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

          {signedIn && own && !ownNotListed && (
            <p className={styles.note}>
              このスポットには口コミを書いています（1スポットにつき1件）。
            </p>
          )}

          {signedIn && own && ownNotListed && (
            <div className={styles.loginRow}>
              <p className={styles.note}>
                {own.hidden
                  ? 'あなたの口コミは、通報があったため非公開になっています。運営者が確認します。'
                  : 'あなたの口コミは投稿済みです（この一覧には出ていないことがあります）。'}
              </p>
              <button
                type="button"
                className={styles.link}
                disabled={busy}
                onClick={() => remove(own.id)}
              >
                自分の口コミを消す
              </button>
            </div>
          )}

          {signedIn && !own && (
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
              <p className={styles.note}>
                {/* サーバーが保存する名前と同じ整え方（前後の空白を除き、40文字まで） */}
                {shownName
                  ? `アカウントの表示名「${shownName}」で公開されます。`
                  : '「利用者」という名前で公開されます。'}
              </p>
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
