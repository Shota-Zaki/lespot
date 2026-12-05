import { useRef, useState } from 'react';
import type { PhotoRole, Spot, SpotPhoto } from '../../lib/validation';
import styles from './SpotPhotoGallery.module.css';

interface PlaceholderSlide {
  kind: 'placeholder';
  id: string;
  role: PhotoRole;
  title: string;
  description: string;
}

interface RealPhotoSlide {
  kind: 'photo';
  id: string;
  photo: SpotPhoto;
}

type GallerySlide = PlaceholderSlide | RealPhotoSlide;

const PLACEHOLDER_SLIDES: ReadonlyArray<PlaceholderSlide> = [
  {
    kind: 'placeholder',
    id: 'placeholder-spot',
    role: 'spot',
    title: '場所の写真（現地撮影後に反映）',
    description: 'ベンチや休憩スペースの雰囲気がひと目でわかる写真を掲載予定',
  },
  {
    kind: 'placeholder',
    id: 'placeholder-landmark',
    role: 'landmark',
    title: '目印の写真（出口・店舗目印を反映）',
    description:
      '栄に詳しくなくても迷わない最寄り出口・周辺目印の写真を掲載予定',
  },
];

function roleLabel(role?: PhotoRole): string {
  if (role === 'landmark') return '目印の写真';
  if (role === 'extra') return '追加写真';
  return '場所の写真';
}

export function SpotPhotoGallery({ spot }: { spot: Spot }) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const slides: GallerySlide[] =
    spot.photos && spot.photos.length > 0
      ? spot.photos.map((photo, index) => ({
          kind: 'photo',
          id: `${spot.id}-photo-${index}`,
          photo,
        }))
      : [...PLACEHOLDER_SLIDES];

  function scrollToSlide(nextIndex: number) {
    const clamped = Math.max(0, Math.min(slides.length - 1, nextIndex));
    setActiveIndex(clamped);
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const width = scroller.clientWidth;
    if (width > 0 && typeof scroller.scrollTo === 'function') {
      scroller.scrollTo({ left: clamped * width, behavior: 'smooth' });
    }
  }

  function handleScroll() {
    const scroller = scrollerRef.current;
    if (!scroller || scroller.clientWidth === 0) return;
    const index = Math.round(scroller.scrollLeft / scroller.clientWidth);
    if (index >= 0 && index < slides.length && index !== activeIndex) {
      setActiveIndex(index);
    }
  }

  return (
    <div
      className={styles.galleryWrap}
      aria-label={`${spot.name}の写真ギャラリー`}
    >
      <div className={styles.viewport}>
        <div
          ref={scrollerRef}
          className={styles.scroller}
          // 横にスクロールする領域なので、キーボードでも届くようにする（矢印キーで送れる）
          role="group"
          aria-label="写真（横にスクロール）"
          tabIndex={0}
          onScroll={handleScroll}
        >
          {slides.map((slide, index) => {
            const role = slide.kind === 'photo' ? slide.photo.role : slide.role;
            return (
              <div
                key={slide.id}
                className={styles.slide}
                aria-label={`${slides.length}枚中${index + 1}枚目：${roleLabel(role)}`}
              >
                <span className={styles.roleBadge}>{roleLabel(role)}</span>
                {slide.kind === 'photo' ? (
                  <div className={styles.photoFrame}>
                    <img
                      src={slide.photo.url}
                      alt={
                        slide.photo.caption ??
                        `${spot.name}の${roleLabel(slide.photo.role)}`
                      }
                      className={styles.photoImage}
                      loading="lazy"
                    />
                    {slide.photo.caption && (
                      <p className={styles.captionBar}>{slide.photo.caption}</p>
                    )}
                  </div>
                ) : (
                  <div className={styles.placeholderCard}>
                    <div className={styles.placeholderIcon} aria-hidden="true">
                      {slide.role === 'landmark' ? (
                        <svg
                          width="28"
                          height="28"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10Z" />
                          <circle cx="12" cy="11" r="2.2" />
                        </svg>
                      ) : (
                        <svg
                          width="28"
                          height="28"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <rect x="3" y="5" width="18" height="14" rx="2.5" />
                          <circle cx="8.5" cy="10" r="1.6" />
                          <path d="m21 15-4.5-4.5L7 20" />
                        </svg>
                      )}
                    </div>
                    <strong className={styles.placeholderTitle}>
                      {slide.title}
                    </strong>
                    <p className={styles.placeholderDesc}>
                      {slide.description}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {slides.length > 1 && (
          <>
            <button
              type="button"
              className={`${styles.navArrow} ${styles.navPrev}`}
              aria-label="前の写真を表示"
              disabled={activeIndex === 0}
              onClick={() => scrollToSlide(activeIndex - 1)}
            >
              ‹
            </button>
            <button
              type="button"
              className={`${styles.navArrow} ${styles.navNext}`}
              aria-label="次の写真を表示"
              disabled={activeIndex === slides.length - 1}
              onClick={() => scrollToSlide(activeIndex + 1)}
            >
              ›
            </button>
          </>
        )}
      </div>

      {slides.length > 1 && (
        <div
          className={styles.dots}
          role="tablist"
          aria-label="写真スライド切替"
        >
          {slides.map((slide, index) => (
            <button
              key={slide.id}
              type="button"
              role="tab"
              aria-selected={activeIndex === index}
              aria-label={`写真 ${index + 1}`}
              className={`${styles.dot} ${activeIndex === index ? styles.dotActive : ''}`}
              onClick={() => scrollToSlide(index)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
