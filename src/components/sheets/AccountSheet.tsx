import { useState } from 'react';
import { useModalSheet } from '../../hooks/useModalSheet';
import { useReturnFocus } from '../../hooks/useReturnFocus';
import { focusOnMount } from '../../lib/focusOnMount';
import {
  signOut,
  startSignIn,
  type AuthProvider,
  type AuthState,
} from '../../lib/authClient';
import { deleteAccount } from '../../lib/userApi';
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
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  /** 削除の確認を「やめる」の後、「アカウントを削除する」へフォーカスを戻す */
  const { setReturnFocusTo, returnFocusRef } = useReturnFocus();
  // Escape は一番内側だけを閉じる。確認が出ていれば確認を閉じ（「やめる」と同じ）、
  // なければシートを閉じる。削除中は確認を閉じない（「やめる」も押せない）。
  const dialogRef = useModalSheet(() => {
    if (!confirmingDelete) onClose();
    else if (!busy) cancelDelete();
  });

  function cancelDelete(): void {
    setConfirmingDelete(false);
    setReturnFocusTo('delete');
  }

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

  async function handleDeleteAccount() {
    setBusy(true);
    setError(null);
    try {
      await deleteAccount();
      setConfirmingDelete(false);
      onSignedOut();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'アカウントを削除できませんでした',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      ref={dialogRef}
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-title"
    >
      <div className={styles.card}>
        <div className={styles.topRow}>
          <h2 id="account-title" className={styles.heading} tabIndex={-1}>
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

        {state.status === 'signedIn' && !confirmingDelete && (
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
              <button
                type="button"
                className={styles.dangerLink}
                disabled={busy}
                ref={returnFocusRef('delete')}
                onClick={() => {
                  setReturnFocusTo(null);
                  setConfirmingDelete(true);
                }}
              >
                アカウントを削除する
              </button>
            </div>
          </>
        )}

        {state.status === 'signedIn' && confirmingDelete && (
          <>
            <p id="account-delete-note" className={styles.text}>
              アカウントを削除すると、保存済みの場所、あなたが書いた口コミ、あなたが投稿したスポットがすべて消えます。元に戻すことはできません。
            </p>
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.dangerButton}
                disabled={busy}
                onClick={() => void handleDeleteAccount()}
              >
                削除する
              </button>
              <button
                type="button"
                className={styles.secondaryButton}
                disabled={busy}
                ref={focusOnMount}
                aria-describedby="account-delete-note"
                onClick={cancelDelete}
              >
                やめる
              </button>
            </div>
          </>
        )}

        <p className={styles.legal}>
          <a href="/terms.html" target="_blank" rel="noopener">
            利用規約
          </a>
          <a href="/privacy.html" target="_blank" rel="noopener">
            プライバシーポリシー
          </a>
        </p>

        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
