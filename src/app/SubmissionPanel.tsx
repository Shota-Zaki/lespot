import type { Dispatch, KeyboardEvent, RefObject, SetStateAction } from 'react';
import { categories } from '../lib/config';
import type { PublicSubmission } from '../lib/submissionRules';
import { SubmissionDetail } from '../components/spots/SubmissionDetail';
import styles from './App.module.css';

/** 地図で選んだ利用者の投稿の詳細パネル（状態は持たない） */
export function SubmissionPanel({
  panelRef,
  onKeyDown: handlePanelKeyDown,
  onClose: dismissPanel,
  selectedSubmission,
  signedIn,
  onSubmissionsChange: setSubmissions,
  onHiddenClose: closePanel,
}: {
  panelRef: RefObject<HTMLElement | null>;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  /** 閉じるボタン。フォーカスを開いたボタンへ戻す */
  onClose: () => void;
  selectedSubmission: PublicSubmission;
  signedIn: boolean;
  /** 非表示にした投稿を一覧から外すのに使う */
  onSubmissionsChange: Dispatch<SetStateAction<PublicSubmission[]>>;
  /** 投稿を非表示にした後に閉じる（フォーカスは動かさない） */
  onHiddenClose: () => void;
}) {
  return (
    <section
      ref={panelRef}
      className={`${styles.overlayPanel} ${styles.placePanel} ${styles.submissionPanel}`}
      aria-labelledby="selected-submission-title"
      onKeyDown={handlePanelKeyDown}
    >
      <header className={styles.placeHeader}>
        <div className={styles.placeHeaderBody}>
          <h2 id="selected-submission-title" tabIndex={-1}>
            {selectedSubmission.name}
          </h2>
          <div className={styles.placeMetaRow}>
            <span>{categories[selectedSubmission.category]}</span>
            <span>利用者の投稿</span>
          </div>
        </div>
        <button
          className={styles.closeButton}
          onClick={dismissPanel}
          aria-label="投稿の詳細を閉じる"
        >
          ×
        </button>
      </header>
      <SubmissionDetail
        key={selectedSubmission.id}
        submission={selectedSubmission}
        signedIn={signedIn}
        onHidden={(id) => {
          setSubmissions((list) => list.filter((item) => item.id !== id));
          closePanel();
        }}
      />
    </section>
  );
}
