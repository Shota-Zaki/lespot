import { categories } from '../../lib/config';
import {
  formatDistance,
  formatWalkingDistance,
  formatWalkingMinutesShort,
  getExtraAmenityTags,
  getKeyBadges,
  getSeatScaleBadgeText,
  type SearchResult,
} from '../../lib/search';
import type { TelemetryEventId } from '../../lib/telemetry';
import { isFresh } from '../../lib/validation';
import { KeyBadges } from './KeyBadges';
import { SpotActions } from './SpotActions';
import { SpotPhotoGallery } from './SpotPhotoGallery';
import styles from './SpotCard.module.css';

export function SpotCard({
  result,
  index,
  selected,
  onSelect,
  onShowMap,
  today,
  mode = 'list',
  hasUserLocation = false,
  nearest = false,
  onOpenFakeDoor,
  onLineAction,
}: {
  result: SearchResult;
  index: number;
  selected: boolean;
  onSelect: () => void;
  onShowMap: () => void;
  today: string;
  mode?: 'list' | 'detail';
  hasUserLocation?: boolean;
  /** 現在地から一番近い結果（現在地起点の並びの先頭）だけtrue */
  nearest?: boolean;
  onOpenFakeDoor?: (eventId: TelemetryEventId, spotName: string) => void;
  onLineAction?: () => void;
}) {
  const { spot, fromUser } = result;
  const fresh = isFresh(spot, today);
  const seatBadge = getSeatScaleBadgeText(spot);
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
            <span aria-hidden="true" className={styles.number}>
              {index + 1}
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
                <span
                  className={`${styles.seatScaleBadge} ${spot.seatScale ? styles.seatScaleConfirmed : styles.seatScalePending}`}
                >
                  {seatBadge}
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
              {spot.accessNote ? (
                <p className={styles.accessExcerpt}>
                  📍 行き方：{spot.accessNote}
                </p>
              ) : (
                <p className={styles.address}>📍 {spot.address}</p>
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
                  📍 行き方・目印
                </strong>
                <p className={styles.accessBoxText}>
                  {spot.accessNote ??
                    `${spot.address}（詳細な出口・目印メモは現地確認後に反映予定）`}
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
                  <span
                    className={`${styles.seatScaleBadge} ${spot.seatScale ? styles.seatScaleConfirmed : styles.seatScalePending}`}
                  >
                    {seatBadge}
                  </span>
                  <span className={styles.seatDetailText}>
                    {spot.seatDetail ?? '詳細席数：現地確認中'}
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
              確認済み設備：{spot.facilities.join('・')}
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

          {/* スポット詳細画面内のフェイクドア（需要計測付き近日公開枠） */}
          {isDetail && (
            <div className={styles.fakeDoorSection}>
              <div className={styles.fakeDoorCard}>
                <div className={styles.fakeDoorHeader}>
                  <div>
                    <span className={styles.fakeDoorTitle}>
                      みんなの滞在しやすさ評価
                    </span>
                    <div className={styles.starsRow} aria-hidden="true">
                      <span className={styles.stars}>★★★★★</span>
                      <span className={styles.starsSub}>
                        5段階評価（準備中）
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className={styles.fakeDoorBtn}
                    onClick={() =>
                      onOpenFakeDoor?.('fake_door_rating', spot.name)
                    }
                  >
                    評価する
                  </button>
                </div>
              </div>

              <div className={styles.fakeDoorCard}>
                <div className={styles.fakeDoorHeader}>
                  <div>
                    <span className={styles.fakeDoorTitle}>
                      口コミ・最新メモ
                    </span>
                    <p className={styles.fakeDoorSub}>
                      座り心地や混雑・目印のひとことメモ
                    </p>
                  </div>
                  <div className={styles.fakeDoorBtnGroup}>
                    <button
                      type="button"
                      className={styles.fakeDoorBtnSecondary}
                      onClick={() =>
                        onOpenFakeDoor?.('fake_door_review', spot.name)
                      }
                    >
                      口コミを見る
                    </button>
                    <button
                      type="button"
                      className={styles.fakeDoorBtn}
                      onClick={() =>
                        onOpenFakeDoor?.('fake_door_review', spot.name)
                      }
                    >
                      口コミを書く
                    </button>
                  </div>
                </div>
              </div>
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

          {isDetail && onLineAction && (
            <div className={styles.lineInlineBanner}>
              <button
                type="button"
                className={styles.lineInlineBtn}
                onClick={onLineAction}
              >
                <span>次回もすぐ開くなら</span>
                <strong>→ LINEで常備</strong>
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
