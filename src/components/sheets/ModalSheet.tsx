import type { ReactNode, RefObject } from 'react';
import styles from './ModalSheet.module.css';

// 3つのシート（アカウント・保存済み・投稿）の共通の骨組み。
// 背景・カード・見出しと × の行だけを描き、中身は children で受ける。
// useModalSheet は各シートで呼び、返った ref を dialogRef で受ける
// （フックをこの部品へ移すと effect の順が変わるため）。

export function ModalSheet({
  dialogRef,
  titleId,
  title,
  closeLabel,
  onClose,
  narrow = false,
  children,
}: {
  dialogRef: RefObject<HTMLDivElement | null>;
  /** 見出しの id。ダイアログの aria-labelledby にも使う */
  titleId: string;
  title: ReactNode;
  /** × ボタンの名前（aria-label） */
  closeLabel: string;
  onClose: () => void;
  /** true でカードの幅の上限を 400px に（既定は 420px） */
  narrow?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      ref={dialogRef}
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className={narrow ? `${styles.card} ${styles.narrow}` : styles.card}>
        <div className={styles.topRow}>
          <h2 id={titleId} className={styles.heading} tabIndex={-1}>
            {title}
          </h2>
          <button
            type="button"
            className={styles.closeIcon}
            aria-label={closeLabel}
            onClick={onClose}
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
