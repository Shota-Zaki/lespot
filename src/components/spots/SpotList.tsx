import type { SearchResult } from '../../lib/search';
import { SpotCard } from './SpotCard';
import styles from './SpotCard.module.css';

export function SpotList({
  results,
  selected,
  onSelect,
  onShowMap,
  today,
  hasUserLocation = false,
  sortedFromUser = false,
}: {
  results: SearchResult[];
  selected: string | null;
  onSelect: (id: string) => void;
  onShowMap: (id: string) => void;
  today: string;
  hasUserLocation?: boolean;
  /** 結果が現在地から近い順に並んでいるとき true（先頭に「いちばん近い」を出す） */
  sortedFromUser?: boolean;
}) {
  return (
    <div className={styles.list}>
      {hasUserLocation && (
        <p className={styles.walkNote}>
          徒歩分数は直線距離を分速80mで割った目安です（実際の道のりはもう少しかかります）。
        </p>
      )}
      {results.map((result, index) => (
        <SpotCard
          key={result.spot.id}
          result={result}
          index={index}
          selected={selected === result.spot.id}
          onSelect={() => onSelect(result.spot.id)}
          onShowMap={() => onShowMap(result.spot.id)}
          today={today}
          hasUserLocation={hasUserLocation}
          nearest={sortedFromUser && index === 0}
        />
      ))}
    </div>
  );
}
