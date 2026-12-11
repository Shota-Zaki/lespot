import {
  PIN_GENRES,
  PIN_GLYPH_TRANSFORM,
  PIN_INNER_CIRCLE,
  PIN_OUTER_PATH,
  PIN_THEMES,
} from '../../lib/pinTheme';
import shape from './PinShape.module.css';
import styles from './PinLegend.module.css';

/**
 * 地図のピンの見方（「使い方・情報」に置く）。地図にスポット名を出さないので、記号と色の意味をここで伝える。
 * 種類のピンの見本は、地図のピンと同じデータ（pinTheme.ts）と同じ形の指定（PinShape.module.css）で描く。読み上げは文字で伝える。
 * MapView.module.css は読まない（地図の部品の指定が maplibre-gl.css より先に読まれ、地図の大きさが崩れるため）。
 */
export function PinLegend() {
  return (
    <ul className={styles.list}>
      {PIN_GENRES.map((genre) => {
        const theme = PIN_THEMES[genre];
        return (
          <li key={genre} className={styles.item}>
            <span className={styles.sample} aria-hidden="true">
              <svg
                className={styles.pinSvg}
                viewBox="0 0 36 42"
                width="28"
                height="33"
                focusable="false"
                data-pin-genre={genre}
              >
                <path className={shape.outer} d={PIN_OUTER_PATH} />
                <circle
                  className={shape.inner}
                  cx={PIN_INNER_CIRCLE.cx}
                  cy={PIN_INNER_CIRCLE.cy}
                  r={PIN_INNER_CIRCLE.r}
                />
                <g transform={PIN_GLYPH_TRANSFORM}>
                  {theme.glyph.fill && (
                    <path className={shape.glyphFill} d={theme.glyph.fill} />
                  )}
                  {theme.glyph.stroke && (
                    <path
                      className={shape.glyphStroke}
                      d={theme.glyph.stroke}
                    />
                  )}
                </g>
              </svg>
            </span>
            <div>
              <strong>{theme.label}</strong>
              {genre === 'stale' ? (
                <p>
                  確認期限が切れているスポット。種類に関係なく灰色の「？」で表示します
                </p>
              ) : (
                // 表示名と同じ説明（喫煙所・トイレ）は繰り返さない
                theme.description !== theme.label && <p>{theme.description}</p>
              )}
            </div>
          </li>
        );
      })}
      <li className={styles.item}>
        <span className={styles.sample} aria-hidden="true">
          <span className={styles.submissionSample}>
            <span className={styles.submissionSampleDot} />
          </span>
        </span>
        <div>
          <strong>利用者の投稿</strong>
          <p>利用者が投稿したスポット（紫の点線の四角）</p>
        </div>
      </li>
      <li className={styles.item}>
        <span className={styles.sample} aria-hidden="true">
          <span className={styles.userSample} />
        </span>
        <div>
          <strong>現在地</strong>
          <p>現在地の表示を許可したときだけ出る青い丸（押せません）</p>
        </div>
      </li>
    </ul>
  );
}
