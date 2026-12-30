import type { KeyboardEvent, RefObject } from 'react';
import { categories } from '../lib/config';
import type { KeyBadge, SearchResult } from '../lib/search';
import type { Spot } from '../lib/validation';
import type { AuthState } from '../lib/authClient';
import type { Favorites } from '../hooks/useFavorites';
import { KeyBadges } from '../components/spots/KeyBadges';
import { SpotCard } from '../components/spots/SpotCard';
import { SheetGrip } from '../components/ui/SheetGrip';
import { Icon } from '../components/ui/Icon';
import styles from './App.module.css';

/** 地図や一覧で選んだスポットの詳細パネル（「詳細を見る」で開く）。状態は持たない */
export function PlacePanel({
  panelRef,
  expanded,
  onExpandedChange: setExpanded,
  onKeyDown: handlePanelKeyDown,
  onGripDown: reducePlace,
  selectedResult,
  selectedWalkingLabel,
  selectedKeyBadges,
  selectedAmenityTags,
  onClose: dismissPanel,
  walking,
  favorites,
  onToggleFavorite: toggleFavorite,
  onShare: shareSpot,
  onOpenInList: openSelectedInList,
  hasUserLocation,
  today,
  signedIn,
  auth,
  onRequestLogin: openAccount,
}: {
  panelRef: RefObject<HTMLElement | null>;
  /** 「詳細を見る」で詳細を開いているか */
  expanded: boolean;
  onExpandedChange: (expanded: boolean) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  onGripDown: () => void;
  selectedResult: SearchResult;
  selectedWalkingLabel: string | null;
  selectedKeyBadges: KeyBadge[];
  selectedAmenityTags: string[];
  onClose: () => void;
  /** Googleマップの徒歩ルートのリンク（外部リンクだけ） */
  walking: { label: string; href: string } | undefined;
  favorites: Pick<Favorites, 'has'>;
  onToggleFavorite: (spotId: string) => void;
  onShare: (spot: Spot) => Promise<void>;
  onOpenInList: () => void;
  hasUserLocation: boolean;
  today: string;
  signedIn: boolean;
  auth: AuthState | null;
  onRequestLogin: () => void;
}) {
  return (
    <section
      ref={panelRef}
      className={`${styles.overlayPanel} ${styles.placePanel} ${expanded ? styles.placeExpanded : ''}`}
      aria-labelledby="selected-place-title"
      onKeyDown={handlePanelKeyDown}
    >
      <SheetGrip onUp={() => setExpanded(true)} onDown={reducePlace} />
      <header className={styles.placeHeader}>
        <div className={styles.placeHeaderBody}>
          <h2 id="selected-place-title" tabIndex={-1}>
            {selectedResult.spot.name}
          </h2>
          <div className={styles.placeMetaRow}>
            <span>{categories[selectedResult.spot.category]}</span>
            {selectedWalkingLabel && (
              <span className={styles.peekWalkingBadge}>
                {selectedWalkingLabel}
              </span>
            )}
          </div>
          <KeyBadges badges={selectedKeyBadges} />
          {selectedAmenityTags.length > 0 && (
            <ul className={styles.peekTagList} aria-label="対応設備">
              {selectedAmenityTags.map((tag) => (
                <li key={tag} className={styles.peekTag}>
                  {tag}
                </li>
              ))}
            </ul>
          )}
          <p className={styles.peekAccess}>
            <Icon name="place" size={16} />
            {selectedResult.spot.accessNote
              ? `行き方：${selectedResult.spot.accessNote}`
              : selectedResult.spot.address}
          </p>
        </div>
        <button
          className={styles.closeButton}
          onClick={dismissPanel}
          aria-label="スポット詳細を閉じる"
        >
          ×
        </button>
      </header>
      <div className={styles.placeActions}>
        {walking && (
          <a
            className={styles.directions}
            href={walking.href}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="directions" />
            Googleマップで徒歩ルート
            <span className="srOnly">（新しいタブ）</span>
          </a>
        )}
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
        >
          <Icon name={expanded ? 'collapse' : 'expand'} />
          {expanded ? '詳細を閉じる' : '詳細を見る'}
        </button>
        <button
          type="button"
          aria-pressed={favorites.has(selectedResult.spot.id)}
          onClick={() => toggleFavorite(selectedResult.spot.id)}
        >
          <Icon
            name="bookmark"
            filled={favorites.has(selectedResult.spot.id)}
          />
          {favorites.has(selectedResult.spot.id) ? '保存済み' : '保存'}
        </button>
        <button
          type="button"
          onClick={() => void shareSpot(selectedResult.spot)}
        >
          <Icon name="share" />
          共有
        </button>
        <button type="button" onClick={openSelectedInList}>
          <Icon name="list" />
          一覧で詳細を見る
        </button>
      </div>
      {expanded && (
        <div className={styles.expandedDetails}>
          <SpotCard
            result={selectedResult}
            selected
            mode="detail"
            hasUserLocation={hasUserLocation}
            onSelect={() => setExpanded(false)}
            onShowMap={() => setExpanded(false)}
            today={today}
            signedIn={signedIn}
            {...(auth?.status === 'signedIn'
              ? { userName: auth.user.name }
              : {})}
            onRequestLogin={openAccount}
          />
        </div>
      )}
    </section>
  );
}
