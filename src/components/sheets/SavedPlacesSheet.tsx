import { categories } from '../../lib/config';
import type { Spot } from '../../lib/validation';
import styles from './SheetCommon.module.css';

export function SavedPlacesSheet({
  spots,
  savedIds,
  onToggleSave,
  onSelectSpot,
}: {
  spots: Spot[];
  savedIds: string[];
  onToggleSave: (spotId: string) => void;
  onSelectSpot: (spot: Spot) => void;
}) {
  const savedSpots = savedIds
    .map((id) => spots.find((spot) => spot.id === id))
    .filter((spot): spot is Spot => Boolean(spot));

  const suggestions = spots
    .filter((spot) => !savedIds.includes(spot.id))
    .slice(0, 4);

  return (
    <div className={styles.body}>
      {savedSpots.length > 0 ? (
        <ul className={styles.list} aria-label="保存済みのスポット一覧">
          {savedSpots.map((spot) => (
            <li key={spot.id} className={styles.listItem}>
              <button
                type="button"
                className={styles.itemMain}
                onClick={() => onSelectSpot(spot)}
              >
                <span className={styles.itemTitle}>{spot.name}</span>
                <span className={styles.itemMeta}>
                  {categories[spot.category]} · {spot.address}
                </span>
              </button>
              <button
                type="button"
                className={styles.secondaryBtn}
                aria-label={`${spot.name}を保存から外す`}
                onClick={() => onToggleSave(spot.id)}
              >
                解除
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className={styles.emptyState}>
          <p>保存した休憩スポットはまだありません。</p>
          <p className={styles.notice}>
            地図上のピンを押して「保存」するか、下のおすすめからすぐに追加できます。
          </p>
        </div>
      )}

      {suggestions.length > 0 && (
        <>
          <h3 className={styles.sectionTitle}>近くのスポットをすぐ保存</h3>
          <ul className={styles.list}>
            {suggestions.map((spot) => (
              <li key={spot.id} className={styles.listItem}>
                <button
                  type="button"
                  className={styles.itemMain}
                  onClick={() => onSelectSpot(spot)}
                >
                  <span className={styles.itemTitle}>{spot.name}</span>
                  <span className={styles.itemMeta}>
                    {categories[spot.category]} · {spot.address}
                  </span>
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  aria-label={`${spot.name}を保存する`}
                  onClick={() => onToggleSave(spot.id)}
                >
                  保存
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
