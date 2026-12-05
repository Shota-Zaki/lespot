import { useState } from 'react';
import { voteSubmission } from '../../lib/submissionApi';
import type { PublicSubmission } from '../../lib/submissionRules';
import { ApiError } from '../../lib/userApi';
import styles from './SubmissionDetail.module.css';

// 公開済みの利用者の投稿の中身。運営者のスポットとは別のもので、出典・確認日を持たない。
// そのため「確認済み」とは表示せず、利用者の投稿であることを必ず示す。

const COST_TEXT: Record<PublicSubmission['cost'], string> = {
  unknown: '未確認',
  free: '無料',
  paid: '有料',
};

export function SubmissionDetail({
  submission,
  signedIn,
  onHidden,
}: {
  submission: PublicSubmission;
  signedIn: boolean;
  /** 報告が集まって非公開になったとき（地図から外す） */
  onHidden: (id: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [reported, setReported] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function report(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const result = await voteSubmission(submission.id, 'report');
      setReported(true);
      if (result.status === 'hidden') onHidden(submission.id);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        // すでに取り消された・非公開になった
        onHidden(submission.id);
        return;
      }
      setError(
        e instanceof ApiError && e.status === 401
          ? 'ログインの期限が切れました。もう一度ログインしてください'
          : e instanceof Error
            ? e.message
            : '処理できませんでした',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.body}>
      <p className={styles.warning}>
        {/* 運営者が承認した投稿でも、出典までは確かめていない。事実に合う文言だけを出す */}
        {submission.publishedBy === 'admin'
          ? '利用者の投稿です。運営者が公開を承認しましたが、出典の確認はしていません。'
          : '利用者の投稿です。運営者は内容を確認していません。'}
      </p>
      <dl className={styles.facts}>
        <div>
          <dt>料金</dt>
          <dd>{COST_TEXT[submission.cost]}</dd>
        </div>
        {submission.note && (
          <div>
            <dt>メモ</dt>
            <dd className={styles.note}>{submission.note}</dd>
          </div>
        )}
        <div>
          <dt>投稿者</dt>
          <dd>{submission.authorName}</dd>
        </div>
      </dl>
      {reported ? (
        <p className={styles.small} role="status">
          「間違っている」と報告しました。
        </p>
      ) : signedIn ? (
        <button
          type="button"
          className={styles.report}
          disabled={busy}
          onClick={() => void report()}
        >
          間違っている
        </button>
      ) : (
        <p className={styles.small}>
          内容が間違っているときは、ログインすると報告できます。
        </p>
      )}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}
