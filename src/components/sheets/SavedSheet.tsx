import { useModalSheet } from '../../hooks/useModalSheet';
import type { Spot } from '../../lib/validation';
import styles from './SavedSheet.module.css';

// 保存済みの場所の一覧。ログインしていなければ端末内、ログイン中はアカウントの保存分を出す。

export function SavedSheet({
  spots,
  savedIds,
  signedIn,
  onSelect,
  onRemove,
  onClose,
  fallbackFocus,
}: {
  spots: Spot[];
  savedIds: string[];
  signedIn: boolean;
  onSelect: (spotId: string) => void;
  onRemove: (spotId: string) => void;
  onClose: () => void;
  /** 閉じるときに開いた元が消えていたら、フォーカスを戻す先 */
  fallbackFocus?: () => HTMLElement | null;
}) {
  const byId = new Map(spots.map((spot) => [spot.id, spot]));
  const saved = savedIds
    .map((id) => byId.get(id))
    .filter((spot): spot is Spot => spot !== undefined);
  const missing = savedIds.length - saved.length;
  const dialogRef = useModalSheet(onClose, fallbackFocus);

  /**
   * 「保存をやめる」を押すとその行が消えるので、先に次の行の「保存をやめる」へフォーカスを移す。
   * 次の行が無ければ前の行、それも無ければシートの見出しへ。
   */
  function remove(spotId: string, button: HTMLElement): void {
    const row = button.closest('li');
    const neighbor = row?.nextElementSibling ?? row?.previousElementSibling;
    (
      neighbor?.querySelector<HTMLElement>('[data-remove-saved]') ??
      document.getElementById('saved-title')
    )?.focus();
    onRemove(spotId);
  }

  return (
    <div
      ref={dialogRef}
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="saved-title"
    >
      <div className={styles.card}>
        <div className={styles.topRow}>
          <h2 id="saved-title" className={styles.heading} tabIndex={-1}>
            保存済みの場所
          </h2>
          <button
            type="button"
            className={styles.closeIcon}
            aria-label="保存済みの場所を閉じる"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <p className={styles.text}>
          {signedIn
            ? 'アカウントに保存しています。ほかの端末でもログインすると見られます。'
            : 'この端末に保存しています。ログインするとアカウントに引き継がれます。'}
        </p>

        {saved.length === 0 ? (
          <p className={styles.empty}>
            まだ保存した場所はありません。スポットを選んで「保存」を押すと、ここに並びます。
          </p>
        ) : (
          <ul className={styles.list}>
            {saved.map((spot) => (
              <li key={spot.id} className={styles.item}>
                <button
                  type="button"
                  className={styles.spotButton}
                  onClick={() => onSelect(spot.id)}
                >
                  <strong>{spot.name}</strong>
                  <span>{spot.address}</span>
                </button>
                <button
                  type="button"
                  className={styles.removeButton}
                  aria-label={`${spot.name}の保存をやめる`}
                  data-remove-saved=""
                  onClick={(event) => remove(spot.id, event.currentTarget)}
                >
                  保存をやめる
                </button>
              </li>
            ))}
          </ul>
        )}

        {missing > 0 && (
          <p className={styles.empty}>
            掲載が終わったスポットが{missing}件あります（一覧には出ません）。
          </p>
        )}
      </div>
    </div>
  );
}
