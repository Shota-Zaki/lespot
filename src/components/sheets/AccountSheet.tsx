import { useState } from 'react';
import {
  signOut,
  startSignIn,
  type AuthProvider,
  type AuthState,
} from '../../lib/authClient';
import styles from './AccountSheet.module.css';

const PROVIDER_LABELS: Record<AuthProvider, string> = {
  google: 'Googleでログイン',
  line: 'LINEでログイン',
};

export function AccountSheet({
  state,
  onClose,
  onSignedOut,
}: {
  state: AuthState;
  onClose: () => void;
  onSignedOut: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSignIn(provider: AuthProvider) {
    setBusy(true);
    setError(null);
    try {
      await startSignIn(provider);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'ログインを開始できませんでした',
      );
      setBusy(false);
    }
  }

  async function handleSignOut() {
    setBusy(true);
    setError(null);
    try {
      await signOut();
      onSignedOut();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ログアウトできませんでした');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-title"
    >
      <div className={styles.card}>
        <div className={styles.topRow}>
          <h2 id="account-title" className={styles.heading}>
            アカウント
          </h2>
          <button
            type="button"
            className={styles.closeIcon}
            aria-label="アカウントを閉じる"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        {state.status === 'loading' && (
          <p className={styles.text} role="status">
            読み込み中…
          </p>
        )}

        {state.status === 'unavailable' && (
          <p className={styles.text}>
            ログインは準備中です。地図・一覧・スポットの詳細はログインなしで使えます。
          </p>
        )}

        {state.status === 'signedOut' && (
          <>
            <p className={styles.text}>
              ログインすると、口コミやスポットの投稿ができるようになります。地図や一覧はログインなしで使えます。
            </p>
            <div className={styles.actions}>
              {(['google', 'line'] as const)
                .filter((p) => state.providers[p])
                .map((provider) => (
                  <button
                    key={provider}
                    type="button"
                    className={`${styles.providerButton} ${styles[provider]}`}
                    disabled={busy}
                    onClick={() => void handleSignIn(provider)}
                  >
                    {PROVIDER_LABELS[provider]}
                  </button>
                ))}
            </div>
          </>
        )}

        {state.status === 'signedIn' && (
          <>
            <p className={styles.text}>
              <strong>{state.user.name || '利用者'}</strong>
              さんとしてログインしています。
            </p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.secondaryButton}
                disabled={busy}
                onClick={() => void handleSignOut()}
              >
                ログアウト
              </button>
            </div>
          </>
        )}

        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
