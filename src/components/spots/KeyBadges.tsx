import type { KeyBadge } from '../../lib/search';
import styles from './KeyBadges.module.css';

const KIND_NAME: Record<KeyBadge['kind'], string> = {
  roof: '屋根',
  seats: '座れる人数',
  power: '電源',
  smoking: '喫煙所の屋内／屋外',
  cost: '料金',
};

/** 屋根・座れる人数・電源・喫煙所・料金を常に同じ順で並べ、未確認も「？」で明示する */
export function KeyBadges({ badges }: { badges: KeyBadge[] }) {
  return (
    <ul className={styles.list} aria-label="屋根・座れる人数・電源・料金">
      {badges.map((badge) => (
        <li
          key={badge.kind}
          className={`${styles.badge} ${styles[badge.tone]}`}
          data-kind={badge.kind}
          data-tone={badge.tone}
          title={
            badge.tone === 'unknown'
              ? `${KIND_NAME[badge.kind]}：未確認`
              : undefined
          }
        >
          {badge.tone === 'unknown' ? (
            <>
              <span aria-hidden="true">{badge.label}</span>
              <span className={styles.srOnly}>
                {KIND_NAME[badge.kind]}：未確認
              </span>
            </>
          ) : (
            badge.label
          )}
        </li>
      ))}
    </ul>
  );
}
