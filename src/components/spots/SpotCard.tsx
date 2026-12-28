import { categories } from '../../lib/config';
import {
  formatDistance,
  formatWalkingDistance,
  formatWalkingMinutesShort,
  getExtraAmenityTags,
  getKeyBadges,
  type SearchResult,
} from '../../lib/search';
import { isFresh } from '../../lib/validation';
import { PIN_THEMES, resolvePinGenre, type PinGenre } from '../../lib/pinTheme';
import { Icon } from '../ui/Icon';
import { KeyBadges } from './KeyBadges';
import { ReviewSection } from './ReviewSection';
import { SpotActions } from './SpotActions';
import { SpotPhotoGallery } from './SpotPhotoGallery';
import styles from './SpotCard.module.css';

/** 種類の記号（地図のピンと同じ図形）。白で描く */
function GenreGlyph({ genre }: { genre: PinGenre }) {
  const { glyph } = PIN_THEMES[genre];
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" focusable="false">
      {glyph.fill && <path d={glyph.fill} fill="#ffffff" />}
      {glyph.stroke && (
        <path
          d={glyph.stroke}
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

export function SpotCard({
  result,
  selected,
  onSelect,
  onShowMap,
  today,
  mode = 'list',
  hasUserLocation = false,
  nearest = false,
  signedIn = false,
  userName,
  onRequestLogin,
}: {
  result: SearchResult;
  selected: boolean;
  onSelect: () => void;
  onShowMap: () => void;
  today: string;
  mode?: 'list' | 'detail';
  hasUserLocation?: boolean;
  /** 現在地から一番近い結果（現在地起点の並びの先頭）だけtrue */
  nearest?: boolean;
  /** 口コミを書けるか（ログイン中か） */
  signedIn?: boolean;
  /** ログイン中のアカウントの表示名（口コミの公開名の案内に使う） */
  userName?: string;
  onRequestLogin?: () => void;
}) {
  const { spot, fromUser } = result;
  const fresh = isFresh(spot, today);
  const genre = resolvePinGenre(spot, today);
  const keyBadges = getKeyBadges(spot);
  const amenityTags = getExtraAmenityTags(spot);
  const isDetail = mode === 'detail';
  const userDistance = hasUserLocation ? fromUser : undefined;
  const walkingDistanceLabel =
    userDistance !== undefined ? formatWalkingDistance(userDistance) : null;

  return (
    <article
      id={isDetail ? undefined : `spot-${spot.id}`}
      className={`${styles.card} ${selected && !isDetail ? styles.selected : ''} ${isDetail ? styles.detailCard : ''}`}
      aria-label={spot.name}
    >
      <div className={styles.row}>
        {!isDetail &&
          (userDistance !== undefined ? (
            <span
              className={`${styles.walkTime} ${nearest ? styles.walkTimeNearest : ''}`}
              aria-label={`現在地から徒歩${formatWalkingMinutesShort(userDistance)}（直線距離からの目安）`}
            >
              <span className={styles.walkTimeLabel}>徒歩</span>
              <strong className={styles.walkTimeValue}>
                {formatWalkingMinutesShort(userDistance)}
              </strong>
            </span>
          ) : (
            <span
              aria-hidden="true"
              className={styles.genreIcon}
              data-genre={genre}
            >
              <GenreGlyph genre={genre} />
            </span>
          ))}
        <div className={styles.content}>
          {!isDetail && (
            <>
              <h2>
                <button
                  type="button"
                  className={styles.title}
                  aria-pressed={selected}
                  onClick={onSelect}
                >
                  {spot.name}
                </button>
              </h2>
              {nearest && (
                <p className={styles.nearestLabel}>現在地からいちばん近い</p>
              )}
              <div className={styles.meta}>
                <span>{categories[spot.category]}</span>
                {userDistance !== undefined && (
                  <span className={styles.straightDistance}>
                    直線{formatDistance(userDistance)}
                  </span>
                )}
              </div>
              <KeyBadges badges={keyBadges} />
              {amenityTags.length > 0 && (
                <ul className={styles.miniTagList} aria-label="対応設備">
                  {amenityTags.map((tag) => (
                    <li key={tag} className={styles.miniTag}>
                      {tag}
                    </li>
                  ))}
                </ul>
              )}
              {spot.accessNote ? (
                <p className={styles.accessExcerpt}>
                  <Icon name="place" size={16} />
                  行き方：{spot.accessNote}
                </p>
              ) : (
                <p className={styles.address}>
                  <Icon name="place" size={16} />
                  {spot.address}
                </p>
              )}
            </>
          )}

          {isDetail && (
            <>
              {/* ① 横スライド写真ギャラリー */}
              <SpotPhotoGallery spot={spot} />

              {/* ② 目印・行き方メモボックス */}
              <div className={styles.accessBox}>
                <strong className={styles.accessBoxLabel}>
                  <Icon name="place" size={16} />
                  行き方・目印
                </strong>
                <p className={styles.accessBoxText}>
                  {spot.accessNote ?? `${spot.address}（行き方・目印は未確認）`}
                </p>
              </div>

              {/* ③ 席数・設備・現在地からの距離＆徒歩時間の詳細表示 */}
              <div className={styles.detailSection}>
                <div className={styles.seatDetailRow}>
                  {walkingDistanceLabel && (
                    <span className={styles.walkingDistanceBadge}>
                      {walkingDistanceLabel}
                    </span>
                  )}
                  <span className={styles.seatDetailText}>
                    {spot.seatDetail ?? '席の数：未確認'}
                  </span>
                </div>
                <KeyBadges badges={keyBadges} />
                {amenityTags.length > 0 && (
                  <ul className={styles.miniTagList} aria-label="対応設備">
                    {amenityTags.map((tag) => (
                      <li key={tag} className={styles.miniTag}>
                        {tag}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}

          <p className={styles.conditions}>{spot.conditions}</p>
          {spot.facilities.length > 0 && (
            <p className={styles.facilities}>
              設備（出典の記載）：{spot.facilities.join('・')}
            </p>
          )}
          {!fresh && (
            <p className={styles.expiredNote}>
              ※確認期限経過のため、最新の状況は現地でご確認ください。
            </p>
          )}

          <div className={styles.cardActions}>
            {!isDetail && (
              <button
                type="button"
                className={styles.mapButton}
                onClick={onShowMap}
              >
                地図で見る
              </button>
            )}
            <SpotActions spot={spot} />
          </div>

          {/* スポット詳細の口コミ */}
          {isDetail && (
            <div className={styles.reviewBlock}>
              <ReviewSection
                key={spot.id}
                spotId={spot.id}
                signedIn={signedIn}
                {...(userName ? { userName } : {})}
                onRequestLogin={() => onRequestLogin?.()}
              />
            </div>
          )}

          <details className={styles.source}>
            <summary>出典・確認日</summary>
            <a href={spot.sourceUrl} target="_blank" rel="noopener noreferrer">
              {spot.sourceLabel}（新しいタブ）
            </a>
            <p>
              確認：{spot.verifiedAt} ／ 確認期限：{spot.validUntil}
            </p>
            <p>{spot.rights}</p>
            <p>
              座標：{spot.lat}, {spot.lon}
            </p>
          </details>
        </div>
      </div>
    </article>
  );
}
