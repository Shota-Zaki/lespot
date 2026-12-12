import type { ReactNode } from 'react';
import styles from './StatusPanel.module.css';
export function StatusPanel({
  title,
  children,
  error = false,
  level = 3,
}: {
  title: string;
  children?: ReactNode;
  error?: boolean;
  /**
   * 見出しの段。一覧の中（h2 の下）は 3。地図の場所（ページの h1 のすぐ下）は 2 にして、
   * 見出しの段を飛ばさない（axe の heading-order）
   */
  level?: 2 | 3;
}) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <div className={styles.panel} role={error ? 'alert' : 'status'}>
      <Heading className={styles.title}>{title}</Heading>
      {children}
    </div>
  );
}
